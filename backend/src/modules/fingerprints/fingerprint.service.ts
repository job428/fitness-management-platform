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
      throw new FingerprintError(404, 'FINGERPRINT_NOT_RECOGNIZED', 'ไม่พบลายนิ้วมือที่ตรงกันในระบบ');
    }

    const member = await this.memberService.getMemberById(identity.memberId);
    if (!member) {
      throw new FingerprintError(404, 'MEMBER_NOT_FOUND', 'ไม่พบสมาชิกในระบบ');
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
    if (!member) throw new FingerprintError(404, 'MEMBER_NOT_FOUND', 'ไม่พบสมาชิกในระบบ');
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
      throw new FingerprintError(404, 'MEMBER_NOT_FOUND', 'ไม่พบสมาชิกในระบบ');
    }

    const normalizedFingerName = input.fingerName.trim();
    const existingFinger = await this.fingerprintRepository.findByMemberAndFinger(input.memberId, normalizedFingerName);

    const capture = input.capture;
    // Biometric duplicate check from device identify (fid / memberId).
    let matchedEnrollment =
      capture.identifiedEnrollmentId != null
        ? await this.fingerprintRepository.findById(capture.identifiedEnrollmentId)
        : null;
    if (!matchedEnrollment && capture.identifiedMemberId) {
      // Legacy/bridge may send enrollment id in identifiedMemberId by mistake.
      const maybeEnrollmentId = Number(capture.identifiedMemberId);
      if (Number.isInteger(maybeEnrollmentId) && maybeEnrollmentId > 0) {
        matchedEnrollment = await this.fingerprintRepository.findById(maybeEnrollmentId);
      }
    }

    const matchedMemberId = matchedEnrollment?.memberId ?? capture.identifiedMemberId ?? null;
    if (matchedMemberId && matchedMemberId !== input.memberId) {
      const who = matchedEnrollment
        ? `${matchedEnrollment.memberName} (${matchedEnrollment.memberCode}) · ${matchedEnrollment.fingerName}`
        : matchedMemberId;
      throw new FingerprintError(
        409,
        'FINGERPRINT_ALREADY_REGISTERED',
        `ลายนิ้วมือนี้มีในระบบแล้ว — ลงทะเบียนกับ ${who}`,
      );
    }

    if (matchedEnrollment && matchedEnrollment.memberId === input.memberId && matchedEnrollment.fingerName !== normalizedFingerName) {
      throw new FingerprintError(
        409,
        'FINGERPRINT_ALREADY_REGISTERED',
        `ลายนิ้วมือนี้ถูกลงทะเบียนเป็น ${matchedEnrollment.fingerName} ของสมาชิกคนนี้อยู่แล้ว`,
      );
    }

    const captureHash = createHash('sha256').update(JSON.stringify({
      provider: capture.provider,
      capturedAt: capture.capturedAt,
      templateData: capture.templateData,
      templateSize: capture.templateSize,
      templateType: capture.templateType,
      quality: capture.quality,
    })).digest('hex');
    const templateToken = `TPL-${member.memberCode}-${normalizedFingerName.replace(/\s+/g, '-').toUpperCase()}-${captureHash.slice(0, 12).toUpperCase()}`;
    const qualityScore = Math.max(0, Math.min(100, Math.round(capture.quality ?? 0)));

    if (qualityScore < 70) {
      throw new FingerprintError(422, 'FINGERPRINT_QUALITY_TOO_LOW', 'คุณภาพลายนิ้วมือต่ำเกินไป กรุณาวางนิ้วใหม่', [
        { field: 'capture.quality', reason: 'ต้องมีคุณภาพอย่างน้อย 70' },
      ]);
    }

    // ถ้าลงทะเบียนนิ้วเดิมซ้ำ (เช่น กดเริ่มใหม่) ให้แทนที่ของเดิมแทนการขึ้น error
    if (existingFinger) {
      await this.fingerprintRepository.deleteById(existingFinger.id);
    }

    const duplicateTemplate = await this.fingerprintRepository.findByTemplateHash(input.memberId, captureHash);
    if (duplicateTemplate) {
      throw new FingerprintError(409, 'FINGERPRINT_DUPLICATE', 'ลายนิ้วมือนี้ถูกลงทะเบียนให้สมาชิกคนนี้แล้ว');
    }

    const duplicateAcrossMembers = capture.templateData
      ? await this.fingerprintRepository.findByTemplateData(capture.templateData)
      : null;
    if (duplicateAcrossMembers && duplicateAcrossMembers.memberId !== input.memberId) {
      throw new FingerprintError(
        409,
        'FINGERPRINT_ALREADY_REGISTERED',
        `ลายนิ้วมือนี้มีในระบบแล้ว — ลงทะเบียนกับ ${duplicateAcrossMembers.memberName} (${duplicateAcrossMembers.memberCode})`,
      );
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
      throw new FingerprintError(404, 'FINGERPRINT_ENROLLMENT_NOT_FOUND', 'ไม่พบข้อมูลลายนิ้วมือที่ต้องการลบ');
    }

    const deleted = await this.fingerprintRepository.deleteById(id);
    if (!deleted) {
      throw new FingerprintError(404, 'FINGERPRINT_ENROLLMENT_NOT_FOUND', 'ไม่พบข้อมูลลายนิ้วมือที่ต้องการลบ');
    }

    return existing;
  }
}

export { FingerprintError };
