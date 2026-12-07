mod common;

use common::{
    extension_type, TestContext, AAPLON_MINT, AAPLX_MINT, INITIAL_MINT_AMOUNT, LOCK_AMOUNT,
};
use program::events::TokensWithdrawn;

/// 1% transfer fee.
const FEE_BPS: u16 = 100;

fn fee(amount: u64) -> u64 {
    amount * u64::from(FEE_BPS) / 10_000
}

fn assert_lock_rejected(mut ctx: TestContext, expected_error: &str) {
    let unlock_time = ctx.future_unlock_time(3_600);
    let error = ctx
        .send_lock_tokens(LOCK_AMOUNT, unlock_time)
        .expect_err("the mint should be rejected");
    assert!(error.contains(expected_error), "{error}");
    assert!(!ctx.lockbox_exists());
    assert!(!ctx.vault_exists());
}

#[test]
fn test_lock_rejects_active_transfer_hook() {
    assert_lock_rejected(
        TestContext::with_transfer_hook_mint(),
        "TransferHookNotSupported",
    );
}

#[test]
fn test_lock_rejects_non_transferable_mint() {
    assert_lock_rejected(
        TestContext::with_raw_token_2022_mint(&[(extension_type::NON_TRANSFERABLE, vec![])]),
        "NonTransferableMint",
    );
}

#[test]
fn test_lock_rejects_mint_whose_accounts_start_frozen() {
    // AccountState::Frozen = 2.
    assert_lock_rejected(
        TestContext::with_raw_token_2022_mint(&[(extension_type::DEFAULT_ACCOUNT_STATE, vec![2])]),
        "FrozenByDefaultMint",
    );
}

#[test]
fn test_lock_rejects_unknown_extension() {
    let ctx = TestContext::with_raw_token_2022_mint(&[
        (extension_type::PERMANENT_DELEGATE, vec![7; 32]),
        (extension_type::UNKNOWN, vec![0; 8]),
    ]);
    // An extension type this build does not know fails to parse.
    assert_lock_rejected(ctx, "InvalidAccountData");
}

/// The real xStocks and Ondo mints carry a permanent delegate, pause switch,
/// scaled UI amount, confidential transfer config and a dormant transfer
/// hook. They must lock and withdraw end to end.
#[test]
fn test_supported_stock_mints_lock_and_withdraw() {
    for (name, mint) in [("AAPLx", AAPLX_MINT), ("AAPLon", AAPLON_MINT)] {
        let mut ctx = TestContext::with_mainnet_mint(mint);
        let unlock_time = ctx.future_unlock_time(3_600);

        ctx.send_lock_tokens(LOCK_AMOUNT, unlock_time)
            .unwrap_or_else(|error| panic!("{name} lock failed: {error}"));
        ctx.send_top_up_vault(LOCK_AMOUNT)
            .unwrap_or_else(|error| panic!("{name} top-up failed: {error}"));
        assert_eq!(ctx.vault_balance(), 2 * LOCK_AMOUNT, "{name}");

        ctx.warp_past_unlock(unlock_time);
        ctx.send_withdraw_tokens()
            .unwrap_or_else(|error| panic!("{name} withdraw failed: {error}"));
        assert_eq!(ctx.user_token_balance(), INITIAL_MINT_AMOUNT, "{name}");
        assert!(!ctx.lockbox_exists(), "{name}");
        assert!(!ctx.vault_exists(), "{name}");
    }
}

#[test]
fn test_transfer_fee_mint_records_what_the_vault_received() {
    let mut ctx = TestContext::with_transfer_fee_mint(FEE_BPS);
    let unlock_time = ctx.future_unlock_time(3_600);

    ctx.send_lock_tokens(LOCK_AMOUNT, unlock_time)
        .expect("lock should succeed");

    let received = LOCK_AMOUNT - fee(LOCK_AMOUNT);
    assert_eq!(ctx.vault_balance(), received);
    assert_eq!(ctx.lockbox_state().total_deposited, received);
}

/// The vault holds the fee withheld on the deposit, so Token-2022 refuses to
/// close it. The withdraw must still pay out and close the lockbox, and the
/// next lock must reuse the open vault through `init_if_needed`.
#[test]
fn test_withdraw_leaves_vault_with_withheld_fees_open_and_relock_reuses_it() {
    let mut ctx = TestContext::with_transfer_fee_mint(FEE_BPS);
    let unlock_time = ctx.future_unlock_time(3_600);
    ctx.send_lock_tokens(LOCK_AMOUNT, unlock_time)
        .expect("lock should succeed");
    let in_vault = LOCK_AMOUNT - fee(LOCK_AMOUNT);

    ctx.warp_past_unlock(unlock_time);
    ctx.send_withdraw_tokens()
        .expect("withdraw should succeed despite withheld fees");

    assert_eq!(
        ctx.user_token_balance(),
        INITIAL_MINT_AMOUNT - LOCK_AMOUNT + in_vault - fee(in_vault)
    );
    assert!(!ctx.lockbox_exists(), "the lockbox always closes");
    assert!(ctx.vault_exists(), "withheld fees keep the vault open");
    assert_eq!(ctx.vault_balance(), 0);
    let events = ctx.events::<TokensWithdrawn>();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].amount_withdrawn, in_vault);
    assert!(!events[0].vault_closed);

    let balance_before_relock = ctx.user_token_balance();
    let second_unlock = ctx.future_unlock_time(7_200);
    ctx.next_blockhash();
    ctx.send_lock_tokens(LOCK_AMOUNT, second_unlock)
        .expect("a new lock should reuse the open vault");

    let lockbox = ctx.lockbox_state();
    assert_eq!(lockbox.total_deposited, LOCK_AMOUNT - fee(LOCK_AMOUNT));
    assert_eq!(lockbox.unlock_time, second_unlock);
    assert_eq!(ctx.vault_balance(), LOCK_AMOUNT - fee(LOCK_AMOUNT));
    assert_eq!(
        ctx.user_token_balance(),
        balance_before_relock - LOCK_AMOUNT
    );
    ctx.next_blockhash();
    let error = ctx
        .send_withdraw_tokens()
        .expect_err("the new lock enforces its own unlock time");
    assert!(error.contains("TokenStillLocked"), "{error}");
}
