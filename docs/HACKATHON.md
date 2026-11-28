# Hackathon notes (Dev3pack, 27 to 29 Nov 2026)

## Before you submit: read the rules

The Dev3pack site (<https://hack.dev3pack.xyz/>) did not show whether you may start from existing code. Open its FAQ and the registration form, and answer honestly. This repo is new, and its README says plainly that the PDF/QR service, the lookup logic and the Oracle app were reused from an earlier Avalanche prototype. The new work is the Solana program, the Solana chain layer, the new verify page and the port. Keep your commit history honest: commit as you work.

## The 90-second pitch

> Fake certificates are an African hiring problem. Kenya's Public Service Commission audit in 2024 found 1,280 of 53,599 KNEC certificates it checked were not genuine. Hakika puts a fingerprint of every certificate on Solana. Scan the QR, type the name printed on the paper, and in seconds you see GENUINE, REVOKED or NOT VERIFIED. No app, no wallet, no personal data on the chain.

## Why Solana fits this

- A verification is a plain read of one small account: free, no wallet, fast.
- The address of a record is computed from the issuer and the fingerprint (a PDA), so the verify page needs no database and cannot be pointed at a fake issuer.
- Issuing costs a base fee of about 0.000005 SOL plus a small storage deposit (about 0.0015 SOL).

## Demo order (5 minutes)

1. APEX: request clearance, offices approve.
2. Issue the certificate; open the Solana Explorer link from the result.
3. Scan the QR on the PDF, type the name: GENUINE.
4. Tap "Demo: change one letter": NOT VERIFIED.
5. Revoke in APEX, scan again: REVOKED.

## Honest limits (say them before the judges ask)

- Devnet and fake data. Not an official MUT system.
- The chain proves a record was issued and not changed. It cannot prove the issuing office was honest.
- The service holds the issuer key. A real deployment needs a hardware key or multisig.
- The details behind the QR live on the service (off-chain). If it is down, the lookup fails, though a QR with a copy of the details would still verify on-chain.
- Record deposits are not refunded in this version (no `close` instruction yet).

## Good stretch goals (only if the core demo is solid)

1. Multisig issuer (Squads) so no single key can issue.
2. A `close` instruction that refunds the deposit.
3. Batch issue for a whole graduating class in fewer transactions.
