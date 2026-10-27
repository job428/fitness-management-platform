import { createHash } from 'node:crypto';

import { CheckInService } from '../checkins/checkin.service.js';
import { MemberService } from '../members/member.service.js';
import { FingerprintRepository } from './fingerprint.repository.js';
import { MockFingerprintProvider } from './mock-fingerprint.provider.js';
import type {
  FingerprintEnrollmentInput,
  FingerprintEnrollmentRecord,
  FingerprintIdentityProvider,
  FingerprintScanInput,
  FingerprintScanResult,
} from './fingerprint.types.js';

class FingerprintError extends Error {
  statusCode: number;
  code: string;
  details: Array<{ field: string; reason: string }>;

  constructor(statusCode: number, code: string, message: string, details: Array<{ field: string; reason: string }> = []) {
    super(message);
    this.name = 'FingerprintError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class FingerprintService {
  constructor(
    private readonly identityProvider: FingerprintIdentityProvider = new MockFingerprintProvider(),
    private readonly checkInService = new CheckInService(),
    private readonly memberService = new MemberService(),
    private readonly fingerprintRepository = new FingerprintRepository(),
  ) {}

  async ensureReady(): Promise<void> {
    await this.checkInService.ensureReady();
    await this.fingerprintRepository.ensureSchema();
  }

  async scanAndCheckIn(input: FingerprintScanInput): Promise<{ scan: FingerprintScanResult; checkIn: Awaited<ReturnType<CheckInService['checkIn']>> }> {
    const identity = await this.identityProvider.resolveIdentity(input);
    if (!identity) {
      throw new FingerprintError(404, 'FINGERPRINT_NOT_RECOGNIZED', 'Fingerprint identity not recognized');
    }

    const member = await this.memberService.getMemberById(identity.memberId);
    if (!member) {
      throw new FingerprintError(404, 'MEMBER_NOT_FOUND', 'Member not found');
    }

    const checkIn = await this.checkInService.checkIn({ memberId: identity.memberId, ...(input.remark ? { remark: input.remark } : {}) });

    return {
      scan: {
        identity,
        memberId: identity.memberId,
        provider: identity.provider,
      },
      checkIn,
    };
  }

  async mockScan(input: FingerprintScanInput): Promise<{ scan: FingerprintScanResult; checkIn: Awaited<ReturnType<CheckInService['checkIn']>> }> {
    return this.scanAndCheckIn(input);
  }

  async checkInRecognizedMember(memberId: string, provider: string, score: number | null): Promise<{ scan: FingerprintScanResult; checkIn: Awaited<ReturnType<CheckInService['checkIn']>> }> {
    const member = await this.memberService.getMemberById(memberId);
    if (!member) throw new FingerprintError(404, 'MEMBER_NOT_FOUND', 'Member not found');
    const checkIn = await this.checkInService.checkIn({ memberId });
    return {
      scan: { identity: { provider, memberId, scanCode: `ZK9500-${score ?? 0}`, scannedAt: new Date().toISOString() }, memberId, provider },
      checkIn,
    };
  }

  async listEnrollments(memberId?: string): Promise<FingerprintEnrollmentRecord[]> {
    await this.fingerprintRepository.ensureSchema();
    return this.fingerprintRepository.findMany(memberId);
  }

  async memberExists(memberId: string): Promise<boolean> {
    return (await this.memberService.getMemberById(memberId)) !== null;
  }

  async enrollMember(input: FingerprintEnrollmentInput): Promise<FingerprintEnrollmentRecord> {
    const member = await this.memberService.getMemberById(input.memberId);
    if (!member) {
      throw new FingerprintError(404, 'MEMBER_NOT_FOUND', 'Member not found');
    }

    const normalizedFingerName = input.fingerName.trim();
    const existingFinger = await this.fingerprintRepository.findByMemberAndFinger(input.memberId, normalizedFingerName);
    if (existingFinger) {
      throw new FingerprintError(409, 'FINGERPRINT_ALREADY_ENROLLED', 'This finger already has a registered fingerprint');
    }

    const capture = input.capture;
    if (capture.identifiedMemberId && capture.identifiedMemberId !== input.memberId) {
      throw new FingerprintError(409, 'FINGERPRINT_ALREADY_REGISTERED', 'ลายนิ้วมือนี้ลงทะเบียนกับสมาชิกคนอื่นแล้ว');
    }
    const captureHash = createHash('sha256').update(JSON.stringify(capture)).digest('hex');
    const templateToken = `TPL-${member.memberCode}-${normalizedFingerName.replace(/\s+/g, '-').toUpperCase()}-${captureHash.slice(0, 12).toUpperCase()}`;
    const qualityScore = Math.max(0, Math.min(100, Math.round(capture.quality ?? 0)));

    if (qualityScore < 70) {
      throw new FingerprintError(422, 'FINGERPRINT_QUALITY_TOO_LOW', 'Fingerprint quality is too low. Please place the finger again.', [
        { field: 'capture.quality', reason: 'must be at least 70' },
      ]);
    }

    const duplicateTemplate = await this.fingerprintRepository.findByTemplateHash(input.memberId, captureHash);
    if (duplicateTemplate) {
      throw new FingerprintError(409, 'FINGERPRINT_DUPLICATE', 'This fingerprint template was already enrolled for this member');
    }

    const duplicateAcrossMembers = capture.templateData
      ? await this.fingerprintRepository.findByTemplateData(capture.templateData)
      : null;
    if (duplicateAcrossMembers && duplicateAcrossMembers.memberId !== input.memberId) {
      throw new FingerprintError(409, 'FINGERPRINT_ALREADY_REGISTERED', 'This fingerprint is already registered to another member');
    }

    return this.fingerprintRepository.create({
      memberId: input.memberId,
      memberCode: member.memberCode,
      memberName: `${member.firstName} ${member.lastName}`,
      fingerName: normalizedFingerName,
      templateToken,
      templateHash: captureHash,
      templateData: capture.templateData,
      qualityScore,
      provider: capture.provider,
      capturedAt: capture.capturedAt,
    });
  }

  async removeEnrollment(id: number): Promise<FingerprintEnrollmentRecord> {
    const existing = await this.fingerprintRepository.findById(id);
    if (!existing) {
      throw new FingerprintError(404, 'FINGERPRINT_ENROLLMENT_NOT_FOUND', 'Fingerprint enrollment not found');
    }

    const deleted = await this.fingerprintRepository.deleteById(id);
    if (!deleted) {
      throw new FingerprintError(404, 'FINGERPRINT_ENROLLMENT_NOT_FOUND', 'Fingerprint enrollment not found');
    }

    return existing;
  }
}

export { FingerprintError };
