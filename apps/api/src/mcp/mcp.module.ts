import {
  type MiddlewareConsumer,
  Module,
  type NestModule,
  RequestMethod,
} from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AgentModule } from '../agent/agent.module';
import { AlchemyModule } from '../alchemy/alchemy.module';
import { AuthModule } from '../auth/auth.module';
import { ExecutionModule } from '../execution/execution.module';
import { MarketModule } from '../market/market.module';
import { PaperModule } from '../paper/paper.module';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { ResearchModule } from '../research/research.module';
import { StrategiesModule } from '../strategies/strategies.module';
import { TokensModule } from '../tokens/tokens.module';
import { McpDelegationController } from './delegation/mcp-delegation.controller';
import { McpDelegationService } from './delegation/mcp-delegation.service';
import {
  ConsentCorsMiddleware,
  GrantSettingsCorsMiddleware,
  IntentReviewCorsMiddleware,
} from './http/browser-cors.middleware';
import { McpIntentController } from './intents/mcp-intent.controller';
import { McpIntentService } from './intents/mcp-intent.service';
import { McpOAuthEnabledGuard } from './mcp-oauth-enabled.guard';
import { mcpOAuthRuntimeProvider } from './mcp-oauth.provider';
import { McpSettings } from './mcp-settings';
import {
  apiTradeAuthorizationProvider,
  delegatedTradeGateProvider,
  grantGateProvider,
} from './mcp-trading.providers';
import { OAuthConnectionsController } from './oauth/oauth-connections.controller';
import { OAuthConnectionsService } from './oauth/oauth-connections.service';
import { OAuthInteractionController } from './oauth/oauth-interaction.controller';
import { OAuthInteractionService } from './oauth/oauth-interaction.service';
import {
  OAuthDiscoveryMiddleware,
  OAuthProviderMiddleware,
} from './oauth/oauth-provider.middleware';
import { McpConnectionRepository } from './repositories/mcp-connection.repository';
import { McpGrantRepository } from './repositories/mcp-grant.repository';
import { McpIntentRepository } from './repositories/mcp-intent.repository';
import { mcpPaperOrdersProvider } from './resource/mcp-paper-orders.provider';
import { mcpPlaybooksProvider } from './resource/mcp-playbooks.provider';
import { mcpResourceDepsProvider } from './resource/mcp-resource-deps.provider';
import { McpResourceController } from './resource/mcp-resource.controller';
import { McpResourceService } from './resource/mcp-resource.service';

function withSubpaths(path: string) {
  return [
    { path, method: RequestMethod.ALL },
    { path: `${path}/{*path}`, method: RequestMethod.ALL },
  ];
}

/**
 * The MCP resource server, Oren's MCP OAuth server (oidc-provider) and the
 * browser routes the Oren app uses to consent, manage grants and review
 * MCP trades. With MCP_OAUTH_ENABLED off, every route here answers 404.
 */
@Module({
  imports: [
    AuthModule,
    AdminModule,
    AgentModule,
    AlchemyModule,
    ExecutionModule,
    MarketModule,
    PaperModule,
    PortfolioModule,
    ResearchModule,
    StrategiesModule,
    TokensModule,
  ],
  controllers: [
    McpResourceController,
    McpDelegationController,
    McpIntentController,
    OAuthInteractionController,
    OAuthConnectionsController,
  ],
  providers: [
    mcpOAuthRuntimeProvider,
    mcpPlaybooksProvider,
    mcpPaperOrdersProvider,
    McpSettings,
    McpOAuthEnabledGuard,
    McpConnectionRepository,
    McpGrantRepository,
    McpIntentRepository,
    apiTradeAuthorizationProvider,
    grantGateProvider,
    delegatedTradeGateProvider,
    mcpResourceDepsProvider,
    McpResourceService,
    McpDelegationService,
    McpIntentService,
    OAuthInteractionService,
    OAuthConnectionsService,
  ],
})
export class McpModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    // Nest mounts middleware per route pattern, so each prefix lists its
    // subpaths too. CORS runs first so it can answer preflights.
    consumer
      .apply(GrantSettingsCorsMiddleware)
      .forRoutes(
        ...withSubpaths('mcp/delegation'),
        ...withSubpaths('oauth/connections'),
      );
    consumer
      .apply(IntentReviewCorsMiddleware)
      .forRoutes(...withSubpaths('mcp/intents'));
    consumer
      .apply(ConsentCorsMiddleware)
      .forRoutes(...withSubpaths('oauth/interaction'));
    consumer
      .apply(OAuthDiscoveryMiddleware)
      .forRoutes(
        ...withSubpaths('.well-known/oauth-authorization-server/oauth'),
      );
    // oidc-provider owns /oauth except the routes our controllers serve.
    consumer
      .apply(OAuthProviderMiddleware)
      .exclude(
        { path: 'oauth/interaction/:uid', method: RequestMethod.GET },
        { path: 'oauth/interaction/:uid', method: RequestMethod.POST },
        { path: 'oauth/connections', method: RequestMethod.GET },
        {
          path: 'oauth/connections/:grantId/revoke',
          method: RequestMethod.POST,
        },
      )
      .forRoutes(...withSubpaths('oauth'));
  }
}
