import { NestFactory } from '@nestjs/core';
import { loadAppEnv } from '../config/env.schema';
import { NotificationWorkerModule } from './worker.module';

async function main() {
  // Loads .env and fails fast on invalid config before any provider starts.
  loadAppEnv();
  const app = await NestFactory.createApplicationContext(
    NotificationWorkerModule,
    { abortOnError: false, logger: ['log', 'warn'] },
  );
  app.enableShutdownHooks();
}

void main().catch((error: unknown) => {
  // Provider errors may embed credentials. Print only the class name.
  process.stderr.write(
    `Notification worker failed to initialize: error=${error instanceof Error ? error.name : 'Error'}\n`,
  );
  process.exitCode = 1;
});
