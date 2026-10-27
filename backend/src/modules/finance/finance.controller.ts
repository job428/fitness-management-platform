import type { NextFunction, Request, Response } from 'express';

import { FinanceService, FinanceValidationError } from './finance.service.js';
import type { DateRange, FinanceEntryType } from './finance.types.js';

function todayIso(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isValidIsoDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export class FinanceController {
  constructor(private readonly service = new FinanceService()) {}

  private resolveRange(req: Request, res: Response): DateRange | null {
    const from = typeof req.query.from === 'string' ? req.query.from : '';
    const to = typeof req.query.to === 'string' ? req.query.to : '';

    if ((from && !isValidIsoDay(from)) || (to && !isValidIsoDay(to))) {
      res.status(422).json({
        error: { code: 'VALIDATION_ERROR', message: 'รูปแบบวันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)', details: [], requestId: 'req_finance' },
      });
      return null;
    }

    return { from: from || todayIso(), to: to || todayIso() };
  }

  getOverview = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const range = this.resolveRange(req, res);
      if (!range) return;

      const rawType = typeof req.query.type === 'string' ? req.query.type : '';
      const type = rawType === 'income' || rawType === 'expense' ? (rawType as FinanceEntryType) : undefined;

      const data = await this.service.getOverview(range, type);
      res.json({ data });
    } catch (error) {
      next(error);
    }
  };

  createEntry = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const entry = await this.service.createEntry(req.body);
      res.status(201).json({ data: entry });
    } catch (error) {
      if (error instanceof FinanceValidationError) {
        res.status(422).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: error.message,
            fields: [{ field: error.field, message: error.message }],
            details: [],
            requestId: 'req_finance',
          },
        });
        return;
      }

      next(error);
    }
  };

  deleteEntry = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(422).json({
          error: { code: 'VALIDATION_ERROR', message: 'รหัสรายการไม่ถูกต้อง', details: [], requestId: 'req_finance' },
        });
        return;
      }

      const deleted = await this.service.deleteEntry(id);
      if (!deleted) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'ไม่พบรายการที่ต้องการลบ', details: [], requestId: 'req_finance' },
        });
        return;
      }

      res.json({ data: { id, deleted: true } });
    } catch (error) {
      next(error);
    }
  };
}
