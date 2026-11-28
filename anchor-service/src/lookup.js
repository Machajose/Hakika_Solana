/**
 * "Ticket and lookup" for the QR code.
 *
 * The QR carries only:   <verify page>#v2.<documentId>.<token>
 * This module keeps the certificate's details on the server (prototype: a small JSON file)
 * and only hands them out after the verifier proves they hold the paper by typing the
 * name or registration number printed on it.
 *
 * Step 1  GET  /lookup?d=<docId>&t=<token>   -> { docHash, docType, issuedYear }   (no personal data)
 * Step 2  POST /reveal {d, t, typed}          -> { match:false }  or  { match:true, fields }
 *
 * The verify page still recomputes the fingerprint from the revealed fields and checks it
 * against the blockchain, so a dishonest server cannot make a fake certificate look genuine.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const rateLimit = require("express-rate-limit");

const DATA_FILE = process.env.LOOKUP_DB || path.join(__dirname, "..", "data", "lookup.json");
const ALLOWED_ORIGINS = String(process.env.VERIFY_ORIGIN || "")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);
const MAX_FAILS = 5;
const LOCK_MS = 60 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;

let db = {};
try {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  if (fs.existsSync(DATA_FILE)) db = JSON.parse(fs.readFileSync(DATA_FILE, "utf8") || "{}");
} catch (e) {
  console.error("[lookup] could not read data file:", e.message);
  db = {};
}

function save() {
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
  fs.renameSync(tmp, DATA_FILE);
}

const sha256hex = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const norm = (v) => String(v ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

function newToken() {
  return crypto.randomBytes(16).toString("base64url"); // 22 characters, 128 bits
}

/** Called by /issue BEFORE the blockchain write. Returns the token that goes into the QR. */
function register(fields, docHash) {
  const token = newToken();
  db[fields.docId] = {
    tokenHash: sha256hex(token),
    docHash,
    docType: fields.docType,
    issuedOn: fields.issuedOn,
    fields: {
      docId: fields.docId,
      docType: fields.docType,
      regNo: fields.regNo,
      name: fields.name,
      program: fields.program,
      issuedOn: fields.issuedOn,
      salt: fields.salt,
    },
    fails: [],
  };
  save();
  return token;
}

/** Used if the blockchain write fails after register(). */
function unregister(docId) {
  if (db[docId]) {
    delete db[docId];
    save();
  }
}

/** Constant-time check of a ticket. Same work whether or not the document exists. */
function authenticate(d, t) {
  if (!UUID_RE.test(String(d || "")) || !TOKEN_RE.test(String(t || ""))) return null;
  const entry = db[String(d).toLowerCase()] || db[d];
  const have = Buffer.from(entry ? entry.tokenHash : "0".repeat(64), "hex");
  const want = crypto.createHash("sha256").update(String(t)).digest();
  const ok = crypto.timingSafeEqual(have, want);
  return entry && ok ? entry : null;
}

function cors(req, res, next) {
  const origin = req.get("origin");
  if (origin && ALLOWED_ORIGINS.includes(origin.replace(/\/+$/, ""))) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.set("Access-Control-Allow-Headers", "Content-Type");
    res.set("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
}

const router = express.Router();
router.use(cors);
router.use(rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false }));
router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/lookup", (req, res) => {
  const entry = authenticate(req.query.d, req.query.t);
  if (!entry) return res.status(404).json({ error: "Not found" });
  res.json({ docHash: entry.docHash, docType: entry.docType, issuedYear: String(entry.issuedOn).slice(0, 4) });
});

router.post("/reveal", (req, res) => {
  const { d, t, typed } = req.body || {};
  const entry = authenticate(d, t);
  if (!entry) return res.status(404).json({ error: "Not found" });

  const now = Date.now();
  entry.fails = (entry.fails || []).filter((ts) => now - ts < LOCK_MS);
  if (entry.fails.length >= MAX_FAILS) {
    const retryMin = Math.ceil((LOCK_MS - (now - entry.fails[0])) / 60000);
    return res.status(429).json({ error: "Too many wrong attempts", retryAfterMinutes: retryMin });
  }

  const v = norm(typed);
  if (!v || v.length > 200) return res.status(400).json({ error: "Type the name or registration number" });

  if (v === norm(entry.fields.name) || v === norm(entry.fields.regNo)) {
    entry.fails = [];
    save();
    return res.json({ match: true, fields: entry.fields });
  }

  entry.fails.push(now);
  save();
  res.json({ match: false, attemptsLeft: Math.max(0, MAX_FAILS - entry.fails.length) });
});

module.exports = { router, register, unregister };
