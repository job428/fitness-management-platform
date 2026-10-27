import type { CheckInSearchQuery, CreateCheckInInput } from './checkin.types.js';

export interface ValidationErrorDetail {
  field: string;
  reason: string;
}

export class ValidationError extends Error {
  statusCode = 422;
  code = 'VALIDATION_ERROR';
  details: ValidationErrorDetail[];

  constructor(message: string, details: ValidationErrorDetail[]) {
    super(message);
    this.name = 'ValidationError';
    this.details = details;
  }
}

export interface ParsedCheckInPreviewParams {
  value: { memberId: string } | null;
  errors: ValidationErrorDetail[];
}

export interface ParsedCheckInCreateBody {
  value: CreateCheckInInput | null;
  errors: ValidationErrorDetail[];
}

export interface ParsedCheckInListQuery {
  value: CheckInSearchQuery | null;
  errors: ValidationErrorDetail[];
}

function parseText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text.length > 0 ? text : undefined;
}

function parsePositiveInt(value: unknown, field: string, fallback: number, errors: ValidationErrorDetail[]): number {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    errors.push({ field, reason: 'must be a positive integer' });
    return fallback;
  }
  return parsed;
}

export function parseCheckInPreviewParams(raw: Record<string, unknown>): ParsedCheckInPreviewParams {
  const memberId = parseText(raw.memberId);
  const errors: ValidationErrorDetail[] = [];
  if (!memberId) errors.push({ field: 'memberId', reason: 'is required' });
  if (errors.length > 0 || !memberId) return { value: null, errors };
  return { value: { memberId }, errors: [] };
}

export function parseCheckInCreateBody(raw: Record<string, unknown>): ParsedCheckInCreateBody {
  const errors: ValidationErrorDetail[] = [];
  const memberId = parseText(raw.memberId);
  const remark = parseText(raw.remark);
  if (!memberId) errors.push({ field: 'memberId', reason: 'is required' });
  if (errors.length > 0 || !memberId) return { value: null, errors };
  return { value: { memberId, ...(remark ? { remark } : {}) }, errors: [] };
}

export function parseCheckInListQuery(raw: Record<string, unknown>): ParsedCheckInListQuery {
  const errors: ValidationErrorDetail[] = [];
  const page = parsePositiveInt(raw.page, 'page', 1, errors);
  const limit = parsePositiveInt(raw.limit, 'limit', 20, errors);
  const memberId = parseText(raw.memberId);
  const q = parseText(raw.q);

  if (limit > 100) errors.push({ field: 'limit', reason: 'must be less than or equal to 100' });
  if (errors.length > 0) return { value: null, errors };

  const value: CheckInSearchQuery = { page, limit };
  if (memberId) value.memberId = memberId;
  if (q) value.q = q;
  return { value, errors: [] };
}
