import { createHash } from 'node:crypto';
import type { PrivyClient } from '@privy-io/node';
import { normalizePolicySemantics } from './policy-semantics.cjs';
import {
  CUSTOM_GRANT_SPEND_LIMITS,
  LEGACY_GRANT_SPEND_LIMITS,
} from '../mcp-auth/grant-spend-limits';

/** Pure checks on the owner-reviewed Privy signing policy. No I/O. */
export type PrivyPolicy = Awaited<
  ReturnType<ReturnType<PrivyClient['policies']>['get']>
>;

export function grantSpendLimits(policy: PrivyPolicy, sellsEnabled: boolean) {
  const cap = String(CUSTOM_GRANT_SPEND_LIMITS.maxPerTradeUsd * 1_000_000);
  const sides = sellsEnabled ? ['buy', 'sell'] : ['buy'];
  const supportsCustomLimits = sides.every((side) =>
    policy.rules.some(
      (rule) =>
        rule.name === `allow bounded jupiter ${side}` &&
        rule.action === 'ALLOW' &&
        rule.conditions?.some(
          (condition) =>
            condition.field_source === 'solana_instruction_data' &&
            condition.field ===
              `shared_accounts_route.args.${side === 'buy' ? 'in_amount' : 'quoted_out_amount'}` &&
            condition.operator === 'lte' &&
            condition.value === cap,
        ),
    ),
  );
  return supportsCustomLimits
    ? CUSTOM_GRANT_SPEND_LIMITS
    : LEGACY_GRANT_SPEND_LIMITS;
}

/** Exact rule contents remain pinned by gatePolicyFingerprint. */
export function gatePolicyRulesValid(
  policy: PrivyPolicy,
  sellsEnabled: boolean,
) {
  const sponsoredRules = policy.rules.filter(
    (rule) => rule.method === 'signAndSendTransaction',
  );
  const rules = policy.rules.filter(
    (rule) => rule.method !== 'signAndSendTransaction',
  );
  if (
    sponsoredRules.length &&
    gatePolicyFingerprint({
      ...policy,
      rules: sponsoredRules.map((rule) => ({
        ...rule,
        method: 'signTransaction',
      })),
    }) !== gatePolicyFingerprint({ ...policy, rules })
  )
    return false;
  if (!rules || rules.some((rule) => rule.method !== 'signTransaction'))
    return false;
  const buys = 'allow bounded jupiter buy';
  const sells = 'allow bounded jupiter sell';
  const compute = 'allow compute budget';
  const compactNames = sellsEnabled ? [compute, buys, sells] : [compute, buys];
  if (rules.length === compactNames.length)
    return (
      compactNames.every((name) => rules.some((rule) => rule.name === name)) &&
      rules.every(
        (rule) =>
          rule.action === 'ALLOW' &&
          !rule.conditions?.some(
            (condition) =>
              condition.field_source === 'system' &&
              condition.field === 'current_unix_timestamp',
          ),
      )
    );
  if (!sellsEnabled) return rules.length === 3;
  return (
    rules.length >= 4 &&
    rules.length <= 46 &&
    rules.some((rule) => rule.name === buys) &&
    rules.some((rule) => rule.name === sells)
  );
}

/** Sha256 of the reviewed policy. Rule order and Privy rule ids are not part of the pin. */
export function gatePolicyFingerprint(policy: PrivyPolicy) {
  return createHash('sha256')
    .update(JSON.stringify(normalizePolicySemantics(policy)))
    .digest('hex');
}
