# Reviewed trade platform fees

OFF by default. Fees help cover Oren-paid gas sponsorship and associated token
account rent. They are independent of PRIVY_REVIEWED_GAS_SPONSORSHIP; a platform fee does not
promise sponsored execution. Native Privy sponsorship covers eligible ATA rent.

## Enable

1. Create or confirm an existing, initialized classic SPL Token USDC account for
   Dave's own receive-only wallet. Its mint must be
   EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v and its program must be the classic
   Token program, not Token-2022. Oren never creates or funds this account.
2. Apply migration 0024_platform_fees.sql through the existing migration runner.
   Like 0023, it adds SQL and a journal entry; no incremental snapshot is added.
3. Set PLATFORM_FEE_BPS=50 and PLATFORM_FEE_USDC_ACCOUNT to that token account.
   Alternatively set PLATFORM_FEE_OWNER to derive the owner's classic USDC ATA.
   If both are set they must agree. No destination is built into the code.
4. Recreate the API service to load the configuration. Set PLATFORM_FEE_BPS=0
   and recreate the API to disable fees everywhere.

PLATFORM_FEE_BPS accepts integers 0..255 and defaults to 0. Invalid settings,
missing destinations and mismatched account/owner settings disable the fee with
one sanitized startup warning. Configuration validates addresses and ATA derivation
locally; operators must confirm account initialization, Token program ownership
and the USDC mint before enabling. There is no background RPC validation.

## Coverage and routing

Reviewed in-app and MCP browser-review market swaps pay the same bps, including
each basket leg. Only pairs with exactly one classic USDC side qualify. Buys
take the fee from the input budget; sells take it from output. Output amounts,
reviewed floors, route comparisons and balance simulations use net amounts.
Provider amounts are retained without subtracting fees a second time.

Jupiter Swap API v1 receives platformFeeBps and instructionVersion=V2 on every
fee-bearing quote, and feeAccount on every swap attempt, including both retries.
V2 is required when a swap pair includes Token-2022 (including xStocks), even
when the fee account is classic SPL USDC; V1 can fail with error 6014. Fee-free
quotes keep their existing parameters. V2 routePlan uses bps; percent may be null.
Reviewed transactions validate V1 ExactIn and all four V2 route variants against
the pinned fee bps and destination, resolving lookup tables independently. V2
fees are u16 and the recipient is the first remaining account: index 10 for
route_v2/exact_out_route_v2, index 12 for their shared-accounts variants. V2 emits
no fee events; simulation checks recipient balance changes. A V2 route step
through an exchange newer than the pinned IDL is accepted, because V2's fee
precedes the route plan; the fee and recipient checks still apply. Other
unsupported formats require a fresh compatible quote. Simulation checks input/output balances and
receipt of the fee at the configured destination. Cached quotes cannot adopt
a new rate or destination when configuration changes. Approval JSON stores the
public fee details; executions store nullable bps, raw USDC amount and mint.
Jupiter ExactIn quotes express platformFee.amount in the output mint. On USDC
buys, Oren instead uses floor(inAmount * bps / 10000) for the displayed/stored
USDC fee (5,000,000 input at 50 bps = 25,000). The fee fits inside inAmount;
only inAmount minus the fee routes, and the quoted stock output stays net.
Sells retain the quoted USDC fee, scaling its simulation minimum to the minimum
net output so permitted slippage does not reject a valid trade.

ATA rent is paid only after the gas-payer health check, swap simulation, balance
guards and expiry checks succeed. For a missing output ATA, the unsigned sponsored
preview uses Jupiter's idempotent ATA setup with the simulation payer covering
that setup only; original swap/signing bytes stay unchanged. Oren then confirms
rent coverage before returning the approval. If coverage is skipped, simulation
rechecks the original rent obligations. Existing reservation idempotency, caps,
budgets, minimum trade, balance floor and confirmation handling still apply.

TITAN_PLATFORM_FEE_ENABLED defaults to false. When a reviewed trade owes a fee
and Titan fee support is off, the router uses Jupiter only, including shadow
mode, so a fee-free Titan route is never compared with a fee-bearing Jupiter
route. With it on, both venues receive identical fees: Titan buys send
feeFromInputMint=true (fee from the USDC input) and sells send false (fee from
the USDC output), both to the classic USDC fee account.

Titan enables integrator fees for every Developers Portal key and rejects a
request outright when fees are not enabled, so a returned quote means the
feeAccount/feeBps were accepted. Titan does not echo integrator fees: its
`platformFee` field is the routing platform's own fee (Titan charges none) and
is normally empty. Oren therefore derives the fee from its own configuration:
buys use floor(amount * bps / 10000) of the USDC input; sells use
floor(outAmount * bps / (10000 - bps)), because Titan's outAmount is already
net of the output fee. A route whose instructions never reference the fee
account as writable and non-signer is rejected, and any non-zero routing fee
other than an echo of ours is rejected. Titan's swap instructions are passed
through unchanged; the fee recipient and net balances are still checked in
simulation before browser signing.

Verified read-only on mainnet (Nov 24, 2026, unsigned simulation): a 5 USDC
TSLAx buy paid 25000 raw USDC to the fee account and a 0.02 TSLAx sell paid
38330 raw USDC; quoted outAmounts were 0.48% and 0.51% below fee-free quotes.

## Exclusions

Agent/delegated/automatic signing stays exactly fee-free. The existing
delegated-jupiter-guard, signer gate and enrolled Privy policy remain unchanged.
Charging delegated trades requires a new signer policy with platform_fee_bps
eq N and platform_fee_account pinned, plus explicit user re-consent. Browser
review of an agent's proposal is a separate user-reviewed flow.

Jupiter Trigger limit orders and withdrawals are unchanged and are not covered.

## Provider references

- [Jupiter Swap v1 fee parameters](https://github.com/jup-ag/docs/blob/main/swap/v1/add-fees-to-swap.mdx)
- [Titan fee request and response types](https://github.com/Titan-Pathfinder/titan-sdk-ts/blob/main/src/types/v1.ts)

The offline suites validate request serialization, unsigned transactions,
simulation results and stored records. No funded trade or live provider fee
collection is part of this rollout.
