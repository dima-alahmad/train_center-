import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { map, Observable } from 'rxjs';

export interface EnvelopedResponse<T> {
  success: true;
  data: T;
}

function shouldSkipEnvelope<T>(
  response: Response,
  payload: T | undefined,
): payload is undefined {
  return (
    response.headersSent || response.statusCode === 204 || payload === undefined
  );
}

@Injectable()
export class ResponseEnvelopeInterceptor<T>
  implements NestInterceptor<T, EnvelopedResponse<T> | T>
{
  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<EnvelopedResponse<T> | T> {
    const httpResponse = context.switchToHttp().getResponse<Response>();

    return next
      .handle()
      .pipe(map((body) => this.wrapPayload(httpResponse, body)));
  }

  private wrapPayload(
    response: Response,
    payload: T,
  ): EnvelopedResponse<T> | T {
    if (shouldSkipEnvelope(response, payload)) {
      return payload;
    }

    return {
      success: true,
      data: payload,
    };
  }
}