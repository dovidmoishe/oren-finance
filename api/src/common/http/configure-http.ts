import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { AppEnv } from '../../config/env.schema';
import { MCP_ROOT_ROUTES, mcpOwnsCors } from '../../mcp/mcp-routes';
import { HttpExceptionFilter } from '../filters/http-exception.filter';
import { registerBodyParsers } from './body-parsers';
import { apiCors } from './cors';

/**
 * The HTTP pipeline shared by bootstrap() and the controller tests. Call it
 * before init()/listen(): the body parsers must precede Nest's middleware.
 * The app must be created with `bodyParser: false`.
 */
export function configureHttp(
  app: NestExpressApplication,
  env: Pick<AppEnv, 'CORS_ORIGIN' | 'MCP_OAUTH_ENABLED'>,
): void {
  // MCP and OAuth keep their root URLs; see McpModule.
  app.setGlobalPrefix('api', { exclude: MCP_ROOT_ROUTES });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  const mcpEnabled = env.MCP_OAUTH_ENABLED === 'true';
  app.enableCors(
    apiCors(env.CORS_ORIGIN, (req) => mcpEnabled && mcpOwnsCors(req)),
  );
  registerBodyParsers(app.getHttpAdapter().getInstance(), mcpEnabled);
}
