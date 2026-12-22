import type { CreatePackageInput, PackageListQuery, PackageSortBy, PackageStatus, SortOrder } from './package.types.js';

const packageStatuses = new Set<PackageStatus>(['Active', 'Inactive']);
const packageSortByValues = new Set<PackageSortBy>(['createdAt', 'packageName', 'packageCode', 'price', 'durationDays']);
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

export interface ParsedPackageListQuery {
  value: PackageListQuery | null;
  errors: ValidationErrorDetail[];
}

export interface ParsedPackageCreateBody {
  value: CreatePackageInput | null;
  errors: ValidationErrorDetail[];
}

export interface ParsedPackageUpdateBody {
  value: CreatePackageInput | null;
  errors: ValidationErrorDetail[];
}

function parsePositiveInt(value: string | undefined, field: string, fallback: number, errors: ValidationErrorDetail[]): number {
  if (value === undefined || value === '') {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    errors.push({ field, reason: 'must be a positive integer' });
    return fallback;
  }

  return parsed;
}

function parseNonNegativeNumber(value: unknown, field: string, errors: ValidationErrorDetail[]): number | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    errors.push({ field, reason: 'must be a non-negative number' });
    return undefined;
  }

  return parsed;
}

function parsePositiveIntValue(value: unknown, field: string, errors: ValidationErrorDetail[]): number | null | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  if (value === 'Unlimited') {
    return null;
  }

  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    errors.push({ field, reason: 'must be a positive integer or null for unlimited' });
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
  if (value === undefined || value === '') {
    return undefined;
  }

  if (!allowed.has(value as T)) {
    errors.push({ field, reason: `must be one of: ${Array.from(allowed).join(', ')}` });
    return undefined;
  }

  return value as T;
}

function parseText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseColor(value: unknown, field: string, errors: ValidationErrorDetail[]): string | undefined {
  const text = parseText(value);
  if (!text) {
    return undefined;
  }

  if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(text)) {
    errors.push({ field, reason: 'must be a valid hex color code' });
    return undefined;
  }

  return text;
}

export function parsePackageListQuery(raw: Record<string, unknown>): ParsedPackageListQuery {
  const errors: ValidationErrorDetail[] = [];

  const page = parsePositiveInt(typeof raw.page === 'string' ? raw.page : undefined, 'page', 1, errors);
  const limit = parsePositiveInt(typeof raw.limit === 'string' ? raw.limit : undefined, 'limit', 20, errors);

  if (limit > 100) {
    errors.push({ field: 'limit', reason: 'must be less than or equal to 100' });
  }

  const sortBy = parseEnumValue(
    typeof raw.sortBy === 'string' ? raw.sortBy : undefined,
    packageSortByValues,
    'sortBy',
    errors,
  ) ?? 'createdAt';

  const sortOrder = parseEnumValue(
    typeof raw.sortOrder === 'string' ? raw.sortOrder : undefined,
    sortOrderValues,
    'sortOrder',
    errors,
  ) ?? 'desc';

  const status = parseEnumValue(typeof raw.status === 'string' ? raw.status : undefined, packageStatuses, 'status', errors);
  const q = parseText(raw.q);

  if (errors.length > 0) {
    return { value: null, errors };
  }

  const value: PackageListQuery = {
    page,
    limit,
    sortBy,
    sortOrder,
  };

  if (q !== undefined) {
    value.q = q;
  }

  if (status !== undefined) {
    value.status = status;
  }

  return { value, errors: [] };
}

export function parsePackageCreateBody(raw: Record<string, unknown>): ParsedPackageCreateBody {
  const errors: ValidationErrorDetail[] = [];

  const packageName = parseText(raw.packageName);
  const packageCode = parseText(raw.packageCode);
  const price = parseNonNegativeNumber(raw.price, 'price', errors);
  const durationDays = parsePositiveIntValue(raw.durationDays, 'durationDays', errors);
  const sessionLimit = parsePositiveIntValue(raw.sessionLimit, 'sessionLimit', errors);
  const color = parseColor(raw.color, 'color', errors);
  const description = typeof raw.description === 'string' ? raw.description.trim() : undefined;
  const status = parseEnumValue(typeof raw.status === 'string' ? raw.status : undefined, packageStatuses, 'status', errors);

  if (!packageName) errors.push({ field: 'packageName', reason: 'is required' });
  if (price === undefined) errors.push({ field: 'price', reason: 'is required' });
  if (!durationDays) errors.push({ field: 'durationDays', reason: 'is required' });
  if (!color) errors.push({ field: 'color', reason: 'is required' });
  if (!status) errors.push({ field: 'status', reason: `must be one of: ${Array.from(packageStatuses).join(', ')}` });

  if (errors.length > 0) {
    return { value: null, errors };
  }

  const value: CreatePackageInput = {
    packageName: packageName!,
    price: price!,
    durationDays: durationDays!,
    sessionLimit: sessionLimit === undefined ? null : sessionLimit,
    color: color!,
    status: status!,
  };

  // packageCode is optional — backend generates it for new packages.
  if (packageCode) {
    value.packageCode = packageCode.toUpperCase();
  }

  if (description !== undefined) {
    value.description = description;
  }

  return { value, errors: [] };
}

export function parsePackageUpdateBody(raw: Record<string, unknown>): ParsedPackageUpdateBody {
  return parsePackageCreateBody(raw);
}
