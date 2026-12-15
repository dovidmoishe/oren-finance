# Oren Vault program

An Anchor program that time-locks a user's tokens. The user locks an amount
until a chosen time, may top up the same lock, and withdraws everything once
the time has passed. Nobody, including Oren, can move the tokens before then.

- Program id: `4yBSLwXvYQhHExDuvuuEsaHfUC392SdRSiM8r6m832Mj` (not deployed on
  devnet or mainnet as of December 2026; the API keeps vault actions off until
  `VAULT_PROGRAM_LIVE=true`).
- Accounts: `lockbox` PDA `["lockbox", owner, mint]` holds the lock state;
  `token_vault` PDA `["token_vault", lockbox]` is the token account the
  lockbox owns.
- Instructions: `lock_tokens(amount, unlock_time)`, `top_up_vault(amount)`,
  `withdraw_tokens()`. The interface is in [`idl/program.json`](idl/program.json).

## Build and test

```bash
cargo +1.95.0 install cargo-build-sbf --version 4.6.0 --locked   # once; the tool needs rustc 1.95+
make -C program ci     # fmt, clippy, SBF build, LiteSVM tests, IDL check
make -C program test   # build target/deploy/program.so, then cargo test
make -C program idl    # regenerate idl/program.json after an interface change
```

The Rust toolchain comes from `rust-toolchain.toml`; `cargo-build-sbf`
downloads the pinned platform tools (`v1.58`) on first use. The tests load
`target/deploy/program.so`, which is why `make test` builds it first. The SBF
target is SBPF v0 (`SBF_ARCH` in the Makefile): it loads on every cluster and
in LiteSVM. Change it only together with the deploy steps below.

The IDL is generated with `anchor-lang-idl`, the library behind
`anchor idl build`, through `tools/idl`, so no Anchor CLI is needed. CI fails
if the committed IDL differs from the source, and
`apps/api/src/vault/vault-idl-contract.spec.ts` checks the API's hand-built
instructions (discriminators, account order, signer and writable flags, PDA
seeds, argument layout) against it.

## Rules the program enforces

- `amount > 0`, and the vault must actually receive tokens.
- `unlock_time` is in the future and at most `MAX_LOCK_SECONDS` (ten years,
  counting every year as 366 days) away. Real locks are months to a few
  years; the bound exists so a unit bug, such as an unlock time in
  milliseconds, fails instead of locking funds for tens of thousands of
  years. The web app's date picker and the API do not cap the date yet; they
  should reject dates past ten years with a clear message rather than let the
  transaction fail.
- Deposits record what the vault received, after any Token-2022 transfer fee.
- Withdraw sends the whole vault balance to the owner and closes the lockbox.
  The vault token account closes too, unless Token-2022 withheld transfer fees
  keep it open; the next lock then reuses it (`init_if_needed`).

Every action emits an Anchor event (`TokensLocked`, `VaultToppedUp`,
`TokensWithdrawn`) with owner, mint, lockbox, vault, amount and unlock time.
They appear in the logs as `Program data: <base64>` and replace the earlier
free-text `msg!` lines, which nothing parsed.

Error codes are `6000 + position` in `src/error.rs`. Append new variants at
the end; never reorder them.

## Token-2022 extension policy

The program checks the mint's extensions before a lock, and accepts only an
allowlist. Any other extension, including types added to Token-2022 after the
build, is rejected.

| Extension | Policy | Why |
|---|---|---|
| Transfer hook with a program set | Rejected | Hooked transfers need extra accounts this program does not forward, so a withdraw could not run. |
| Transfer hook with no program (dormant) | Accepted | Every supported stock mint has one. See the trade-off below. |
| Non-transferable | Rejected | Tokens could never enter or leave the vault. |
| Default account state = frozen | Rejected | The new vault account would start frozen. |
| Permanent delegate | Accepted | Used by xStocks and Backpack. See below. |
| Pausable | Accepted | Used by all supported issuers. A paused mint makes a lock fail cleanly and delays a withdraw until unpaused. |
| Transfer fee | Accepted | Deposits count what arrived; withdraw handles withheld fees. |
| Scaled UI amount, interest-bearing, metadata, group, mint close authority, confidential transfer/fee/mint-burn | Accepted | Do not affect moving public balances in and out of the vault. |

### What the supported stock mints use

