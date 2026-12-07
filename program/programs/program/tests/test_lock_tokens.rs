mod common;

use common::{TestContext, INITIAL_MINT_AMOUNT, LOCK_AMOUNT};
use program::{events::TokensLocked, MAX_LOCK_SECONDS};
use solana_signer::Signer;

#[test]
fn test_lock_tokens_transfers_to_vault_and_initializes_lockbox() {
    let mut ctx = TestContext::new();
    assert_eq!(ctx.user_token_balance(), INITIAL_MINT_AMOUNT);

    let unlock_time = ctx.future_unlock_time(3_600);
    ctx.send_lock_tokens(LOCK_AMOUNT, unlock_time)
        .expect("lock_tokens should succeed");

    let lockbox = ctx.lockbox_state();
    assert_eq!(lockbox.owner, ctx.user.pubkey());
    assert_eq!(lockbox.token_mint, ctx.mint);
    assert_eq!(lockbox.total_deposited, LOCK_AMOUNT);
    assert_eq!(lockbox.unlock_time, unlock_time);

    assert_eq!(ctx.user_token_balance(), INITIAL_MINT_AMOUNT - LOCK_AMOUNT);
    assert_eq!(ctx.vault_balance(), LOCK_AMOUNT);
}

#[test]
fn test_lock_tokens_rejects_zero_amount() {
    let mut ctx = TestContext::new();
    let unlock_time = ctx.future_unlock_time(3_600);

    let result = ctx.send_lock_tokens(0, unlock_time);
    assert!(result.is_err(), "zero-amount lock should fail");
    assert!(result.unwrap_err().contains("ZeroAmount"));
    assert!(!ctx.lockbox_exists());
    assert_eq!(ctx.user_token_balance(), INITIAL_MINT_AMOUNT);
}

#[test]
fn test_lock_tokens_rejects_unlock_time_in_past() {
    let mut ctx = TestContext::new();

    for offset in [0, -1, -3_600] {
        let unlock_time = ctx.future_unlock_time(offset);
        let result = ctx.send_lock_tokens(LOCK_AMOUNT, unlock_time);
        assert!(
            result.is_err(),
            "unlock_time now{offset:+} should be rejected"
        );
        assert!(result.unwrap_err().contains("UnlockTimeInPast"));
        ctx.next_blockhash();
    }
    assert!(!ctx.lockbox_exists());
    assert_eq!(ctx.user_token_balance(), INITIAL_MINT_AMOUNT);
}

#[test]
fn test_lock_tokens_accepts_the_longest_allowed_lock() {
    let mut ctx = TestContext::new();
    let unlock_time = ctx.future_unlock_time(MAX_LOCK_SECONDS);

    ctx.send_lock_tokens(LOCK_AMOUNT, unlock_time)
        .expect("a lock exactly at the maximum duration should succeed");
    assert_eq!(ctx.lockbox_state().unlock_time, unlock_time);
}

#[test]
fn test_lock_tokens_rejects_unlock_time_beyond_max_duration() {
    let mut ctx = TestContext::new();
    // A realistic clock (December 2026), so a milliseconds value is far out.
    ctx.warp_past_unlock(1_796_000_000 - 1);
    let now = ctx.future_unlock_time(0);
    // One second past the bound, and the classic bug: milliseconds sent as seconds.
    for unlock_time in [now + MAX_LOCK_SECONDS + 1, now * 1_000, i64::MAX] {
        let result = ctx.send_lock_tokens(LOCK_AMOUNT, unlock_time);
        let error = result.expect_err("an unlock time past the bound must be rejected");
        assert!(error.contains("UnlockTimeTooFar"), "{error}");
        ctx.next_blockhash();
    }
    assert!(!ctx.lockbox_exists());
    assert_eq!(ctx.user_token_balance(), INITIAL_MINT_AMOUNT);
}

#[test]
fn test_lock_tokens_emits_locked_event() {
    let mut ctx = TestContext::new();
    let unlock_time = ctx.future_unlock_time(3_600);

    ctx.send_lock_tokens(LOCK_AMOUNT, unlock_time)
        .expect("lock_tokens should succeed");

    let events = ctx.events::<TokensLocked>();
    assert_eq!(events.len(), 1);
    let event = &events[0];
    assert_eq!(event.owner, ctx.user.pubkey());
    assert_eq!(event.mint, ctx.mint);
    assert_eq!(event.lockbox, ctx.lockbox_pda().0);
    assert_eq!(event.vault, ctx.vault_address());
    assert_eq!(event.amount_received, LOCK_AMOUNT);
    assert_eq!(event.total_deposited, LOCK_AMOUNT);
    assert_eq!(event.unlock_time, unlock_time);
}
