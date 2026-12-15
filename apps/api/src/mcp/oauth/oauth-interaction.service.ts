import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { decodeAttribution } from '../../admin/reporting/growth-attribution';
import { GrowthRecorder } from '../../admin/reporting/growth-recorder.service';
import { PrivyWalletAuth } from '../../auth/privy-wallet-auth';
import {
  describeMcpConsentClient,
  nativeMcpConsentGranted,
} from '../../mcp-auth/client-consent';
import { mcpConsentScopes } from '../../mcp-auth/consent-scopes';
import {
  clientMayExecuteTrades,
  clientMayPrepareTrades,
  clientMayUseAgent,
  type McpOAuthRuntime,
} from '../../mcp-auth/oauth-runtime';
import {
  errorName,
  headerValue,
  json,
  NO_STORE,
  status,
  type RouteReply,
} from '../http/reply';
import { requireOAuth } from '../mcp-oauth-enabled.guard';
import { MCP_OAUTH_RUNTIME, type McpOAuth } from '../mcp-oauth.provider';
import { McpSettings } from '../mcp-settings';
import {
  McpConnectionRepository,
  type McpOwner,
} from '../repositories/mcp-connection.repository';
import { McpGrantRepository } from '../repositories/mcp-grant.repository';

/** What a successful consent check grants, and what it declines. */
interface ConsentGrant {
  owner: McpOwner;
  clientId: string;
  resourceScopes: string[];
  oidcScopes: string[];
  declinedScopes: string[];
}

type Interaction = Awaited<
  ReturnType<McpOAuthRuntime['provider']['interactionDetails']>
>;

/** The consent page's view of a pending OAuth interaction, and its decision. */
@Injectable()
export class OAuthInteractionService {
  private readonly logger = new Logger(OAuthInteractionService.name);

  constructor(
    @Inject(MCP_OAUTH_RUNTIME) private readonly oauthRuntime: McpOAuth,
    private readonly identity: PrivyWalletAuth,
    private readonly connections: McpConnectionRepository,
    private readonly grants: McpGrantRepository,
    private readonly settings: McpSettings,
    private readonly growth: GrowthRecorder,
  ) {}

  private get oauth() {
    return requireOAuth(this.oauthRuntime);
  }

  async describe(
    req: Request,
    res: Response,
    uid: string,
  ): Promise<RouteReply> {
    try {
      const details = await this.oauth.provider.interactionDetails(req, res);
      if (details.uid !== uid) return status(403);
      if (req.query.launch === '1')
        return {
          status: 303,
          redirect: `${this.oauth.appOrigin}/connect/mcp?uid=${encodeURIComponent(details.uid)}`,
          headers: NO_STORE,
        };
      const client = await this.oauth.provider.Client.find(
        String(details.params.client_id),
      );
      const consentClient =
        client && describeMcpConsentClient(client, details.params.redirect_uri);
      if (!consentClient) return status(403, NO_STORE);
      return json(
        {
          clientId: details.params.client_id,
          scope: details.params.scope,
          resource: this.oauth.resource,
          ...consentClient,
        },
        { headers: NO_STORE },
      );
    } catch (error) {
      // Documented fallback: an unknown or expired interaction is a bad request.
      this.logger.debug({
        msg: 'OAuth interaction unavailable',
        error: errorName(error),
      });
      return status(400);
    }
  }

  async decide(req: Request, res: Response, uid: string): Promise<RouteReply> {
    const attribution = decodeAttribution(
      headerValue(req.headers['x-oren-attribution']),
    );
    if (req.headers['x-oren-consent-decision'] === 'deny')
      return this.deny(req, res, uid, attribution);
    return this.consent(req, res, uid, attribution);
  }

  private async deny(
    req: Request,
    res: Response,
    uid: string,
    attribution: ReturnType<typeof decodeAttribution>,
  ): Promise<RouteReply> {
    try {
      const details = await this.oauth.provider.interactionDetails(req, res);
      if (details.uid !== uid) return status(403);
      const redirect = await this.oauth.provider.interactionResult(
        req,
        res,
        { error: 'access_denied', error_description: 'Connection declined' },
        { mergeWithLastSubmission: false },
      );
      void this.growth.recordOauth({
        eventType: 'oauth_refused',
        sourceId: `deny:${details.uid}`,
        attribution,
      });
      return json({ redirect }, { headers: NO_STORE });
    } catch (error) {
      // Documented fallback: an unknown or expired interaction is a bad request.
      this.logger.debug({
        msg: 'OAuth denial failed',
        error: errorName(error),
      });
      return status(400);
    }
  }

