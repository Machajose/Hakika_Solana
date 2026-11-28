<div align="center">

# Hakika, on Solana

**Scan it. Know it's real.**

Tamper-proof university credentials. A fingerprint of every certificate lives on Solana, and anyone can check it from a QR code in seconds.

![Solana](https://img.shields.io/badge/Solana-devnet-9945FF) ![Anchor](https://img.shields.io/badge/Anchor-1.2.2-5B3DF5) ![Node](https://img.shields.io/badge/Node-18%2B-339933) ![Status](https://img.shields.io/badge/status-hackathon%20prototype-orange)

</div>

> **Prototype with FAKE data. Not an official university system.** Built for the Dev3pack Global Hackathon (Nairobi build station). The first version of Hakika ran on Avalanche for MUT Innovation Week; this repository ports the chain layer to Solana. See [What is reused](#what-is-new-and-what-is-reused).

## The problem

A paper certificate proves nothing: a good forgery looks identical. Kenya's Public Service Commission audit (Feb 2024) found 1,280 of 53,599 KNEC certificates checked were not genuine, and 787 of 29,314 from other agencies.

## What Hakika does

| Who | What they get |
|---|---|
| **Student** | Requests clearance, tracks each office, receives certificates with a QR code |
| **University offices** | An approval queue and an audit trail |
| **Employer / anyone** | Scans the QR, types the name on the paper, sees **GENUINE**, **REVOKED** or **NOT VERIFIED** |

## How it works

```mermaid
flowchart LR
  A[APEX app<br/>Oracle Autonomous DB] -->|all offices cleared| B[Anchor service<br/>Node on a VM]
  B -->|PDF + QR| A
  B -->|issue / revoke| C[(Solana program<br/>Anchor / Rust)]
  D[Employer scans QR] --> E[Verify page<br/>static site]
  E -->|lookup + typed name| B
  E -->|read record, free| C
```

1. **Issue.** The service builds the PDF, computes `keccak256("MUTV1|docId|docType|regNo|name|program|issuedOn|salt")`, and writes only that 32-byte fingerprint to a small Solana account.
2. **Scan.** The QR holds a one-time ticket, not the details.
3. **Verify.** The page asks for the name or registration number on the paper, recomputes the fingerprint in the browser, and reads the Solana account directly. A dishonest server cannot make a fake look genuine.

## Repository map

```
programs/hakika-registry/   The Solana program (Rust, Anchor): issue + revoke. ~100 lines.
anchor-service/             The issuing desk (Node): PDF + QR, lookup, talks to Solana
verify-web/                 The public verify page (static HTML, no build step)
docs/                       SETUP, RUST-FOR-HAKIKA, DEPLOY, ORACLE-REUSE, HACKATHON
```

## Quick start

| Step | Command or guide |
|---|---|
| 1. Never used Rust? | [docs/SETUP.md](docs/SETUP.md) (Playground path needs no installs) |
| 2. Understand the program | [docs/RUST-FOR-HAKIKA.md](docs/RUST-FOR-HAKIKA.md) |
| 3. Deploy to devnet | `anchor build && anchor keys sync && anchor build && anchor deploy` |
| 4. Run the service | `cd anchor-service && npm install && npm run wallet && cp .env.example .env` |
| 5. Prove it works | `npm test && npm run smoke` |
| 6. Go live (VM, Netlify, APEX) | [docs/DEPLOY.md](docs/DEPLOY.md), [docs/ORACLE-REUSE.md](docs/ORACLE-REUSE.md) |
| 7. Pitch | [docs/HACKATHON.md](docs/HACKATHON.md) |

With no `PROGRAM_ID` set, the service starts in **dry-run mode**: it makes real PDFs and QR codes but sends nothing to Solana.

## What is new, and what is reused

| New in this repo | Reused from the Avalanche prototype |
|---|---|
| Solana program (`programs/`) | PDF layouts and QR generation (`pdf.js`) |
| Solana chain layer (`chain.js`) | Ticket-and-lookup QR logic (`lookup.js`), batch import (`batch.js`) |
| Verify page reading Solana accounts | The fingerprint recipe (MUTV1) |
| Docs and tests | The Oracle database, APEX app and clearance logic (unchanged) |

## Security notes

- Only a fingerprint is on-chain. Names stay off the chain.
- The QR carries a random ticket. Five wrong name guesses lock a document for an hour.
- `keys/issuer.json` and `.env` are git-ignored. Never commit them.
- The record address includes the issuer, so nobody else can plant a record that looks like yours.

## Status (honest)

- The Rust program compiles. The Node service, fingerprint, instruction encoding and account decoding have offline tests (`npm test`). The verify page was exercised in a browser against a mocked network.
- **Not yet run against a live Solana validator.** Your first `npm run smoke` is that test. If it fails, the error message will say which step.

## Team

Team Ideators, Murang'a University of Technology.
