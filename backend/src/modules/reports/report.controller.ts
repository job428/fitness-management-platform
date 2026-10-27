import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

import { buildExportCsv } from './report.export.js';
import { ReportRepository } from './report.repository.js';
import type { DateRange, ExportType } from './report.types.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;

const EXPORT_TYPES: ExportType[] = ['checkins', 'members', 'revenue'];

const EXPORT_LABELS: Record<ExportType, string> = {
  checkins: 'checkins',
  members: 'members',
  revenue: 'revenue',
};

function todayIso(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function isValidIsoDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function sendValidationError(res: Response, message: string, field = 'range'): void {
  res.status(422).json({
    error: {
      code: 'VALIDATION_ERROR',
      message,
      details: [{ field, reason: message }],
      requestId: randomUUID(),
    },
  });
}

function resolveRange(req: Request): DateRange | { error: string } {
  const today = todayIso();
  const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
  const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';

  const resolvedFrom = from || shiftDays(today, -29);
  const resolvedTo = to || today;

  if (!isValidIsoDay(resolvedFrom) || !isValidIsoDay(resolvedTo)) {
    return { error: 'รูปแบบวันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)' };
  }

  const fromTime = Date.parse(`${resolvedFrom}T00:00:00Z`);
  const toTime = Date.parse(`${resolvedTo}T00:00:00Z`);

  if (toTime < fromTime) {
    return { error: 'วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้น' };
  }

  if ((toTime - fromTime) / DAY_MS > MAX_RANGE_DAYS) {
    return { error: `ช่วงวันที่ยาวเกินไป (สูงสุด ${MAX_RANGE_DAYS} วัน)` };
  }

  return { from: resolvedFrom, to: resolvedTo };
}

export class ReportController {
  private readonly repository = new ReportRepository();

  getOverview = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const range = resolveRange(req);
      if ('error' in range) {
        sendValidationError(res, range.error);
        return;
      }

      const overview = await this.repository.getOverview(range);
      res.json({ data: overview });
    } catch (error) {
      next(error);
    }
  };

  exportCsv = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawType = typeof req.query.type === 'string' ? req.query.type.trim() : 'checkins';
      if (!EXPORT_TYPES.includes(rawType as ExportType)) {
        sendValidationError(res, 'ประเภทรายงานที่ส่งออกไม่ถูกต้อง', 'type');
        return;
      }

      const range = resolveRange(req);
      if ('error' in range) {
        sendValidationError(res, range.error);
        return;
      }

      const type = rawType as ExportType;
      const csv = await buildExportCsv(type, range);
      const fileName = `report-${EXPORT_LABELS[type]}-${range.from}_${range.to}.csv`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(`\uFEFF${csv}`);
    } catch (error) {
      next(error);
    }
  };
}
