import type { CreateMemberInput, MemberGender, MemberListQuery, MemberStatus, MemberSortBy, MembershipType, SortOrder } from './member.types.js';

const memberStatuses = new Set<MemberStatus>(['Active', 'Paused', 'Expired', 'Deleted']);
const memberGenders = new Set<MemberGender>(['Male', 'Female', 'Other']);
const membershipTypes = new Set<MembershipType>(['Starter 3M', 'Silver 6M', 'Gold 12M', 'Platinum 12M']);
const memberSortByValues = new Set<MemberSortBy>(['createdAt', 'fullName', 'memberCode']);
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

export interface ParsedMemberListQuery {
  value: MemberListQuery | null;
  errors: ValidationErrorDetail[];
}

export interface ParsedMemberCreateBody {
  value: CreateMemberInput | null;
  errors: ValidationErrorDetail[];
}

export interface ParsedMemberUpdateBody {
  value: CreateMemberInput | null;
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

function parseEnumValue<T extends string>(
  value: string | undefined,
  allowed: Set<T>,
  field: string,
  errors: ValidationErrorDetail[],
): T | undefined {
  if (value === undefined || value === '') {
    return undefined;
  }

  const matched = Array.from(allowed).find((candidate) => candidate.toLowerCase() === value.toLowerCase());
  if (!matched) {
    errors.push({ field, reason: `must be one of: ${Array.from(allowed).join(', ')}` });
    return undefined;
  }

  return matched;
}

function parseDateOnly(value: string | undefined, field: string, errors: ValidationErrorDetail[]): string | undefined {
  if (value === undefined || value === '') {
    return undefined;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    errors.push({ field, reason: 'must be a valid date in YYYY-MM-DD format' });
    return undefined;
  }

  return value;
}

function parseText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseMemberListQuery(raw: Record<string, unknown>): ParsedMemberListQuery {
  const errors: ValidationErrorDetail[] = [];

  const page = parsePositiveInt(typeof raw.page === 'string' ? raw.page : undefined, 'page', 1, errors);
  const limit = parsePositiveInt(typeof raw.limit === 'string' ? raw.limit : undefined, 'limit', 20, errors);

  if (limit > 100) {
    errors.push({ field: 'limit', reason: 'must be less than or equal to 100' });
  }

  const sortBy = parseEnumValue(
    typeof raw.sortBy === 'string' ? raw.sortBy : undefined,
    memberSortByValues,
    'sortBy',
    errors,
  ) ?? 'createdAt';

  const sortOrder = parseEnumValue(
    typeof raw.sortOrder === 'string' ? raw.sortOrder : undefined,
    sortOrderValues,
    'sortOrder',
    errors,
  ) ?? 'desc';

  const status = parseEnumValue(typeof raw.status === 'string' ? raw.status : undefined, memberStatuses, 'status', errors);
  const membership = parseEnumValue(
    typeof raw.membership === 'string' ? raw.membership : undefined,
    membershipTypes,
    'membership',
    errors,
  );
  const gender = parseEnumValue(typeof raw.gender === 'string' ? raw.gender : undefined, memberGenders, 'gender', errors);

  const q = parseText(raw.q);
  const createdFrom = parseDateOnly(typeof raw.createdFrom === 'string' ? raw.createdFrom : undefined, 'createdFrom', errors);
  const createdTo = parseDateOnly(typeof raw.createdTo === 'string' ? raw.createdTo : undefined, 'createdTo', errors);

  if (createdFrom && createdTo && new Date(createdFrom).getTime() > new Date(createdTo).getTime()) {
    errors.push({ field: 'createdFrom', reason: 'must be earlier than or equal to createdTo' });
  }

  if (errors.length > 0) {
    return { value: null, errors };
  }

  const value: MemberListQuery = {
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
  if (membership !== undefined) {
    value.membership = membership;
  }
  if (gender !== undefined) {
    value.gender = gender;
  }
  if (createdFrom !== undefined) {
    value.createdFrom = createdFrom;
  }
  if (createdTo !== undefined) {
    value.createdTo = createdTo;
  }

  return { value, errors: [] };
}

export function parseMemberCreateBody(raw: Record<string, unknown>): ParsedMemberCreateBody {
  const errors: ValidationErrorDetail[] = [];

  const firstName = parseText(raw.firstName);
  const lastName = parseText(raw.lastName);
  const phone = parseText(raw.phone);
  const gender = parseEnumValue(typeof raw.gender === 'string' ? raw.gender : undefined, memberGenders, 'gender', errors);
  const birthDate = parseDateOnly(typeof raw.birthDate === 'string' ? raw.birthDate : undefined, 'birthDate', errors);
  const branch = parseText(raw.branch);
  const membership = parseEnumValue(
    typeof raw.membership === 'string' ? raw.membership : undefined,
    membershipTypes,
    'membership',
    errors,
  );
  const startDate = parseDateOnly(typeof raw.startDate === 'string' ? raw.startDate : undefined, 'startDate', errors);
  const notes = typeof raw.notes === 'string' ? raw.notes.trim() : undefined;
  const avatarUrl = typeof raw.avatarUrl === 'string' ? raw.avatarUrl.trim() : undefined;

  if (!firstName) errors.push({ field: 'firstName', reason: 'is required' });
  if (!lastName) errors.push({ field: 'lastName', reason: 'is required' });
  if (phone && !/^0\d{8,11}$/.test(phone.replace(/[-\s]/g, ''))) {
    errors.push({ field: 'phone', reason: 'must be a valid Thai mobile phone number' });
  }
  if (!gender) errors.push({ field: 'gender', reason: `must be one of: ${Array.from(memberGenders).join(', ')}` });
  if (!branch) errors.push({ field: 'branch', reason: 'is required' });
  if (!membership) errors.push({ field: 'membership', reason: `must be one of: ${Array.from(membershipTypes).join(', ')}` });
  if (!startDate) errors.push({ field: 'startDate', reason: 'is required' });

  if (errors.length > 0) {
    return { value: null, errors };
  }

  const value: CreateMemberInput = {
    firstName: firstName!,
    lastName: lastName!,
    phone: phone!,
    gender: gender!,
    birthDate: birthDate!,
    branch: branch!,
    membership: membership!,
    startDate: startDate!,
  };

  if (notes !== undefined) {
    value.notes = notes;
  }

  if (avatarUrl !== undefined) {
    value.avatarUrl = avatarUrl;
  }

  return {
    value,
    errors: [],
  };
}

export function parseMemberUpdateBody(raw: Record<string, unknown>): ParsedMemberUpdateBody {
  return parseMemberCreateBody(raw);
}
