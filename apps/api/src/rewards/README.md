# Weekly stock rewards

The pilot counts finalized eligible Oren stock buys and sells from Monday 00:00 UTC through the next Monday, exclusive. A verified account needs at least $50 gross volume and two distinct executed orders. The ten highest-volume eligible accounts each receive a $5 award. Resolve equal volumes by trade count, first fill time and stable account ID. The reward is the eligible stock with the highest buy volume, or highest sell volume for a sell-only week. Combine variants by stock before choosing its mint. Each receiving wallet can receive at most one award per week. If two shortlisted accounts share a destination, resolve the ownership conflict before settlement. Each account has seven days after settlement to claim. A timely claim remains pending through treasury delays.

## Read the report

Run from `apps/api/` after migration 0067. The operator CLI also runs in the built API image as `node dist/src/rewards/main <command>`. Set `REWARDS_DATABASE_URL` to the reporting or worker database as appropriate. Report output contains private account and wallet identifiers.

```sh
npm run rewards -- report 2026-11-23
```

The report uses the week's frozen mint list or the configured comma-separated `REWARDS_STOCK_MINTS` for historical exploration. It includes fill evidence, volume, distinct orders, shared wallets, buy-and-sell activity, eligibility decisions, claims, transaction receipts, network fees, token account rent and following-week retention. A null account identifies a group of unattributed fills. Exclude those fills from ranking. Read following-week retention after that week closes.

The read-only replay of production fills for November 23–29, 2026 returned zero finalized stock fills and zero qualifying accounts, across all observed mints. The replay made no production writes.

## Operate the pilot

Apply the migration before deploying code that reads the new execution ownership column. Enable `WEEKLY_REWARDS_ENABLED=true` on the API and worker. Set the production build variable of the same name to expose the Portfolio component. For a local web build use `NEXT_PUBLIC_WEEKLY_REWARDS_ENABLED=true`. Both are off by default.

Start the optional Compose profile `rewards` with a worker-only `.env.rewards`. The worker and CLI validate it at boot (`apps/api/src/config/rewards-worker-env.ts`) and refuse to start with payouts on but treasury, Alchemy or alert settings missing. Give the worker its own database login with SELECT on executions, trade_fills, trade_approvals, mcp_delegated_executions, mcp_trade_intents, execution_jobs and the reward tables, plus INSERT and UPDATE on reward_weeks and reward_awards. Give a separate operator login permission to maintain reward_clearances, reward_reviews and the pause flag. A repair operator also needs SELECT on awards and UPDATE on status, attempts, signature, signed_tx, issue, alerted_issue and last_checked. Verify API runtime grants from the migration. The production API and web containers must not receive the treasury authorization key.

Set `REWARDS_FIRST_WEEK` to the first approved Monday (YYYY-MM-DD) and `REWARDS_STOCK_MINTS` to the approved transferable stock mints. The worker freezes that list per week. Use a new rules version for future rule changes. Settlement waits at least fifteen minutes after close for fill reconciliation. Investigate outstanding or dead analytics jobs before settling.

Use verified eligibility evidence for each account and mint. An operator can import reusable, expiring clearances. A valid clearance qualifies an account automatically. A shared wallet, an unverified prospective winner or a rapid reversal needs review. The pilot flags opposite orders of approximately the same stock quantity (within 10% of each other) in five minutes. A flag requests review and does not change the volume score. Record the issuer or regional eligibility reference and published anti-abuse decision in the reason. Review first if transactions or accounts appear linked. Review or exclude the next candidate if an exclusion changes the top ten.

```sh
npm run rewards -- clear ACCOUNT_ID MINT EXPIRY_ISO COUNTRY_CODE "eligibility evidence reference"
npm run rewards -- review WEEK ACCOUNT_ID allow "verified eligibility and activity"
npm run rewards -- review WEEK ACCOUNT_ID exclude "published exclusion and evidence"
npm run rewards -- pause WEEK
npm run rewards -- resume WEEK
```

Each award moves through `unclaimed`, `claimed`, `signed` and `paid`. Status is a constrained column and changes only through the rewards state machine (`apps/api/src/rewards/payout-states.ts`).

A finalized failed transfer moves the award to `failed`, holds it and alerts the operator. After correcting the cause, run `npm run rewards -- retry-failed AWARD_ID FAILED_SIGNATURE` to authorize a fresh attempt.

After expiry, a missing receipt moves the award to `unconfirmed`. It stays bound to its original signature: the worker alerts the operator once and keeps checking for that receipt, so a late receipt still settles it. It is never re-signed automatically. Once the operator has reviewed the attempt, run `npm run rewards -- retry-expired AWARD_ID EXPIRED_SIGNATURE`. The command re-proves, at that moment, that the blockhash has expired, no finalized receipt or signature status exists, and the treasury's complete finalized history from before the attempt was prepared does not contain it. If any check fails, it refuses and changes nothing. If the worker records a receipt while the command runs, the receipt wins. Keep payouts paused after a database restore until every potentially affected award is reconciled against the treasury history, including payments after the backup.

Pause suspends new worker actions for that week. Users can still submit claims. A transfer already broadcast may finalize while paused.

## Fund and verify the signer

Use a dedicated Privy Solana wallet. Its owner and policy administration must remain outside the worker. Attach a single restricted additional signer for signTransaction. Review the allowlist for stock transfers and associated token account creation with the actual approved mints. Compute `REWARDS_POLICY_SHA256` from the owner-reviewed policy with Oren's existing `normalizePolicySemantics` and SHA-256 over its JSON representation. The worker pins the exact policy, wallet address, owner, signer and policy IDs.

Set worker-only `REWARDS_PRIVY_APP_ID`, `REWARDS_PRIVY_APP_SECRET`, `REWARDS_WALLET_ID`, `REWARDS_WALLET_ADDRESS`, `REWARDS_OWNER_ID`, `REWARDS_SIGNER_ID`, `REWARDS_POLICY_ID`, `REWARDS_POLICY_SHA256`, and `REWARDS_AUTHORIZATION_KEY`. The ordinary Oren `PRIVY_APP_ID` and `PRIVY_APP_SECRET` are used to recheck the user's wallet. Configure `ALCHEMY_API_KEY` (mainnet) for the shared Solana connection, the Jupiter API key for valuation, and `SENVIOK_API_KEY`, `SENVIOK_FROM`, `REWARDS_ALERT_EMAIL` for funding alerts.

Prefund the approved stock token accounts and SOL for fees and account rent. Rehearse with the actual configured Privy policy and mint transfer requirements before enabling `REWARDS_PAYOUTS_ENABLED=true` on the isolated worker. Restart the worker to change that switch. Each payment uses the exact token output of a fresh $5 USDC purchase quote at preparation. A sanity cap refuses any quote that pays more than $5 at the median Oren fill price of that stock over the last 30 days, plus `REWARDS_MAX_QUOTE_PREMIUM_BPS` (default 2500, 25%). With no recent fill, the payout is held and the operator is alerted. Each failure has its own error class, recorded on the award as its issue and alerted once per cause. Unsupported or fee-bearing transfers stay pending. The worker persists signed bytes before broadcast and reconciles finalized token balances before issuing a receipt. Postgres tracks entitlements and attempts. Solana records payments.

`GET /rewards/weekly/me` returns current progress and prior awards for the authenticated account. `POST /rewards/weekly/:id/claim` consumes an existing award. Both use the normal API prefix and Privy session.
