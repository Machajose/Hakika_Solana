require("dotenv").config();
const express = require("express");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const chain = require("./chain");
const { fingerprint, encodePayload } = require("./hash");
const { buildCertificatePdf } = require("./pdf");
const lookup = require("./lookup");

const PORT = Number(process.env.PORT || 8080);
const API_KEY = process.env.API_KEY || "";
const VERIFY_BASE_URL = process.env.VERIFY_BASE_URL || "http://localhost:5500/index.html";
const INSTITUTION = process.env.INSTITUTION_NAME || "Murang'a University of Technology";
// QR_FORMAT=v2 (default): the QR carries only a ticket. QR_FORMAT=v1: old style, details inside the link.
const QR_FORMAT = (process.env.QR_FORMAT || "v2").toLowerCase();
const DOC_TYPES = ["CLEARANCE", "TRANSCRIPT", "DEGREE", "DIPLOMA", "STUDENT_STATUS"];

if (!API_KEY || API_KEY.startsWith("change-me") || API_KEY.length < 16) {
  console.warn("[warn] API_KEY is missing or weak. Set a long random value in .env before exposing this service.");
}

chain.init();

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // we run behind Caddy, so use the real client address for rate limits
app.use(express.json({ limit: "100kb" }));
app.use(rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false }));
app.use(lookup.router); // public: GET /lookup and POST /reveal (ticket + typed check)

// ---- very small API-key check (constant-time compare) ----
function requireKey(req, res, next) {
  const given = Buffer.from(String(req.get("x-api-key") || ""));
  const want = Buffer.from(API_KEY);
  if (!want.length || given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

// Display-only extras for the PDF (NOT part of the fingerprint yet): serial number and transcript details.
function cleanSerial(v) {
  return typeof v === "string" && /^[A-Za-z0-9\/._-]{3,40}$/.test(v) ? v : undefined;
}
function cleanDetails(d) {
  if (!d || typeof d !== "object") return undefined;
  const s = (v, n = 120) => (typeof v === "string" ? v.slice(0, n) : undefined);
  const out = { awardTitle: s(d.awardTitle), classification: s(d.classification, 60), linkedRef: s(d.linkedRef, 40) };
  if (Number.isFinite(Number(d.cgpa))) out.cgpa = Number(d.cgpa);
  if (Number.isFinite(Number(d.totalUnits))) out.totalUnits = Number(d.totalUnits);
  if (Array.isArray(d.courses)) {
    out.courses = d.courses.slice(0, 120).map((c) => ({
      year: Number(c.year) || 1, sem: Number(c.sem) || 1, code: s(c.code, 16) || "", title: s(c.title, 70) || "",
      credits: Number(c.credits) || 0, marks: Number(c.marks) || 0, grade: s(c.grade, 3) || "",
    }));
  }
  return out;
}

const HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const str = (v, max = 120) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

app.get("/health", async (_req, res) => {
  try {
    res.json({ ok: true, ...(await chain.health()) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * POST /issue   (needs x-api-key)
 * body: { docType, regNo, name, program, approvals?: [{office,status,date}] }
 * returns the PDF (base64) + fingerprint + blockchain transaction
 */
app.post("/issue", requireKey, async (req, res) => {
  let createdDocId = null;
  try {
    const b = req.body || {};
    if (!DOC_TYPES.includes(b.docType)) return res.status(400).json({ error: `docType must be one of ${DOC_TYPES.join(", ")}` });
    for (const k of ["regNo", "name", "program"]) {
      if (!str(b[k])) return res.status(400).json({ error: `Missing or invalid: ${k}` });
    }

    const fields = {
      docId: crypto.randomUUID(),
      docType: b.docType,
      regNo: b.regNo,
      name: b.name,
      program: b.program,
      issuedOn: new Date().toISOString().slice(0, 10),
      salt: crypto.randomBytes(16).toString("hex"),
    };

    const docHash = fingerprint(fields); // throws if a field contains "|"
    // v2: register the details on the server and put only a ticket in the QR. (Registered before the
    // blockchain write; removed again if that write fails.)
    let ticket = null;
    if (QR_FORMAT === "v2") { ticket = lookup.register(fields, docHash); createdDocId = fields.docId; }
    const verifyUrl = ticket
      ? `${VERIFY_BASE_URL}#v2.${fields.docId}.${ticket}`
      : `${VERIFY_BASE_URL}#${encodePayload(fields)}`;

    // 1) Build the PDF first (if this fails, nothing has been written to the blockchain)
    const approvals = Array.isArray(b.approvals)
      ? b.approvals.slice(0, 10).map((a) => ({
          office: String(a.office || "").slice(0, 40),
          status: String(a.status || "").slice(0, 20),
          date: String(a.date || "").slice(0, 10),
        }))
      : [];
    const pdf = await buildCertificatePdf({ institution: INSTITUTION, ...fields, verifyUrl, approvals, serial: cleanSerial(b.serial), details: cleanDetails(b.details) });

    // 2) Write the fingerprint to the blockchain
    const tx = await chain.anchor(docHash);

    res.json({
      docId: fields.docId,
      docHash,
      issuedOn: fields.issuedOn,
      txHash: tx.txHash,
      explorerUrl: tx.explorerUrl,
      dryRun: tx.dryRun,
      verifyUrl,
      pdfBase64: pdf.toString("base64"),
    });
  } catch (e) {
    if (typeof createdDocId === "string") lookup.unregister(createdDocId);
    console.error("[issue] failed:", e.message);
    res.status(500).json({ error: e.message });
  }
});

/** POST /revoke  (needs x-api-key)  body: { docHash } */
app.post("/revoke", requireKey, async (req, res) => {
  try {
    const { docHash } = req.body || {};
    if (!HASH_RE.test(docHash || "")) return res.status(400).json({ error: "docHash must be a 0x + 64 hex string" });
    const tx = await chain.revoke(docHash);
    res.json({ ok: true, ...tx });
  } catch (e) {
    console.error("[revoke] failed:", e.message);
    res.status(500).json({ error: e.message });
  }
});

/** GET /verify/:hash  (public, read-only convenience) */
app.get("/verify/:hash", async (req, res) => {
  try {
    if (!HASH_RE.test(req.params.hash)) return res.status(400).json({ error: "Bad hash" });
    res.json(await chain.verify(req.params.hash));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

require("./batch")(app, { requireKey, verifyBaseUrl: VERIFY_BASE_URL, qrFormat: QR_FORMAT, institution: INSTITUTION });

app.listen(PORT, () => console.log(`Hakika (Solana) anchor service listening on :${PORT}`));
