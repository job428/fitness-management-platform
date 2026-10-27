import type { FingerprintCaptureInput, FingerprintEnrollmentInput, FingerprintScanInput } from './fingerprint.types.js';

export interface ValidationErrorDetail {
  field: string;
  reason: string;
}

export interface ParsedFingerprintMockScanBody {
  value: FingerprintScanInput | null;
  errors: ValidationErrorDetail[];
}

export interface ParsedFingerprintEnrollmentBody {
  value: FingerprintEnrollmentInput | null;
  errors: ValidationErrorDetail[];
}

export interface ParsedFingerprintMemberQuery {
  memberId: string | null;
  errors: ValidationErrorDetail[];
}

function parseText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text.length > 0 ? text : undefined;
}

function parseNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseCapture(raw: unknown): FingerprintCaptureInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const provider = parseText(data.provider);
  const capturedAt = parseText(data.capturedAt);
  const templateType = parseText(data.templateType);
  const imagePath = parseText(data.imagePath);
  const templateData = parseText(data.templateData);
  const quality = parseNumber(data.quality);
  const templateSize = parseNumber(data.templateSize);
  const identifiedMemberId = parseText(data.identifiedMemberId);
  const matchScore = parseNumber(data.matchScore);

  if (!provider || !capturedAt || !templateType || !imagePath || !templateData || templateSize == null) return null;
  return { provider, capturedAt, quality, templateSize, templateType, imagePath, templateData, identifiedMemberId: identifiedMemberId ?? null, matchScore };
}

export function parseFingerprintMockScanBody(raw: Record<string, unknown>): ParsedFingerprintMockScanBody {
  const errors: ValidationErrorDetail[] = [];
  const fingerprintToken = parseText(raw.fingerprintToken);
  const remark = parseText(raw.remark);

  if (!fingerprintToken) {
    errors.push({ field: 'fingerprintToken', reason: 'is required' });
  }

  if (errors.length > 0 || !fingerprintToken) {
    return { value: null, errors };
  }

  return { value: { fingerprintToken, ...(remark ? { remark } : {}) }, errors: [] };
}

export function parseFingerprintEnrollmentBody(raw: Record<string, unknown>): ParsedFingerprintEnrollmentBody {
  const errors: ValidationErrorDetail[] = [];
  const memberId = parseText(raw.memberId);
  const fingerName = parseText(raw.fingerName);
  const capture = parseCapture(raw.capture);

  if (!memberId) {
    errors.push({ field: 'memberId', reason: 'is required' });
  }

  if (!fingerName) {
    errors.push({ field: 'fingerName', reason: 'is required' });
  }

  if (!capture) {
    errors.push({ field: 'capture', reason: 'is required and must contain live scanner data' });
  }

  if (errors.length > 0 || !memberId || !fingerName || !capture) {
    return { value: null, errors };
  }

  return { value: { memberId, fingerName, capture }, errors: [] };
}

export function parseFingerprintMemberQuery(raw: Record<string, unknown>): ParsedFingerprintMemberQuery {
  const memberId = parseText(raw.memberId);
  return { memberId: memberId ?? null, errors: [] };
}
