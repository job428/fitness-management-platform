import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

import { CheckInError } from '../checkins/checkin.service.js';
import {
  FingerprintDeviceError,
  FingerprintDeviceService,
  fetchBridgeFingerprintProgress,
  type FingerprintTemplateCandidate,
} from './fingerprint-device.service.js';
import { FingerprintError, FingerprintService } from './fingerprint.service.js';
import { getFingerprintProgress, startFingerprintProgress, finishFingerprintProgress } from './fingerprint-progress.js';
import { publishScannerEvent } from '../scanner/scanner.events.js';
import {
  parseFingerprintEnrollmentBody,
  parseFingerprintMemberQuery,
  parseFingerprintMockScanBody,
} from './fingerprint.validation.js';

function parseCaptureTimeoutMs(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') {
    return null;
  }

  const value = typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : Number.NaN;
  if (!Number.isInteger(value) || value <= 0) {
    return null;
  }

  return value;
}

function parseEnrollCount(raw: unknown): number {
  const value = typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : Number.NaN;
  return Number.isInteger(value) && value >= 1 && value <= 10 ? value : 1;
}

function parseTemplateCandidates(raw: unknown): FingerprintTemplateCandidate[] {
  if (!Array.isArray(raw)) return [];
  const result: FingerprintTemplateCandidate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === 'number' ? row.id : Number(row.id);
    const memberId = typeof row.memberId === 'string' ? row.memberId : '';
    const templateData = typeof row.templateData === 'string' ? row.templateData : '';
    if (!Number.isInteger(id) || !memberId || !templateData) continue;
    result.push({ id, memberId, templateData });
  }
  return result;
}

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

