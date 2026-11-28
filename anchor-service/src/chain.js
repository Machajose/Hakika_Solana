/**
 * Solana layer. This is the ONLY file that talks to the blockchain.
 * It replaces the old Avalanche/ethers chain.js and offers the same functions:
 *   init(), health(), anchor(hash), anchorBatch(hashes), revoke(hash), verify(hash)
 *
 * It talks to the Anchor program in ../programs/hakika-registry using plain @solana/web3.js
 * (no Anchor TypeScript client needed). Two small facts make that possible:
 *   - an Anchor instruction starts with 8 bytes = first 8 bytes of sha256("global:<name>")
 *   - a Record account starts with 8 bytes = first 8 bytes of sha256("account:Record")
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const {
  Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction,
  LAMPORTS_PER_SOL, sendAndConfirmTransaction,
} = require("@solana/web3.js");

const RPC_URL = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
const CLUSTER = (process.env.SOLANA_CLUSTER || "devnet").toLowerCase(); // devnet | mainnet-beta | testnet
const KEYPAIR_FILE = process.env.SOLANA_KEYPAIR_FILE || path.join(__dirname, "..", "keys", "issuer.json");
const PER_TX = 3; // issue instructions per transaction (Solana limits a transaction to ~1232 bytes)

let connection, issuer, programId, dryRun = false;

const disc = (kind, name) => crypto.createHash("sha256").update(`${kind}:${name}`).digest().subarray(0, 8);
const DISC_ISSUE = disc("global", "issue");
const DISC_REVOKE = disc("global", "revoke");
const DISC_RECORD = disc("account", "Record");

const hashBytes = (hex) => Buffer.from(String(hex).replace(/^0x/, ""), "hex"); // 32 bytes

function explorerTx(sig) {
  return `https://explorer.solana.com/tx/${sig}${CLUSTER === "mainnet-beta" ? "" : `?cluster=${CLUSTER}`}`;
}
function explorerAddr(a) {
  return `https://explorer.solana.com/address/${a}${CLUSTER === "mainnet-beta" ? "" : `?cluster=${CLUSTER}`}`;
}

function recordPda(hex) {
  return PublicKey.findProgramAddressSync([Buffer.from("doc"), issuer.publicKey.toBuffer(), hashBytes(hex)], programId)[0];
}

function issueIx(hex) {
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: recordPda(hex), isSigner: false, isWritable: true },
      { pubkey: issuer.publicKey, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([DISC_ISSUE, hashBytes(hex)]),
  });
}

function revokeIx(hex) {
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: recordPda(hex), isSigner: false, isWritable: true },
      { pubkey: issuer.publicKey, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([DISC_REVOKE, hashBytes(hex)]),
  });
}

/** Turn the raw bytes of a Record account into a plain object. Layout: see programs/.../lib.rs */
function decodeRecord(data) {
  if (data.length < 90 || !data.subarray(0, 8).equals(DISC_RECORD)) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    docHash: "0x" + data.subarray(8, 40).toString("hex"),
    issuer: new PublicKey(data.subarray(40, 72)).toBase58(),
    issuedAt: Number(dv.getBigInt64(72, true)),
    revokedAt: Number(dv.getBigInt64(80, true)),
    revoked: data[88] === 1,
  };
}

function loadKeypair() {
  const raw = JSON.parse(fs.readFileSync(KEYPAIR_FILE, "utf8"));
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function init() {
  connection = new Connection(RPC_URL, "confirmed");
  if (!process.env.PROGRAM_ID || !fs.existsSync(KEYPAIR_FILE)) {
    dryRun = true;
    console.warn("[chain] PROGRAM_ID or the wallet file is missing -> DRY RUN (nothing is sent to Solana).");
    return;
  }
  programId = new PublicKey(process.env.PROGRAM_ID);
  issuer = loadKeypair();
  console.log(`[chain] Solana ${CLUSTER} | program ${programId.toBase58()} | issuer ${issuer.publicKey.toBase58()}`);
}

async function health() {
  if (dryRun) return { chain: "solana", cluster: CLUSTER, dryRun: true };
  const [lamports, slot] = await Promise.all([connection.getBalance(issuer.publicKey), connection.getSlot()]);
  return {
    chain: "solana", cluster: CLUSTER, dryRun: false, slot,
    program: programId.toBase58(), issuer: issuer.publicKey.toBase58(),
    balanceSol: lamports / LAMPORTS_PER_SOL,
    lowBalance: lamports < 0.05 * LAMPORTS_PER_SOL,
  };
}

async function send(ixs) {
  const tx = new Transaction().add(...ixs);
  return sendAndConfirmTransaction(connection, tx, [issuer], { commitment: "confirmed" });
}

async function anchor(docHash) {
  if (dryRun) return { txHash: "0xDRYRUN" + docHash.slice(2, 12), explorerUrl: null, dryRun: true };
  const sig = await send([issueIx(docHash)]);
  return { txHash: sig, explorerUrl: explorerTx(sig), dryRun: false };
}

/** Many documents at once (legacy import). Several transactions, PER_TX documents each. */
async function anchorBatch(hashes) {
  if (dryRun) return { txHash: "0xDRYRUN-BATCH", explorerUrl: null, dryRun: true, txHashes: [] };
  const sigs = [];
  for (let i = 0; i < hashes.length; i += PER_TX) {
    sigs.push(await send(hashes.slice(i, i + PER_TX).map(issueIx)));
  }
  const last = sigs[sigs.length - 1];
  return { txHash: last, explorerUrl: explorerTx(last), dryRun: false, txHashes: sigs };
}

async function revoke(docHash) {
  if (dryRun) return { txHash: "0xDRYRUN-REVOKE", explorerUrl: null, dryRun: true };
  const sig = await send([revokeIx(docHash)]);
  return { txHash: sig, explorerUrl: explorerTx(sig), dryRun: false };
}

async function verify(docHash) {
  if (dryRun) return { exists: false, revoked: false, dryRun: true };
  const info = await connection.getAccountInfo(recordPda(docHash), "confirmed");
  const rec = info && info.owner.equals(programId) ? decodeRecord(info.data) : null;
  if (!rec) return { exists: false, revoked: false };
  return { exists: true, ...rec, status: rec.revoked ? "REVOKED" : "GENUINE" };
}

module.exports = { init, health, anchor, anchorBatch, revoke, verify, _test: { disc, DISC_ISSUE, DISC_REVOKE, DISC_RECORD, decodeRecord } };
