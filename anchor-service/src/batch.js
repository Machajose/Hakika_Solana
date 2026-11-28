/**
 * POST /issue-batch  (needs x-api-key)
 * Anchors many records with ONE blockchain transaction (contract.anchorBatch).
 *
 * body: { includePdf?: true, records: [ { ref?, docType, regNo, name, program, issuedOn? } ] }   (1 to 50 records)
 *   ref       : anything the caller wants echoed back (e.g. the legacy row id)
 *   issuedOn  : YYYY-MM-DD, the original graduation date (must not be in the future). Defaults to today.
 * returns: { count, txHash, explorerUrl, dryRun, results: [ { index, ref, docId, docHash, issuedOn, verifyUrl, pdfBase64? } ] }
 */
const crypto = require("crypto");
const chain = require("./chain");
const lookup = require("./lookup");
const { fingerprint, encodePayload } = require("./hash");
const { buildCertificatePdf } = require("./pdf");

const MAX_RECORDS = 50;
const DOC_TYPES = ["CLEARANCE", "TRANSCRIPT", "DEGREE", "DIPLOMA", "STUDENT_STATUS"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v, max = 120) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

module.exports = function mountBatch(app, { requireKey, verifyBaseUrl, qrFormat, institution }) {
  app.post("/issue-batch", requireKey, async (req, res) => {
    const created = [];
    try {
      const body = req.body || {};
      const list = body.records;
      const includePdf = body.includePdf !== false;
      if (!Array.isArray(list) || list.length === 0 || list.length > MAX_RECORDS) {
        return res.status(400).json({ error: `records must be an array of 1 to ${MAX_RECORDS} items` });
      }

      const today = new Date().toISOString().slice(0, 10);
      const prepared = [];

      for (let i = 0; i < list.length; i++) {
        const r = list[i] || {};
        const where = `record ${i}`;
        if (!DOC_TYPES.includes(r.docType)) throw badRequest(`${where}: docType must be one of ${DOC_TYPES.join(", ")}`);
        for (const k of ["regNo", "name", "program"]) {
          if (!str(r[k])) throw badRequest(`${where}: missing or invalid ${k}`);
        }
        let issuedOn = today;
        if (r.issuedOn !== undefined && r.issuedOn !== null && r.issuedOn !== "") {
          if (!DATE_RE.test(String(r.issuedOn)) || Number.isNaN(Date.parse(r.issuedOn))) {
            throw badRequest(`${where}: issuedOn must be YYYY-MM-DD`);
          }
          if (String(r.issuedOn) > today) throw badRequest(`${where}: issuedOn is in the future`);
          if (String(r.issuedOn) < "1990-01-01") throw badRequest(`${where}: issuedOn is before 1990`);
          issuedOn = String(r.issuedOn);
        }

        const fields = {
          docId: crypto.randomUUID(),
          docType: r.docType,
          regNo: r.regNo,
          name: r.name,
          program: r.program,
          issuedOn,
          salt: crypto.randomBytes(16).toString("hex"),
        };

        let docHash;
        try {
          docHash = fingerprint(fields); // throws if a field contains "|"
        } catch (e) {
          throw badRequest(`${where}: ${e.message}`);
        }

        let ticket = null;
        if (qrFormat === "v2") {
          ticket = lookup.register(fields, docHash);
          created.push(fields.docId);
        }
        const verifyUrl = ticket
          ? `${verifyBaseUrl}#v2.${fields.docId}.${ticket}`
          : `${verifyBaseUrl}#${encodePayload(fields)}`;

        let pdfBase64;
        if (includePdf) {
          const pdf = await buildCertificatePdf({ institution, ...fields, verifyUrl, approvals: [] });
          pdfBase64 = pdf.toString("base64");
        }

        prepared.push({ index: i, ref: r.ref ?? null, fields, docHash, verifyUrl, pdfBase64 });
      }

      // One transaction for the whole batch (everything above succeeded, so nothing is written on a bad record)
      const tx = await chain.anchorBatch(prepared.map((p) => p.docHash));

      res.json({
        count: prepared.length,
        txHash: tx.txHash,
        explorerUrl: tx.explorerUrl,
        dryRun: tx.dryRun,
        results: prepared.map((p) => ({
          index: p.index,
          ref: p.ref,
          docId: p.fields.docId,
          docHash: p.docHash,
          issuedOn: p.fields.issuedOn,
          verifyUrl: p.verifyUrl,
          ...(p.pdfBase64 ? { pdfBase64: p.pdfBase64 } : {}),
        })),
      });
    } catch (e) {
      for (const id of created) lookup.unregister(id);
      const status = e.status || 500;
      if (status === 500) console.error("[issue-batch] failed:", e.message);
      res.status(status).json({ error: e.message });
    }
  });
};

function badRequest(msg) {
  const e = new Error(msg);
  e.status = 400;
  return e;
}
