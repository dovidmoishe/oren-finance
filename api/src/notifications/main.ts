import { NestFactory } from '@nestjs/core';
import {
  flushErrorReporting,
  initErrorReporting,
  reportError,
} from '../common/error-reporting/error-reporting';
import { loadAppEnv } from '../config/env.schema';
import { NotificationWorkerModule } from './worker.module';

async function main() {
  // Loads .env and fails fast on invalid config before any provider starts.
  const env = loadAppEnv();
  initErrorReporting({
    dsn: env.SENTRY_DSN,
    service: 'notification-worker',
    environment: env.DEPLOYMENT_ENV,
    release: env.COMMIT_SHA,
  });
  const app = await NestFactory.createApplicationContext(
    NotificationWorkerModule,
    { abortOnError: false, logger: ['log', 'warn'] },
  );
  app.enableShutdownHooks();
}

void main().catch(async (error: unknown) => {
  // Provider errors may embed credentials. Print only the class name; the
  // report is scrubbed before it is sent.
  process.stderr.write(
    `Notification worker failed to initialize: error=${error instanceof Error ? error.name : 'Error'}\n`,
  );
  reportError(error, { source: 'notification', tags: { phase: 'boot' } });
  await flushErrorReporting();
  process.exitCode = 1;
});