  private async consent(
    req: Request,
    res: Response,
    uid: string,
    attribution: ReturnType<typeof decodeAttribution>,
  ): Promise<RouteReply> {
    let stage: 'details' | 'save' = 'details';
    try {
      const details = await this.oauth.provider.interactionDetails(req, res);
      if (details.uid !== uid) return status(403);
      const checked = await this.checkConsent(req, details);
      if ('status' in checked) return checked;
      stage = 'save';
      const redirect = await this.saveGrant(req, res, checked);
      void this.growth.recordOauth({
        eventType: 'oauth_completed',
        accountId: checked.owner.userId,
        sourceId: redirect.grantId,
        attribution,
      });
      return json({ redirect: redirect.url }, { headers: NO_STORE });
    } catch (error) {
      this.recordConsentFailure(stage, uid, error, attribution);
      return status(400);
    }
  }

  /** Records why consent failed; the reply is always 400, as before. */
  private recordConsentFailure(
    stage: 'details' | 'save',
    uid: string,
    error: unknown,
    attribution: ReturnType<typeof decodeAttribution>,
  ) {
    this.logger.warn({
      msg: 'OAuth consent failed',
      stage,
      error: errorName(error),
    });
    if (stage === 'save') {
      void this.growth.recordOauth({
        eventType: 'oauth_failed',
        sourceId: `fail:${uid}`,
        attribution,
      });
    } else if (
      error instanceof Error &&
      /expir|session not found/i.test(`${error.name} ${error.message}`)
    ) {
      void this.growth.recordOauth({
        eventType: 'oauth_expired',
        sourceId: `expired-prompt:${uid}`,
      });
    }
  }

  /**
   * Every check before a grant is saved: requested scopes, the client family,
   * native-callback acknowledgment, the signed-in owner and, for execution,
   * the owner's active signing grant. Returns a 403 reply on refusal.
   */
  private async checkConsent(
    req: Request,
    details: Interaction,
  ): Promise<RouteReply | ConsentGrant> {
    if (typeof details.params.scope !== 'string') return status(403);
    const clientId = String(details.params.client_id);
    const client = await this.oauth.provider.Client.find(clientId);
    if (!client) return status(403);
    const scopes = mcpConsentScopes(details.params.scope, {
      executeEnabled: this.settings.tradesEnabled,
      agentAllowed: clientMayUseAgent(client.redirectUris),
    });
    if (!scopes) return status(403);
    const { requested, resourceScopes, oidcScopes, declinedScopes } = scopes;
    if (
      (requested.includes('oren.trade.prepare') &&
        !clientMayPrepareTrades(client.redirectUris)) ||
      (requested.includes('oren.trade.execute') &&
        !clientMayExecuteTrades(client.redirectUris))
    )
      return status(403);
    const consentClient = describeMcpConsentClient(
      client,
      details.params.redirect_uri,
    );
    if (
      !consentClient ||
      !nativeMcpConsentGranted(
        consentClient,
        req.headers['x-oren-native-client-consent'],
      )
    )
      return status(403);
    const owner = await this.identity.requireMcpIdentity(
      req.headers.authorization,
    );
    if (
      requested.includes('oren.trade.execute') &&
      !(await this.executeConsentAllowed(req, owner))
    )
      return status(403);
    return { owner, clientId, resourceScopes, oidcScopes, declinedScopes };
  }

  /** Execution needs explicit consent and the owner's active signing grant. */
  private async executeConsentAllowed(
    req: Request,
    owner: McpOwner,
  ): Promise<boolean> {
    if (req.headers['x-oren-trade-execute-consent'] !== 'true') return false;
    if (
      !this.settings.tradesEnabled ||
      !this.settings.userAllowed(owner.userId)
    )
      return false;
    const delegation = await this.grants.findActiveDelegation(owner);
    if (
      !delegation ||
      !this.settings.policyCurrent(delegation.policyId) ||
      req.headers['x-oren-delegation-id'] !== delegation.id
    )
      return false;
    return this.grants.hasActiveApiGrant(delegation, owner);
  }

  private async saveGrant(
    req: Request,
    res: Response,
    consent: ConsentGrant,
  ): Promise<{ url: string; grantId: string }> {
    const { owner, clientId, resourceScopes, oidcScopes, declinedScopes } =
      consent;
    const grant = new this.oauth.provider.Grant({
      accountId: owner.userId,
      clientId,
    });
    grant.addResourceScope(this.oauth.resource, resourceScopes);
    // oidc-provider also checks configured scopes against the OP grant.
    // Keep that check satisfied while the resource grant remains required.
    grant.addOIDCScope(oidcScopes);
    // Declined scopes count as answered, so oidc-provider finishes the
    // authorization instead of asking for consent again.
    if (declinedScopes.length) {
      grant.rejectResourceScope(this.oauth.resource, declinedScopes);
      grant.rejectOIDCScope(declinedScopes);
    }
    const grantId = await grant.save();
    await this.connections.create({
      grantId,
      clientId,
      userId: owner.userId,
      walletId: owner.walletId,
      wallet: owner.wallet,
      scopes: resourceScopes.join(' '),
    });
    const url = await this.oauth.provider.interactionResult(
      req,
      res,
      {
        login: { accountId: owner.userId, amr: ['email_otp'], remember: false },
        consent: { grantId },
      },
      { mergeWithLastSubmission: false },
    );
    return { url, grantId };
  }
}