function sendNotFoundError(res: Response, message: string, code = 'NOT_FOUND'): void {
  res.status(404).json({
    error: {
      code,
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

export class FingerprintController {
  constructor(
    private readonly service = new FingerprintService(),
    private readonly deviceService = new FingerprintDeviceService(),
  ) {}

  scanAndCheckIn = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parseFingerprintMockScanBody(req.body as Record<string, unknown>);
      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid fingerprint scan payload');
        return;
      }

      const result = await this.service.scanAndCheckIn(parsed.value);
      res.status(201).json({ data: result.scan, checkIn: result.checkIn.record, preview: result.checkIn.preview });
    } catch (error) {
      if (error instanceof FingerprintError) {
        if (error.statusCode === 404) {
          sendNotFoundError(res, error.message, error.code);
          return;
        }
        res.status(error.statusCode).json({
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
            requestId: randomUUID(),
          },
        });
        return;
      }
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

  mockScan = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    await this.scanAndCheckIn(req, res, next);
  };

  scanLiveFingerprint = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const allEnrollments = await this.service.listEnrollments();
      const enrollments: typeof allEnrollments = [];
      for (const item of allEnrollments) {
        if (item.templateData && item.qualityScore >= 70 && await this.service.memberExists(item.memberId)) enrollments.push(item);
      }
      if (enrollments.length === 0) {
        sendConflictError(res, 'NO_FINGERPRINT_TEMPLATES', 'ยังไม่มีลายนิ้วมือที่ลงทะเบียนในระบบ');
        return;
      }
      const abortController = new AbortController();
      const timeoutMs = parseCaptureTimeoutMs((req.body as Record<string, unknown> | null)?.timeoutMs ?? req.query.timeoutMs) ?? undefined;
      const capture = await this.deviceService.captureOnce(timeoutMs, abortController.signal, enrollments.map((item) => ({ id: item.id, memberId: item.memberId, templateData: item.templateData as string })));
      if (!capture.identifiedMemberId) {
        sendNotFoundError(res, 'ไม่พบลายนิ้วมือที่ตรงกันในระบบ', 'FINGERPRINT_NOT_RECOGNIZED');
        return;
      }
      const matched = enrollments.find((item) => String(item.id) === capture.identifiedMemberId);
      if (!matched) {
        sendNotFoundError(res, 'ไม่พบข้อมูลการจับคู่ลายนิ้วมือในระบบ', 'FINGERPRINT_MAPPING_NOT_FOUND');
        return;
      }
      const result = await this.service.checkInRecognizedMember(matched.memberId, capture.provider, capture.matchScore);
      publishScannerEvent({
        value: `fingerprint:${matched.memberId}`,
        scannedAt: new Date().toISOString(),
        source: capture.provider || 'fingerprint-device',
        result: 'accepted',
        checkIn: { preview: result.checkIn.preview, record: result.checkIn.record },
      });
      res.status(201).json({ data: result.scan, checkIn: result.checkIn.record, preview: result.checkIn.preview, matchScore: capture.matchScore });
    } catch (error) {
      if (error instanceof FingerprintDeviceError) {
        res.status(error.statusCode).json({
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
            requestId: randomUUID(),
          },
        });
        return;
      }
      next(error);
    }
  };

  fingerprintProgress = async (_req: Request, res: Response): Promise<void> => {
    const bridged = await fetchBridgeFingerprintProgress();
    res.status(200).json({ data: bridged ?? getFingerprintProgress() });
  };

  /**
   * Device-only capture used by a remote API host (Linux) that forwards to this
   * Windows bridge. Never re-enter FINGERPRINT_DEVICE_BRIDGE_URL (localOnly).
   */
  rawCaptureLiveFingerprint = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const expectedToken = process.env.FINGERPRINT_DEVICE_BRIDGE_TOKEN?.trim();
      if (expectedToken) {
        const auth = req.header('authorization') ?? '';
        const got = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : '';
        if (got !== expectedToken) {
          res.status(401).json({
            error: {
              code: 'FINGERPRINT_BRIDGE_UNAUTHORIZED',
              message: 'โทเคนเครื่องสแกนไม่ถูกต้อง',
              details: [],
              requestId: randomUUID(),
            },
          });
          return;
        }
      }

      const abortController = new AbortController();
      const abortCapture = () => abortController.abort();
      req.once('aborted', abortCapture);

      const body = (req.body as Record<string, unknown> | null) ?? {};
      const timeoutMs = parseCaptureTimeoutMs(body.timeoutMs ?? req.query.timeoutMs) ?? undefined;
      const enrollCount = parseEnrollCount(body.enrollCount);
      const templates = parseTemplateCandidates(body.templates);

      startFingerprintProgress(enrollCount);
      const result = await this.deviceService.captureOnce(timeoutMs, abortController.signal, templates, enrollCount, {
        localOnly: true,
      });
      finishFingerprintProgress('completed');
      req.off('aborted', abortCapture);
      res.status(200).json({ data: result });
    } catch (error) {
      req.removeAllListeners('aborted');
      req.removeAllListeners('close');
      finishFingerprintProgress('error');

      if (error instanceof FingerprintDeviceError) {
        if (error.code === 'FINGERPRINT_CAPTURE_ABORTED') {
          return;
        }
        res.status(error.statusCode).json({
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
            requestId: randomUUID(),
          },
        });
        return;
      }
      next(error);
    }
  };

  captureLiveFingerprint = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const abortController = new AbortController();
      const abortCapture = () => abortController.abort();
      req.once('aborted', abortCapture);

      const body = (req.body as Record<string, unknown> | null) ?? {};
      const timeoutMs = parseCaptureTimeoutMs(body.timeoutMs ?? req.query.timeoutMs) ?? undefined;
      const enrollCount = parseEnrollCount(body.enrollCount);
      startFingerprintProgress(enrollCount);
      const allEnrollments = await this.service.listEnrollments();
      const enrollments: typeof allEnrollments = [];
      for (const item of allEnrollments) {
        if (item.templateData && item.qualityScore >= 70 && await this.service.memberExists(item.memberId)) enrollments.push(item);
      }
      const result = await this.deviceService.captureOnce(timeoutMs, abortController.signal, enrollments.map((item) => ({ id: item.id, memberId: item.memberId, templateData: item.templateData as string })), enrollCount);
      finishFingerprintProgress('completed');
      req.off('aborted', abortCapture);
      const identifiedEnrollment = result.identifiedMemberId ? enrollments.find((item) => String(item.id) === result.identifiedMemberId) : null;
      res.status(200).json({ data: { ...result, identifiedMemberId: identifiedEnrollment?.memberId ?? null } });
    } catch (error) {
      req.removeAllListeners('aborted');
      req.removeAllListeners('close');

      if (error instanceof FingerprintDeviceError) {
        if (error.code === 'FINGERPRINT_CAPTURE_ABORTED') {
          return;
        }
        res.status(error.statusCode).json({
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
            requestId: randomUUID(),
          },
        });
        return;
      }
      next(error);
    }
  };

  listEnrollments = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parseFingerprintMemberQuery(req.query as Record<string, unknown>);
      const enrollments = await this.service.listEnrollments(parsed.memberId ?? undefined);
      res.status(200).json({ data: enrollments.map(({ templateData: _templateData, ...publicEnrollment }) => publicEnrollment) });
    } catch (error) {
      next(error);
    }
  };

  /**
   * Templates for local Windows ZK9500 bridge identify (includes templateData).
   * Used only by the device agent — not the public enrollment list UI.
   */
  listIdentifyTemplates = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const expectedToken = process.env.FINGERPRINT_DEVICE_BRIDGE_TOKEN?.trim();
      if (expectedToken) {
        const auth = req.header('authorization') ?? '';
        const got = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : '';
        if (got !== expectedToken) {
          res.status(401).json({
            error: {
              code: 'FINGERPRINT_BRIDGE_UNAUTHORIZED',
              message: 'โทเคนเครื่องสแกนไม่ถูกต้อง',
              details: [],
              requestId: randomUUID(),
            },
          });
          return;
        }
      }

      const allEnrollments = await this.service.listEnrollments();
      const data: Array<{ id: number; memberId: string; memberCode: string; memberName: string; fingerName: string; templateData: string }> = [];
      for (const item of allEnrollments) {
        if (!item.templateData || item.qualityScore < 70) continue;
        if (!(await this.service.memberExists(item.memberId))) continue;
        data.push({
          id: item.id,
          memberId: item.memberId,
          memberCode: item.memberCode,
          memberName: item.memberName,
          fingerName: item.fingerName,
          templateData: item.templateData,
        });
      }
      res.status(200).json({ data });
    } catch (error) {
      next(error);
    }
  };

  enrollMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parseFingerprintEnrollmentBody(req.body as Record<string, unknown>);
      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid fingerprint enrollment payload');
        return;
      }

      const record = await this.service.enrollMember(parsed.value);
      res.status(201).json({ data: record });
    } catch (error) {
      if (error instanceof FingerprintError) {
        if (error.statusCode === 404) {
          sendNotFoundError(res, error.message, error.code);
          return;
        }
        if (error.statusCode === 409) {
          sendConflictError(res, error.code, error.message, error.details);
          return;
        }
        res.status(error.statusCode).json({
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
            requestId: randomUUID(),
          },
        });
        return;
      }
      next(error);
    }
  };

  deleteEnrollment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const enrollmentId = Number.parseInt(String(req.params.id), 10);
      if (!Number.isFinite(enrollmentId) || enrollmentId <= 0) {
        sendValidationError(res, [{ field: 'id', reason: 'must be a positive number' }], 'Invalid enrollment id');
        return;
      }

      const record = await this.service.removeEnrollment(enrollmentId);
      res.status(200).json({ data: record });
    } catch (error) {
      if (error instanceof FingerprintError) {
        if (error.statusCode === 404) {
          sendNotFoundError(res, error.message, error.code);
          return;
        }
        sendConflictError(res, error.code, error.message, error.details);
        return;
      }
      next(error);
    }
  };
}
