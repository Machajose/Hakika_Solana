# Rust for Hakika: only what you need

Open `programs/hakika-registry/src/lib.rs` next to this page. It is the whole program.

## The five ideas

1. **Program = a few functions.** Each `pub fn` inside `#[program]` is something a wallet can ask the chain to do. Ours: `issue` and `revoke`.
2. **Accounts = the storage.** A Solana program has no variables that survive. It keeps data in separate "accounts". Our account type is `Record` (the `#[account]` struct): fingerprint, issuer, issued time, revoked flag.
3. **`#[derive(Accounts)]` lists what a call may touch.** `Issue` says: you must give me a new `record`, the `issuer` who signs and pays, and the `system_program`. Anchor checks all of it before your function runs.
4. **PDA = an address computed from a recipe.** `seeds = [b"doc", issuer, doc_hash]` means the address of a document's Record is always the same for the same issuer and fingerprint. That is how the verify page finds a record with no database: it recomputes the address and looks.
5. **`Result<()>` and `?`.** Functions return success or an error. `?` means "if this failed, stop and return the error". `require!(cond, Err)` is "stop unless cond is true".

## What each line of `issue` does

| Line | Meaning |
|---|---|
| `let record = &mut ctx.accounts.record;` | Borrow the new account so I can write into it |
| `record.doc_hash = doc_hash;` | Store the fingerprint |
| `record.issuer = ctx.accounts.issuer.key();` | Remember who issued it |
| `Clock::get()?.unix_timestamp` | The chain's own time (cannot be faked by us) |
| `ctx.bumps.record` | A number Anchor found while computing the PDA; stored so `revoke` can reuse it |

## Why `revoke` is safe

`has_one = issuer` on the `Revoke` accounts means the wallet that signs must equal the `issuer` saved inside the Record. Nobody else can revoke it.

## Words you will meet

- **lamport**: 1 SOL = 1,000,000,000 lamports.
- **rent**: storing an account needs a small deposit (about 0.0015 SOL for ours). This version does not refund it.
- **devnet**: the free practice network. Real money is never involved.
- **IDL**: a JSON description of the program. We do not need it: `chain.js` builds the two instructions by hand.

## Edit safely

If you change the `Record` struct, you must also change `decodeRecord` in `anchor-service/src/chain.js` AND the decode block in `verify-web/index.html`. The byte layout is: 8 tag, 32 hash, 32 issuer, 8 issued_at, 8 revoked_at, 1 revoked, 1 bump.
