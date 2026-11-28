// Real end-to-end check against the network in .env: issue -> verify -> revoke -> verify.
require("dotenv").config();
const crypto = require("crypto");
const chain = require("../src/chain");
const { fingerprint } = require("../src/hash");

(async () => {
  chain.init();
  console.log("health :", await chain.health());
  const h = fingerprint({ docId: crypto.randomUUID(), docType: "DEGREE", regNo: "SMOKE/0001/2026", name: "Smoke Test",
    program: "BSc Test", issuedOn: new Date().toISOString().slice(0, 10), salt: crypto.randomBytes(16).toString("hex") });
  console.log("hash   :", h);
  console.log("before :", await chain.verify(h));
  const a = await chain.anchor(h);        console.log("issue  :", a.explorerUrl);
  console.log("after  :", await chain.verify(h));
  const r = await chain.revoke(h);        console.log("revoke :", r.explorerUrl);
  console.log("final  :", await chain.verify(h));
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
