<div align="center">

# Hakika, on Solana

**Trust, Verified.**

Tamper-proof university credentials. A fingerprint of every certificate lives on Solana, and anyone can check it from a QR code in seconds.

![Solana](https://img.shields.io/badge/Solana-devnet-9945FF) ![Anchor](https://img.shields.io/badge/Anchor-1.2.2-5B3DF5) ![Node](https://img.shields.io/badge/Node-18%2B-339933) ![Status](https://img.shields.io/badge/status-hackathon%20prototype-orange)

</div>

> **Prototype with FAKE data. Not an official university system.** Built for the Dev3pack Global Hackathon (Nairobi build station). The first version of Hakika ran on Avalanche for MUT Innovation Week; this repository ports the chain layer to Solana. See [What is reused](#what-is-new-and-what-is-reused).

# Hakika: Scan it. Know it's real.

**Fake certificates, ended by a QR code.** Hakika puts a tamper-proof fingerprint of every university document on Solana, so anyone can check a certificate in seconds, with no app and no wallet.

> **Prototype with FAKE demo data. Not an official university system.** Built for the Dev3pack Global Hackathon by Team Ideators, Murang'a University of Technology (Kenya).

## Live links

| | |
|---|---|
| Verify a document |//https://inspiring-chaja-007502.netlify.app/ |
| Solana program (devnet) | [`HHuQH1QbVPDoSp2VUYLHKMQdRAea2ZZmbTYhse8LNSxj`](https://explorer.solana.com/address/HHuQH1QbVPDoSp2VUYLHKMQdRAea2ZZmbTYhse8LNSxj?cluster=devnet) |
| Issuer wallet | [`CoDCsXAtJZBhjF255teaxFDJi5ZGhZefc8yhvzhFifD6`](https://explorer.solana.com/address/CoDCsXAtJZBhjF255teaxFDJi5ZGhZefc8yhvzhFifD6?cluster=devnet) |
| Code | https://github.com/Machajose/Hakika_Solana |
| Demo video | https://vimeo.com/1250897880?fl=pl&fe=sh |

## The problem

A paper certificate proves nothing, because a good forgery looks identical. Kenya's Public Service Commission audit (Feb 2024) found **1,280 of 53,599** KNEC certificates it checked were not genuine, and 787 of 29,314 from other agencies. Checking with a university today means letters, calls and weeks of waiting, so most employers never check.

## What Hakika does

| Who | What they get |
|---|---|
| **Student** | Requests clearance, tracks each office's decision, gets documents with a QR code |
| **University offices** | An approval queue, an audit trail, and a one-click revoke |
| **Employer or anyone** | Scans the QR, types the name on the paper, sees **GENUINE**, **REVOKED** or **NOT VERIFIED** |

## How it works

1. **Clear.** A student requests clearance in the university's system. Each office approves or declines.
2. **Issue.** When everything is cleared, the university issues the certificate. The service computes a fingerprint (a keccak256 hash of the document's details plus a secret salt) and builds the PDF with a QR code.
3. **Anchor.** Only the 32-byte fingerprint is written to a small account on Solana. No names, no personal data.
4. **Verify.** Scanning the QR opens the verify page. The verifier types the name or registration number printed on the paper. The page recomputes the fingerprint in the browser and reads the Solana account directly.
5. **Revoke.** If a document is cancelled, the same account is marked revoked, and the same QR shows **REVOKED** straight away.

Change one letter on a certificate and the fingerprint no longer matches, so it shows **NOT VERIFIED**.

## Why Solana

- Verifying is a plain read of one account: free, fast, and needs no wallet.
- The record's address is computed from the issuer and the fingerprint (a PDA). The verify page finds a record with no database, and nobody else can plant a record that looks like the university's.
- Issuing costs a tiny fee plus a small storage deposit.

## Tech stack

- **Solana program:** Rust, Anchor (`issue` and `revoke`, about 100 lines)
- **Service:** Node.js, Express, `@solana/web3.js`, `pdf-lib`, `qrcode`
- **University system:** Oracle Autonomous Database and Oracle APEX
- **Verify page:** static HTML and JavaScript, hosted on Netlify
- **Infrastructure:** Oracle Cloud VM, Caddy, systemd

## Try it in 60 seconds

1. Open the verify page and scan a sample certificate's QR code (or follow the demo video).
2. Type the name printed on the certificate. You see **GENUINE**.
3. Press "Demo: change one letter and re-check". You see **NOT VERIFIED**.
4. Revoke the document in the university app and scan again. You see **REVOKED**.

## Repository map

```
programs/hakika-registry/   Solana program (Rust, Anchor)
anchor-service/             Issuing service: PDF + QR, lookup, writes to Solana
verify-web/                 Public verify page (static, no build step)
docs/                       Setup, deployment, Rust guide, Oracle notes
```

## What is new, and what is reused

Hakika first ran on Avalanche for a university innovation week. For this hackathon we rebuilt the chain layer on Solana.

- **New in this repository:** the Solana program, the Solana chain layer, the verify page that reads Solana accounts, tests and docs.
- **Reused from our earlier prototype:** the PDF and QR generation, the ticket-and-lookup logic, the fingerprint recipe, and the Oracle database and APEX app.

## Security and privacy

- Only a fingerprint is on-chain. Names never touch the blockchain.
- The QR holds a random one-time ticket, not the student's details.
- Five wrong name guesses lock a document for one hour.
- Only the issuer wallet can revoke a record.

## Honest limits

- This is a devnet prototype with fake data, not an official university system.
- The blockchain proves a record was issued and not changed. It cannot prove the issuing office was honest.
- The service holds the issuer key. A real rollout needs a hardware key or a multisig.
- The student details behind the QR live on our service. If it's down, the lookup fails.

## Roadmap

1. Multisig issuer, so no single key can issue.
2. A `close` instruction to refund storage deposits.
3. Batch issue for a whole graduating class.
4. A pilot with a real registrar, then mainnet.

## Team

Team Ideators, Murang'a University of Technology, Kenya.
