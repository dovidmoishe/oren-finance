use anchor_lang::prelude::*;

// Append new variants at the end: each variant's position is its on-chain
// error code (6000 + index), and clients match on those codes.
#[error_code]
pub enum ErrorCode {
    #[msg("The lock period has not expired yet.")]
    TokenStillLocked,
    #[msg("Deposit amount must be greater than zero.")]
    ZeroAmount,
    #[msg("Total deposited would overflow.")]
    DepositOverflow,
    #[msg("Unlock time must be in the future.")]
    UnlockTimeInPast,
    #[msg("Mints with an active transfer hook are not supported.")]
    TransferHookNotSupported,
    #[msg("Unlock time is more than ten years away.")]
    UnlockTimeTooFar,
    #[msg("The vault balance went down during a deposit.")]
    VaultBalanceDecreased,
    #[msg("Non-transferable mints cannot be locked.")]
    NonTransferableMint,
    #[msg("Mints whose new accounts start frozen are not supported.")]
    FrozenByDefaultMint,
    #[msg("The mint has a Token-2022 extension this vault does not support.")]
    UnsupportedMintExtension,
}
