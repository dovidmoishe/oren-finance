import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  PriceMovedError,
  type PriceMovedDetails,
  ProviderError,
} from '../errors/provider.errors';
import { reportError } from '../error-reporting/error-reporting';

/** The matched route pattern, such as /api/portfolio/:wallet; never the raw URL. */
function routePattern(request: Request): string {
  const route: unknown = request.route;
  return typeof route === 'object' &&
    route !== null &&
    'path' in route &&
    typeof route.path === 'string'
    ? route.path
    : 'unmatched';
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let error = 'InternalServerError';
    let approvalFailure: { code: string; submissionState: string } | undefined;
    let priceMoved: PriceMovedDetails | undefined;
    let previewExecutionDisabled = false;

    if (exception instanceof ProviderError) {
      status = exception.statusCode;
      message = exception.message;
      error = exception.code;
      if (exception instanceof PriceMovedError) priceMoved = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (typeof body === 'object' && body !== null) {
        const record = body as Record<string, unknown>;
        previewExecutionDisabled = record.code === 'PREVIEW_EXECUTION_DISABLED';
        message = Array.isArray(record.message)
          ? record.message
              .filter((item): item is string => typeof item === 'string')
              .join(', ')
          : typeof record.message === 'string'
            ? record.message
            : exception.message;
        error =
          typeof record.error === 'string' ? record.error : exception.name;
        if (
          record.code === 'PRIVY_SIGNING_FAILED' &&
          record.submissionState === 'not_submitted'
        ) {
          approvalFailure = {
            code: 'PRIVY_SIGNING_FAILED',
            submissionState: 'not_submitted',
          };
        }
      }
    }

    const unexpected =
      !(exception instanceof HttpException) &&
      !(exception instanceof ProviderError);
    if (unexpected) {
      this.logger.error(
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    // Bugs only: client errors, deliberate 503s and provider outages are not
    // reported one by one.
    if (unexpected || status === HttpStatus.INTERNAL_SERVER_ERROR) {
      reportError(exception, {
        source: 'http',
        tags: { method: request.method, route: routePattern(request) },
      });
    }

    response.status(status).json({
      ...approvalFailure,
      ...(previewExecutionDisabled
        ? { code: 'PREVIEW_EXECUTION_DISABLED' }
        : {}),
      ...(priceMoved ? { priceMoved } : {}),
      statusCode: status,
      message,
      error,
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }
}
