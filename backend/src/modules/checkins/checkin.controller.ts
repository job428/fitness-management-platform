import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

import { CheckInError, CheckInService } from './checkin.service.js';
import { parseCheckInPreviewParams, parseCheckInListQuery } from './checkin.validation.js';

function sendValidationError(res: Response, errors: Array<{ field: string; reason: string }>, message: string): void {
  res.status(422).json({
    error: {
      code: 'VALIDATION_ERROR',
      message,
      details: errors,
      requestId: randomUUID(),
    },
  });
}

function sendNotFoundError(res: Response, message: string): void {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message,
      details: [],
      requestId: randomUUID(),
    },
  });
}

function sendConflictError(res: Response, code: string, message: string, details: Array<{ field: string; reason: string }> = []): void {
  res.status(409).json({
    error: {
      code,
      message,
      details,
      requestId: randomUUID(),
    },
  });
}

function sendMethodNotAllowedError(res: Response, message: string): void {
  res.status(405).json({
    error: {
      code: 'METHOD_NOT_ALLOWED',
      message,
      details: [],
      requestId: randomUUID(),
    },
  });
}

export class CheckInController {
  constructor(private readonly service = new CheckInService()) {}

  previewCheckIn = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parseCheckInPreviewParams(req.params as Record<string, unknown>);
      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid member id');
        return;
      }

      const result = await this.service.preview(parsed.value.memberId);
      res.status(200).json({ data: result });
    } catch (error) {
      if (error instanceof CheckInError) {
        if (error.statusCode === 404) {
          sendNotFoundError(res, error.message);
          return;
        }
        sendConflictError(res, error.code, error.message, error.details);
        return;
      }
      next(error);
    }
  };

  listCheckIns = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parseCheckInListQuery(req.query as Record<string, unknown>);
      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid request parameters');
        return;
      }

      const result = await this.service.list(parsed.value.memberId, parsed.value.page, parsed.value.limit);
      res.status(200).json({ data: result.data, meta: result.meta });
    } catch (error) {
      next(error);
    }
  };

  createCheckIn = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      void req;
      sendMethodNotAllowedError(res, 'Use /fingerprints/scan to create check-ins');
    } catch (error) {
      if (error instanceof CheckInError) {
        if (error.statusCode === 404) {
          sendNotFoundError(res, error.message);
          return;
        }
        sendConflictError(res, error.code, error.message, error.details);
        return;
      }
      next(error);
    }
  };
}
