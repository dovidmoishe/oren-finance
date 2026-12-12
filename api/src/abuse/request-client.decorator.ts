import {
  createParamDecorator,
  ExecutionContext,
  Injectable,
  PipeTransform,
} from '@nestjs/common';
import type { ClientIdentity, ClientRequest } from './client-identity';
import { ClientLimiter } from './client-limiter';

/** Turns the request into its hashed identity; resolved with DI by Nest. */
@Injectable()
export class ClientIdentityPipe implements PipeTransform<
  ClientRequest,
  ClientIdentity
> {
  constructor(private readonly limiter: ClientLimiter) {}

  transform(request: ClientRequest): ClientIdentity {
    return this.limiter.identify(request);
  }
}

const CurrentRequest = createParamDecorator(
  (_: unknown, context: ExecutionContext): ClientRequest =>
    context.switchToHttp().getRequest<ClientRequest>(),
);

/**
 * The hashed `ClientIdentity` of the current request, for handlers that call
 * `ClientLimiter.take` themselves. The module must import `ClientLimitModule`.
 */
export const RequestClient = (): ParameterDecorator =>
  CurrentRequest(undefined, ClientIdentityPipe);
