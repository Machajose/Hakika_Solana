// Makes the issuer wallet. Prints ONLY the public address. The secret stays in keys/issuer.json (git-ignored).
const fs = require("fs");
const path = require("path");
const { Keypair } = require("@solana/web3.js");

const file = path.join(__dirname, "..", "keys", "issuer.json");
if (fs.existsSync(file)) {
  console.log("keys/issuer.json already exists. Not overwriting it.");
  console.log("Issuer address:", Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8")))).publicKey.toBase58());
  process.exit(0);
}
fs.mkdirSync(path.dirname(file), { recursive: true });
const kp = Keypair.generate();
fs.writeFileSync(file, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
console.log("Wallet created: keys/issuer.json (never share or commit this file)");
console.log("Issuer address:", kp.publicKey.toBase58());
