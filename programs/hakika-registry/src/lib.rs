//! Hakika registry: a public list of document fingerprints (hashes) on Solana.
//!
//! One small account ("Record") is created per document. It holds ONLY the 32-byte
//! fingerprint, who issued it, when, and whether it was revoked. Nothing personal.
//!
//! Two actions exist:
//!   issue  - the university's wallet writes a new Record
//!   revoke - the SAME wallet marks that Record as revoked
//! Anyone can read a Record (reading is free and needs no wallet).

use anchor_lang::prelude::*;

// This is the program's address. Anchor replaces it for you when you run `anchor keys sync`.
declare_id!("11111111111111111111111111111111");

#[program]
pub mod hakika_registry {
    use super::*;

    /// Store a new fingerprint. Fails if this issuer already stored the same fingerprint.
    pub fn issue(ctx: Context<Issue>, doc_hash: [u8; 32]) -> Result<()> {
        let record = &mut ctx.accounts.record;
        record.doc_hash = doc_hash;
        record.issuer = ctx.accounts.issuer.key();
        record.issued_at = Clock::get()?.unix_timestamp;
        record.revoked = false;
        record.revoked_at = 0;
        record.bump = ctx.bumps.record;
        Ok(())
    }

    /// Mark a stored fingerprint as revoked. Only the wallet that issued it may do this.
    pub fn revoke(ctx: Context<Revoke>, _doc_hash: [u8; 32]) -> Result<()> {
        let record = &mut ctx.accounts.record;
        require!(!record.revoked, HakikaError::AlreadyRevoked);
        record.revoked = true;
        record.revoked_at = Clock::get()?.unix_timestamp;
        Ok(())
    }
}

/// Accounts needed by `issue`.
#[derive(Accounts)]
#[instruction(doc_hash: [u8; 32])]
pub struct Issue<'info> {
    /// The new Record. Its address is derived from: "doc" + issuer + fingerprint,
    /// so the same issuer can never store the same fingerprint twice, and nobody
    /// else can create a record that looks like it came from this issuer.
    #[account(
        init,
        payer = issuer,
        space = 8 + Record::INIT_SPACE,
        seeds = [b"doc", issuer.key().as_ref(), doc_hash.as_ref()],
        bump
    )]
    pub record: Account<'info, Record>,

    /// The university's wallet. It signs and pays the (tiny) fee and storage deposit.
    #[account(mut)]
    pub issuer: Signer<'info>,

    pub system_program: Program<'info, System>,
}

/// Accounts needed by `revoke`.
#[derive(Accounts)]
#[instruction(doc_hash: [u8; 32])]
pub struct Revoke<'info> {
    /// `has_one = issuer` means: the signer below must be the issuer stored in the Record.
    #[account(
        mut,
        seeds = [b"doc", issuer.key().as_ref(), doc_hash.as_ref()],
        bump = record.bump,
        has_one = issuer
    )]
    pub record: Account<'info, Record>,

    pub issuer: Signer<'info>,
}

/// What is stored on-chain for each document (82 bytes + 8 byte Anchor tag).
#[account]
#[derive(InitSpace)]
pub struct Record {
    pub doc_hash: [u8; 32],
    pub issuer: Pubkey,
    pub issued_at: i64,
    pub revoked_at: i64,
    pub revoked: bool,
    pub bump: u8,
}

#[error_code]
pub enum HakikaError {
    #[msg("This document is already revoked")]
    AlreadyRevoked,
}
