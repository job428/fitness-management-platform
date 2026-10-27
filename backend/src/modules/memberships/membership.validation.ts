import type { CreateMembershipInput, MembershipListQuery, MembershipSortBy, MembershipStatus, SortOrder } from './membership.types.js';

const membershipStatuses = new Set<MembershipStatus>(['Active', 'Expired', 'Cancelled']);
const membershipSortByValues = new Set<MembershipSortBy>(['createdAt', 'startDate', 'expireDate', 'remainingDays', 'memberName', 'packageName']);
const sortOrderValues = new Set<SortOrder>(['asc', 'desc']);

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

export interface ParsedMembershipListQuery {
  value: MembershipListQuery | null;
  errors: ValidationErrorDetail[];
}

export interface ParsedMembershipInput {
  value: CreateMembershipInput | null;
  errors: ValidationErrorDetail[];
}

function parsePositiveInt(value: string | undefined, field: string, fallback: number, errors: ValidationErrorDetail[]): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    errors.push({ field, reason: 'must be a positive integer' });
    return fallback;
  }
  return parsed;
}

function parseText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseMemberIdValue(value: unknown): string | undefined {
  return parseText(value);
}

function parsePositiveIdValue(value: unknown, field: string, errors: ValidationErrorDetail[]): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    errors.push({ field, reason: 'must be a positive integer' });
    return undefined;
  }
  return parsed;
}

function parseEnumValue<T extends string>(
  value: string | undefined,
  allowed: Set<T>,
  field: string,
  errors: ValidationErrorDetail[],
): T | undefined {
  if (value === undefined || value === '') return undefined;
  if (!allowed.has(value as T)) {
    errors.push({ field, reason: `must be one of: ${Array.from(allowed).join(', ')}` });
    return undefined;
  }
  return value as T;
}

function parseDateOnly(value: unknown, field: string, errors: ValidationErrorDetail[]): string | undefined {
  const text = parseText(value);
  if (!text) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    errors.push({ field, reason: 'must be a valid date in YYYY-MM-DD format' });
    return undefined;
  }
  const parsed = new Date(`${text}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    errors.push({ field, reason: 'must be a valid date' });
    return undefined;
  }
  return text;
}

export function parseMembershipListQuery(raw: Record<string, unknown>): ParsedMembershipListQuery {
  const errors: ValidationErrorDetail[] = [];
  const page = parsePositiveInt(typeof raw.page === 'string' ? raw.page : undefined, 'page', 1, errors);
  const limit = parsePositiveInt(typeof raw.limit === 'string' ? raw.limit : undefined, 'limit', 20, errors);
  if (limit > 100) errors.push({ field: 'limit', reason: 'must be less than or equal to 100' });

  const sortBy = parseEnumValue(typeof raw.sortBy === 'string' ? raw.sortBy : undefined, membershipSortByValues, 'sortBy', errors) ?? 'createdAt';
  const sortOrder = parseEnumValue(typeof raw.sortOrder === 'string' ? raw.sortOrder : undefined, sortOrderValues, 'sortOrder', errors) ?? 'desc';
  const status = parseEnumValue(typeof raw.status === 'string' ? raw.status : undefined, membershipStatuses, 'status', errors);
  const q = parseText(raw.q);
  const memberId = parseMemberIdValue(raw.memberId);

  if (errors.length > 0) return { value: null, errors };

  const value: MembershipListQuery = { page, limit, sortBy, sortOrder };
  if (q !== undefined) value.q = q;
  if (status !== undefined) value.status = status;
  if (memberId !== undefined) value.memberId = memberId;
  return { value, errors: [] };
}

export function parseMembershipBody(raw: Record<string, unknown>): ParsedMembershipInput {
  const errors: ValidationErrorDetail[] = [];
  const memberId = parseMemberIdValue(raw.memberId);
  const packageId = parsePositiveIdValue(raw.packageId, 'packageId', errors);
  const startDate = parseDateOnly(raw.startDate, 'startDate', errors);
  const remark = typeof raw.remark === 'string' ? raw.remark.trim() : undefined;
  const status = parseEnumValue(typeof raw.status === 'string' ? raw.status : undefined, membershipStatuses, 'status', errors) ?? 'Active';

  if (!memberId) errors.push({ field: 'memberId', reason: 'is required' });
  if (packageId === undefined) errors.push({ field: 'packageId', reason: 'is required' });
  if (!startDate) errors.push({ field: 'startDate', reason: 'is required' });

  if (errors.length > 0) return { value: null, errors };

  const value: CreateMembershipInput = {
    memberId: memberId!,
    packageId: packageId!,
    startDate: startDate!,
    status,
  };
  if (remark !== undefined) value.remark = remark;
  return { value, errors: [] };
}

export function parseMembershipCreateBody(raw: Record<string, unknown>): ParsedMembershipInput {
  return parseMembershipBody(raw);
}

export function parseMembershipUpdateBody(raw: Record<string, unknown>): ParsedMembershipInput {
  return parseMembershipBody(raw);
}
