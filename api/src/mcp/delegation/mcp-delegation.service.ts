import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrivyWalletAuth } from '../../auth/privy-wallet-auth';
import { ApiTradeAuthorization } from '../../mcp-auth/api-trade-authorization';
import { DAY_MS, grantExpired } from '../../mcp-auth/grant-duration';
import { SignerGateRejection } from '../../mcp-auth/signer-gate.errors';
import { usdMicros } from '../../mcp-auth/trade-budget';
import type { Parsed } from '../http/parsed-body.decorator';
import {
  errorName,
  json,
  NO_STORE,
  status,
  type RouteReply,
} from '../http/reply';
import {
  DELEGATED_TRADE_GATE,
  GRANT_GATE,
  type GrantGate,
} from '../mcp-trading.providers';
import { McpSettings } from '../mcp-settings';
import type { McpOwner } from '../repositories/mcp-connection.repository';
import { McpGrantRepository } from '../repositories/mcp-grant.repository';
import type {
  grantActionBody,
  ownerChallengeBody,
  prepareGrantBody,
} from './delegation.schemas';

/**
 * The browser side of in-chat signing grants: read the wallet's grant, and
 * enroll, activate or revoke one with an owner-signed proof. Every route here
 * authenticates with the user's Privy token, never an MCP token.
 */
@Injectable()
export class McpDelegationService {
  private readonly logger = new Logger(McpDelegationService.name);

  constructor(
    private readonly identity: PrivyWalletAuth,
    private readonly grants: McpGrantRepository,
    private readonly authorization: ApiTradeAuthorization,
    private readonly settings: McpSettings,
    @Inject(DELEGATED_TRADE_GATE) private readonly tradeGate: GrantGate,
    @Inject(GRANT_GATE) private readonly grantGate: GrantGate,
  ) {}

  async status(authorization: string | undefined): Promise<RouteReply> {
    let owner: McpOwner;
    try {
      owner = await this.identity.requireMcpIdentity(authorization);
    } catch (error) {
      this.logger.debug({
        msg: 'Grant status unauthenticated',
        error: errorName(error),
      });
      return status(401);
    }
    try {
      return json(await this.describe(owner), { headers: NO_STORE });
    } catch (error) {
      // Documented fallback, unchanged from before the move: any failure after
      // sign-in answers 401 so the page asks the user to sign in again.
      this.logger.warn({
        msg: 'Grant status unavailable',
        userId: owner.userId,
        error: errorName(error),
      });
      return status(401, NO_STORE);
    }
  }

  private async enrollmentOffer(owner: McpOwner) {
    const gate = this.tradeGate;
    const limits =
      gate &&
      this.settings.buysEnabled &&
      this.settings.userAllowed(owner.userId)
        ? await gate.grantLimits().catch((error: unknown) => {
            // Documented fallback: without the gate's limits the page shows
            // that enrollment is unavailable.
            this.logger.warn({
              msg: 'Grant limits unavailable',
              error: errorName(error),
            });
            return undefined;
          })
        : undefined;
    const maxDurationHours = limits?.maxDurationHours ?? 0;
    return {
      enabled: false,
      canEnroll: limits?.untilRevoked === true || maxDurationHours >= 1,
      untilRevoked: limits?.untilRevoked === true,
      maxDurationHours,
      spendLimits: limits?.spendLimits,
      sellAvailable: this.settings.sellsEnabled,
    };
  }

