import { Global, Module } from '@nestjs/common';
import { APP_ENV } from './constants';
import { loadAppEnv } from './env.schema';

/** Provides the environment, parsed once per process. */
@Global()
@Module({
  providers: [{ provide: APP_ENV, useFactory: loadAppEnv }],
  exports: [APP_ENV],
})
export class ConfigModule {}
