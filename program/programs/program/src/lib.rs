use anchor_lang::prelude::*;
pub mod error;
pub mod events;
pub mod instructions;
pub mod state;
pub mod token_extensions;
pub use instructions::*;

declare_id!("4yBSLwXvYQhHExDuvuuEsaHfUC392SdRSiM8r6m832Mj");

/// Longest lock the program accepts: ten years, counting every year as a leap
/// year so any calendar date ten years out fits. Real locks are months to a
/// few years. The bound exists to catch unit bugs: an unlock time sent in
/// milliseconds instead of seconds lands tens of thousands of years out and
/// would otherwise lock the funds for good.
pub const MAX_LOCK_SECONDS: i64 = 10 * 366 * 24 * 60 * 60;

#[program]
pub mod token_vault_project {
    use super::*;

    pub fn lock_tokens(ctx: Context<LockTokens>, amount: u64, unlock_time: i64) -> Result<()> {
        instructions::handle_lock_tokens(ctx, amount, unlock_time)
    }

    pub fn top_up_vault(ctx: Context<TopUpVault>, amount: u64) -> Result<()> {
        instructions::handle_top_up_vault(ctx, amount)
    }

    pub fn withdraw_tokens(ctx: Context<WithdrawTokens>) -> Result<()> {
        instructions::handle_withdraw_tokens(ctx)
    }
}