  private async describe(owner: McpOwner) {
    const delegation = await this.grants.findLiveDelegation(owner);
    if (!delegation) return this.enrollmentOffer(owner);
    const grant = await this.grants.findApiGrant(delegation.id, owner);
    if (
      !grant ||
      grant.policyId !== delegation.policyId ||
      !this.settings.policyCurrent(delegation.policyId) ||
      grantExpired(grant.expiresAt) ||
      grant.status === 'revoked' ||
      (delegation.status === 'active' && grant.status !== 'active')
    )
      return {
        enabled: false,
        reenrollmentRequired: true,
        delegationId: delegation.id,
        wallet: owner.wallet,
      };
    if (delegation.status === 'pending_signer')
      return {
        enabled: false,
        canEnroll: this.settings.tradesEnabled && this.settings.buysEnabled,
        sellAvailable: this.settings.sellsEnabled,
        pendingGrant: {
          delegationId: delegation.id,
          wallet: delegation.wallet,
          signerId: grant.signerId,
          policyId: grant.policyId,
          perTradeUsd: grant.perTradeLimitUsd,
          dailyUsd: grant.dailyLimitUsd,
          maxSlippageBps: grant.maxSlippageBps,
          allowSell: grant.allowSell,
          expiresAt: grant.expiresAt?.toISOString() ?? null,
        },
      };
    const used = await this.grants.usedSince(
      delegation.id,
      grant.id,
      new Date(Date.now() - DAY_MS),
    );
    return {
      enabled: true,
      sellAvailable: this.settings.sellsEnabled,
      delegationId: delegation.id,
      wallet: delegation.wallet,
      activatedAt: delegation.activatedAt?.toISOString() ?? null,
      executionAvailable: Boolean(
        this.tradeGate &&
        (this.settings.buysEnabled || this.settings.sellsEnabled) &&
        delegation.activatedAt &&
        this.settings.userAllowed(owner.userId) &&
        !grantExpired(delegation.expiresAt),
      ),
      perTradeUsd: grant.perTradeLimitUsd,
      dailyUsd: grant.dailyLimitUsd,
      // The larger of the gate's and the API's ledgers, compared exactly.
      usedTodayUsd:
        usdMicros(used.authorized) > usdMicros(used.reserved)
          ? used.authorized
          : used.reserved,
      maxSlippageBps: grant.maxSlippageBps,
      sides: grant.allowSell ? ['buy', 'sell'] : ['buy'],
      expiresAt: grant.expiresAt?.toISOString() ?? null,
    };
  }

  async ownerChallenge(
    token: string | undefined,
    body: Parsed<typeof ownerChallengeBody>,
  ): Promise<RouteReply> {
    if (!token) return status(401);
    if (!body.success) return status(400);
    try {
      return json(
        await this.authorization.ownerChallenge(
          token,
          body.data.action,
          body.data,
        ),
      );
    } catch (error) {
      this.logger.warn({
        msg: 'Owner challenge refused',
        action: body.data.action,
        error: errorName(error),
      });
      return json({ error: 'permission_unavailable' }, { status: 409 });
    }
  }

  async prepare(
    token: string | undefined,
    body: Parsed<typeof prepareGrantBody>,
  ): Promise<RouteReply> {
    const gate = this.tradeGate;
    if (!gate) return status(503);
    if (!token) return status(401);
    if (!body.success) return status(400);
    const { settings, authorization } = body.data;
    try {
      await this.authorization.verifyPreparation(
        token,
        authorization,
        settings,
      );
      const prepared = await gate.prepareGrant(authorization, settings);
      await this.authorization.recordPending(
        token,
        authorization,
        settings,
        prepared,
      );
      return json(prepared);
    } catch (error) {
      const code =
        error instanceof SignerGateRejection &&
        /^[a-z_]{1,40}$/.test(error.code)
          ? error.code
          : 'gate_unreachable';
      this.logger.error({
        msg: 'MCP grant preparation rejected',
        code,
        error: errorName(error),
      });
      return json({ error: code }, { status: 409 });
    }
  }

  async activate(
    token: string | undefined,
    body: Parsed<typeof grantActionBody>,
  ): Promise<RouteReply> {
    const gate = this.tradeGate;
    if (!gate) return status(503);
    if (!token) return status(401);
    if (!body.success) return status(400);
    const { authorization, delegationId } = body.data;
    try {
      return json(
        await this.authorization.activate(
          token,
          authorization,
          delegationId,
          () => gate.activateGrant(authorization, delegationId),
        ),
      );
    } catch (error) {
      this.logger.warn({
        msg: 'MCP grant activation refused',
        delegationId,
        error: errorName(error),
      });
      return status(409);
    }
  }

  async revoke(
    token: string | undefined,
    body: Parsed<typeof grantActionBody>,
  ): Promise<RouteReply> {
    const gate = this.grantGate;
    if (!gate) return status(503);
    if (!token) return status(401);
    if (!body.success) return status(400);
    const { authorization, delegationId } = body.data;
    try {
      await this.authorization.revoke(token, authorization, delegationId);
      return json(await gate.revokeGrant(authorization, delegationId));
    } catch (error) {
      this.logger.warn({
        msg: 'MCP grant revocation refused',
        delegationId,
        error: errorName(error),
      });
      return status(409);
    }
  }
}
