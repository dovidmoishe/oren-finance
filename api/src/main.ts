import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger as PinoNestLogger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureHttp } from './common/http/configure-http';
import { APP_ENV } from './config/constants';
import type { AppEnv } from './config/env.schema';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    // configureHttp registers the parsers so MCP and OAuth can opt out.
    bodyParser: false,
  });
  app.useLogger(app.get(PinoNestLogger));
  const env = app.get<AppEnv>(APP_ENV);
  if (env.DEPLOYMENT_ENV === 'production' || env.DEPLOYMENT_ENV === 'preview')
    app.set('trust proxy', env.TRUST_PROXY_HOPS);
  configureHttp(app, env);

  await app.listen(env.PORT);
  new Logger('Bootstrap').log({ msg: 'Oren API listening', port: env.PORT });
}

void bootstrap();