Checked on mainnet in December 2026 for AAPL from each issuer Jupiter lists
(`XsbEhLAt...JzJp` xStocks, `123mYEnR...8ondo` Ondo Global Markets,
`AAPLEDt8...nB8` Backpack Securities). All three are Token-2022 mints with a
freeze authority, `Pausable` (not paused), `DefaultAccountState` = initialized,
`ConfidentialTransferMint`, `ScaledUiAmount`, metadata, and a **dormant
transfer hook** whose authority is set but whose program is not. xStocks and
Backpack also have a **permanent delegate**. None has a transfer fee.

The previous policy rejected any transfer hook whose authority was set, so it
rejected every one of these mints. The program could not have locked the
stocks Oren offers. The LiteSVM tests now lock, top up and withdraw against
byte-for-byte copies of the xStocks and Ondo mint accounts
(`tests/fixtures/`).

### Trade-offs the product accepts

These are issuer controls. They apply to the tokens wherever they are held,
so locking them in the vault adds no new power, but users should know:

- **Permanent delegate.** The issuer can transfer or burn tokens from any
  account, including a vault, at any time, for example under a court order.
  A lock does not protect against the issuer.
- **Freeze and pause.** The issuer can freeze the vault account or pause the
  mint. A withdraw then fails until they lift it; nothing is lost, and the
  lock stays withdrawable afterwards.
- **Dormant transfer hook.** The hook authority can later point the hook at
  a program. From then on, withdraws from this program would fail because it
  does not forward the hook's extra accounts. The funds would stay in the
  vault, owned by the lockbox, until the program is upgraded to forward hook
  accounts (or the issuer removes the hook). This is the main reason the
  program must stay upgradeable, under a multisig, while it holds stock
  tokens. In a wallet the same change would only require newer wallet
  software.

## Upgrade authority

Until it is made immutable, whoever holds the upgrade authority can replace
the program and take every locked token. Policy:

1. Before `VAULT_PROGRAM_LIVE=true` on mainnet, transfer the upgrade
   authority to a multisig (Squads v4 recommended) with at least 2-of-3
   signers on separate hardware wallets held by different people. No single
   laptop key may hold it.
2. Every upgrade is a Squads proposal that names the commit, the verifiable
   build hash and the reason; signers rebuild and compare the hash before
   approving.
3. Keep it upgradeable while supported mints have dormant transfer hooks
   (see above). Revisit making it immutable only if that changes.
4. Record the authority address and signer set in the deploy log below.

## Verifiable build

Build inside the pinned Docker image so anyone can reproduce the hash:

```bash
cargo install solana-verify --locked
cd program
solana-verify build --library-name program
solana-verify get-executable-hash target/deploy/program.so
# After deploy, compare with what is on chain:
solana-verify get-program-hash -u mainnet-beta 4yBSLwXvYQhHExDuvuuEsaHfUC392SdRSiM8r6m832Mj
```

Then submit the commit for public verification (`solana-verify
verify-from-repo ... --remote`) so explorers show it as verified.

## Deploy runbook

The program keypair for `4yBS...` must be available for the first deploy
only; keep it offline afterwards.

1. `make -C program ci` passes on the commit; CI is green.
2. Make the verifiable build and note the executable hash.
3. Devnet first: `solana program deploy -u devnet target/deploy/program.so
   --program-id <program-keypair.json>`; run a lock, top-up and withdraw with
   a test mint, and with an xStocks devnet mint if one exists.
4. Mainnet, first deploy:
   - `solana program deploy -u mainnet-beta target/deploy/program.so
     --program-id <program-keypair.json> --with-compute-unit-price <micro-lamports>`
   - `solana program set-upgrade-authority 4yBS... --new-upgrade-authority
     <SQUADS_VAULT> --skip-new-upgrade-authority-signer-check`
   - `solana program show 4yBS...` shows the multisig as authority.
5. Mainnet upgrades: `solana program write-buffer target/deploy/program.so`,
   `solana program set-buffer-authority <BUFFER> --new-buffer-authority
   <SQUADS_VAULT>`, then create the upgrade proposal in Squads. After it
   executes, compare `get-program-hash` with the build hash.
6. Upload the IDL if clients need it on chain (`anchor idl init/upgrade` via
   the multisig), and only then set `VAULT_PROGRAM_LIVE=true` for the API.

### security.txt

Before mainnet, embed contact details with
[`solana-security-txt`](https://github.com/neodyme-labs/solana-security-txt)
so researchers can reach the team. The contact address is a decision for the
team, so it is not in the source yet:

```rust
#[cfg(not(feature = "no-entrypoint"))]
solana_security_txt::security_txt! {
    name: "Oren Vault",
    project_url: "https://oren.finance",
    contacts: "email:<security contact>",
    policy: "<disclosure policy URL>",
    source_code: "<public repository URL>"
}
```
