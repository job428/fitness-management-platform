import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from '../../config/env.js';
import { MemberService } from '../members/member.service.js';
import { CheckInError, CheckInService } from '../checkins/checkin.service.js';
import { QrCodeRepository } from './qr-code.repository.js';

const TTL_HOURS = 3;
// ช่วงเวลาที่ยอมรับว่าเป็นการสแกนซ้ำของรอบเดิม (นาที) — กันสร้างเช็คอินซ้ำจาก QR ใบเดียวกัน
const DUPLICATE_WINDOW_MS = 5 * 60 * 1000;
const key = createHash('sha256').update(env.qrTokenSecret).digest();

type QrPayload = { memberId: string; jti: string; exp: number };

function encode(payload: QrPayload): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((part) => part.toString('base64url')).join('');
}

function decode(token: string): QrPayload | null {
  try {
    const parts = token.split('.');
    let ivPart: string | undefined;
    let tagPart: string | undefined;
    let encryptedPart: string | undefined;
    if (parts.length === 3) {
      [ivPart, tagPart, encryptedPart] = parts;
    } else if (parts.length === 1 && token.length > 38) {
      // SUNMI keyboard mode may strip punctuation from QR output.
      ivPart = token.slice(0, 16);
      tagPart = token.slice(16, 38);
      encryptedPart = token.slice(38);
    } else {
      return null;
    }
    if (!ivPart || !tagPart || !encryptedPart) return null;
    const iv = Buffer.from(ivPart, 'base64url');
    const tag = Buffer.from(tagPart, 'base64url');
    const encrypted = Buffer.from(encryptedPart, 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const payload = JSON.parse(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')) as QrPayload;
    if (typeof payload.memberId !== 'string' || typeof payload.jti !== 'string' || typeof payload.exp !== 'number') return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function canonicalizeToken(token: string): string {
  if (token.includes('.')) return token;
  if (token.length <= 38) return token;
  return `${token.slice(0, 16)}.${token.slice(16, 38)}.${token.slice(38)}`;
}

export class QrCodeError extends Error {
  constructor(public readonly code: string, message: string, public readonly statusCode = 409) {
    super(message);
    this.name = 'QrCodeError';
  }
}

export class QrCodeService {
  constructor(
    private readonly repository = new QrCodeRepository(),
    private readonly memberService = new MemberService(),
    private readonly checkInService = new CheckInService(),
  ) {}

  async ensureReady(): Promise<void> {
    await this.repository.ensureSchema();
  }

  async issue(memberId: string): Promise<{ token: string; memberId: string; expiresAt: string; expiresInSeconds: number }> {
    await this.ensureReady();
    const member = await this.memberService.getMemberById(memberId);
    if (!member) throw new QrCodeError('MEMBER_NOT_FOUND', 'ไม่พบสมาชิกในระบบ', 404);
    const issuedAt = new Date();
    const expiresAt = new Date(issuedAt.getTime() + TTL_HOURS * 60 * 60 * 1000);
    const token = encode({ memberId, jti: randomBytes(16).toString('hex'), exp: Math.floor(expiresAt.getTime() / 1000) });
    await this.repository.create(memberId, token, issuedAt.toISOString().slice(0, 19).replace('T', ' '), expiresAt.toISOString().slice(0, 19).replace('T', ' '));
    return { token, memberId, expiresAt: expiresAt.toISOString(), expiresInSeconds: TTL_HOURS * 60 * 60 };
  }

  async redeem(token: string) {
    await this.ensureReady();
    const payload = decode(token);
    if (!payload) throw new QrCodeError('QR_INVALID_OR_EXPIRED', 'QR นี้ไม่ถูกต้องหรือหมดอายุแล้ว');
    const stored = await this.repository.findValid(token) ?? await this.repository.findValid(canonicalizeToken(token));
    if (!stored) throw new QrCodeError('QR_ALREADY_USED_OR_EXPIRED', 'QR code has already been used or expired');

    // สแกน QR ใบเดิมซ้ำ (เช่นเครื่องสแกนยิงค่าซ้ำ หรือพนักงานสแกนอีกรอบ)
    // ให้ตอบกลับว่าเช็คอินสำเร็จเหมือนเดิม — ห้ามสร้างรายการใหม่และห้ามขึ้น error
    if (stored.used_at) {
      const duplicate = await this.resolveRecentCheckIn(payload.memberId);
      if (duplicate) return duplicate;
      throw new QrCodeError('QR_ALREADY_USED_OR_EXPIRED', 'QR นี้ถูกใช้ไปแล้วหรือหมดอายุ');
    }

    const preview = await this.checkInService.preview(payload.memberId);
    if (!preview.eligibility.canCheckIn) {
      // แนบชื่อสมาชิกไปด้วย เพื่อให้จอ kiosk บอกได้ว่าเป็นใครและไม่ผ่านเพราะอะไร
      throw new CheckInError(
        409,
        'CHECKIN_NOT_ALLOWED',
        preview.eligibility.reason ?? 'Check-in not allowed',
        [
          { field: 'memberName', reason: String(preview.member.fullName ?? '') },
          { field: 'memberCode', reason: String(preview.member.memberCode ?? '') },
        ],
      );
    }

    // จองโทเคนก่อนแบบ atomic — ถ้าสองคำขอเข้ามาพร้อมกันจะมีตัวเดียวที่จองได้
    const claimed = await this.repository.markUsed(stored.id);
    if (!claimed) {
      const duplicate = await this.resolveRecentCheckIn(payload.memberId);
      if (duplicate) return duplicate;
      throw new QrCodeError('QR_ALREADY_USED', 'QR นี้ถูกใช้ไปแล้ว');
    }

    try {
      const checkIn = await this.checkInService.checkIn({ memberId: payload.memberId, remark: 'QR code check-in' });
      return { ...checkIn, qr: { memberId: payload.memberId, used: true } };
    } catch (error) {
      // เช็คอินไม่สำเร็จ → คืนโทเคน ให้สแกนใหม่ได้ ไม่ต้องออก QR ใหม่
      await this.repository.release(stored.id);
      throw error;
    }
  }

  // หาเช็คอินล่าสุดของสมาชิก (ภายใน DUPLICATE_WINDOW_MS) เพื่อตอบกลับกรณีสแกนซ้ำ
  private async resolveRecentCheckIn(memberId: string) {
    const preview = await this.checkInService.preview(memberId);
    const now = Date.now();
    const record = preview.recentCheckIns.find((item) => Math.abs(now - new Date(item.checkedInAt).getTime()) <= DUPLICATE_WINDOW_MS);
    if (!record) return null;
    return { record, preview, qr: { memberId, used: true, duplicate: true } };
  }
}
