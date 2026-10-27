import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { CheckInError } from '../checkins/checkin.service.js';
import { QrCodeError, QrCodeService } from './qr-code.service.js';

function sendError(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ error: { code, message, details: [], requestId: randomUUID() } });
}

export class QrCodeController {
  constructor(private readonly service = new QrCodeService()) {}

  issue = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const memberId = String(req.params.memberId ?? '').trim();
      if (!memberId) return sendError(res, 422, 'VALIDATION_ERROR', 'memberId is required');
      res.status(201).json({ data: await this.service.issue(memberId) });
    } catch (error) {
      if (error instanceof QrCodeError) return sendError(res, error.statusCode, error.code, error.message);
      next(error);
    }
  };

  redeem = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      if (!token) return sendError(res, 422, 'VALIDATION_ERROR', 'token is required');
      res.status(200).json({ data: await this.service.redeem(token) });
    } catch (error) {
      if (error instanceof QrCodeError) return sendError(res, error.statusCode, error.code, error.message);
      if (error instanceof CheckInError) return sendError(res, error.statusCode, error.code, error.message);
      next(error);
    }
  };
}
