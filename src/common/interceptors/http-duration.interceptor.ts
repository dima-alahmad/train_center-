import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

@Injectable()
export class HttpDurationInterceptor implements NestInterceptor {
  private readonly logger = new Logger(HttpDurationInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const requestStartedAt = Date.now();
    const httpBinding = context.switchToHttp();
    const incomingRequest = httpBinding.getRequest<Request>();
    const outgoingResponse = httpBinding.getResponse<Response>();

    const httpMethod = incomingRequest.method;
    const requestTarget = incomingRequest.originalUrl ?? incomingRequest.url;

    return next.handle().pipe(
      tap({
        next: () => {
          this.recordCompletedRequest(
            outgoingResponse,
            httpMethod,
            requestTarget,
            Date.now() - requestStartedAt,
          );
        },
        error: (thrown: unknown) => {
          this.recordFailedRequest(
            httpMethod,
            requestTarget,
            Date.now() - requestStartedAt,
            thrown,
          );
        },
      }),
    );
  }

  private recordCompletedRequest(
    response: Response,
    method: string,
    target: string,
    elapsedMs: number,
  ): void {
    if (!response.headersSent) {
      response.setHeader('X-Response-Time', `${elapsedMs}ms`);
    }
    this.logger.log(`${method} ${target} -> ${response.statusCode} (${elapsedMs}ms)`);
  }

  private recordFailedRequest(
    method: string,
    target: string,
    elapsedMs: number,
    error: unknown,
  ): void {
    const reason = describeError(error);
    this.logger.warn(`${method} ${target} failed in ${elapsedMs}ms: ${reason}`);
  }
}