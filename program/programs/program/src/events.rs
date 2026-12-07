//! Events emitted with `emit!`, so indexers and the API can read each vault
//! action from the transaction logs (`Program data: ...`) without parsing text.
//! Amounts are base units actually moved, after any Token-2022 transfer fee.

use anchor_lang::prelude::*;

#[event]
pub struct TokensLocked {
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub lockbox: Pubkey,
    pub vault: Pubkey,
    /// Base units the vault received.
    pub amount_received: u64,
    pub total_deposited: u64,
    /// Unix seconds.
    pub unlock_time: i64,
}

#[event]
pub struct VaultToppedUp {
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub lockbox: Pubkey,
    pub vault: Pubkey,
    /// Base units the vault received.
    pub amount_received: u64,
    pub total_deposited: u64,
    /// Unix seconds.
    pub unlock_time: i64,
}

#[event]
pub struct TokensWithdrawn {
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub lockbox: Pubkey,
    pub vault: Pubkey,
    /// Base units sent out of the vault (the user receives this minus any
    /// Token-2022 transfer fee).
    pub amount_withdrawn: u64,
    /// Unix seconds.
    pub unlock_time: i64,
    /// False when withheld transfer fees kept the vault account open for reuse.
    pub vault_closed: bool,
}
