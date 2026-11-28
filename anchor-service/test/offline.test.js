// Offline checks (no network). Run: npm test
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const { PublicKey } = require("@solana/web3.js");
const { fingerprint } = require("../src/hash");
const { _test } = require("../src/chain");

test("fingerprint is deterministic and 0x + 64 hex", () => {
  const f = { docId: "d1", docType: "DEGREE", regNo: "R1", name: "Jane Doe", program: "BSc", issuedOn: "2026-11-01", salt: "ab" };
  assert.match(fingerprint(f), /^0x[0-9a-f]{64}$/);
  assert.strictEqual(fingerprint(f), fingerprint({ ...f }));
  assert.notStrictEqual(fingerprint(f), fingerprint({ ...f, name: "Jane Doa" }));
});

test("fingerprint rejects the | character", () => {
  assert.throws(() => fingerprint({ docId: "d", docType: "DEGREE", regNo: "R", name: "A|B", program: "P", issuedOn: "2026-01-01", salt: "s" }));
});

test("Anchor discriminators are 8 bytes and differ", () => {
  const { DISC_ISSUE, DISC_REVOKE, DISC_RECORD } = _test;
  for (const d of [DISC_ISSUE, DISC_REVOKE, DISC_RECORD]) assert.strictEqual(d.length, 8);
  assert.notDeepStrictEqual(DISC_ISSUE, DISC_REVOKE);
  assert.deepStrictEqual(DISC_ISSUE, crypto.createHash("sha256").update("global:issue").digest().subarray(0, 8));
});

test("decodeRecord reads the on-chain layout", () => {
  const issuer = PublicKey.unique();
  const hash = crypto.randomBytes(32);
  const buf = Buffer.alloc(90);
  _test.DISC_RECORD.copy(buf, 0);
  hash.copy(buf, 8);
  issuer.toBuffer().copy(buf, 40);
  buf.writeBigInt64LE(1700000000n, 72);
  buf.writeBigInt64LE(1700000999n, 80);
  buf[88] = 1;
  const r = _test.decodeRecord(buf);
  assert.strictEqual(r.docHash, "0x" + hash.toString("hex"));
  assert.strictEqual(r.issuer, issuer.toBase58());
  assert.strictEqual(r.issuedAt, 1700000000);
  assert.strictEqual(r.revokedAt, 1700000999);
  assert.strictEqual(r.revoked, true);
  assert.strictEqual(_test.decodeRecord(Buffer.alloc(90)), null);
});
