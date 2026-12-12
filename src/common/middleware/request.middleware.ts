import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const VALID_REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,100}$/;
const requestTraceLogger = new Logger('RequestTraceMiddleware');

function isValidCorrelationId(value: unknown): value is string {
  return typeof value === 'string' && VALID_REQUEST_ID_PATTERN.test(value);
}

function buildInvalidHeaderPayload(req: Request, message: string) {
  return {
    success: false,
    statusCode: 400,
    errorCode: 'INVALID_REQUEST_ID',
    timestamp: new Date().toISOString(),
    path: req.path,
    message,
  };
}

export function requestMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const incomingId = req.headers['x-request-id'];
  const headerIsValid = isValidCorrelationId(incomingId);
  const resolvedRequestId = headerIsValid ? incomingId : randomUUID();

  res.setHeader('X-Request-ID', resolvedRequestId);

  if (incomingId !== undefined && !headerIsValid) {
    const errorMessage = 'Invalid x-request-id header';
    requestTraceLogger.warn(`${req.method} ${req.path} -> 400: ${errorMessage}`);
    res.status(400).json(buildInvalidHeaderPayload(req, errorMessage));
    return;
  }

  next();
}