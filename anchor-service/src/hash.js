/**
 * The fingerprint recipe. UNCHANGED from the Avalanche version (MUTV1), so the same
 * document produces the same fingerprint on any blockchain.
 *   keccak256("MUTV1|docId|docType|regNo|name|program|issuedOn|salt")
 * The verify page (verify-web/index.html) uses the same recipe. Never change one without the other.
 */
const { keccak256 } = require("js-sha3");

const VERSION = "MUTV1";
const clean = (v) => String(v ?? "").trim().normalize("NFC");

function fingerprint(f) {
  const parts = [VERSION, f.docId, f.docType, f.regNo, f.name, f.program, f.issuedOn, f.salt].map(clean);
  for (const p of parts) {
    if (!p) throw new Error("A field is empty");
    if (p.includes("|")) throw new Error('A field contains the "|" character, which is not allowed');
  }
  return "0x" + keccak256(parts.join("|"));
}

/** Old QR style (v1): all details inside the link. Only used when QR_FORMAT=v1. */
function encodePayload(f) {
  const o = { v: 1, d: f.docId, t: f.docType, r: f.regNo, n: f.name, p: f.program, i: f.issuedOn, s: f.salt };
  return Buffer.from(JSON.stringify(o), "utf8").toString("base64url");
}

module.exports = { fingerprint, encodePayload, VERSION };
