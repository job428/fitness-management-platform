import { SettingsService } from '../settings/settings.service.js';
import { MemberService } from '../members/member.service.js';
import { MembershipService } from '../memberships/membership.service.js';
import { PackageService } from '../packages/package.service.js';
import { QrCodeService } from '../qrcodes/qr-code.service.js';
import { appEvents, LINE_REGISTRATION_APPROVED, LINE_REGISTRATION_CREATED, LINE_REGISTRATION_REJECTED, LINE_REGISTRATION_REMOVED } from '../events/app-events.js';
import { LineRegistrationRepository, mapRegistration } from './line-registration.repository.js';
import type { LineRegistrationInput, RegistrationListItem } from './line-registration.types.js';

export class LineRegistrationError extends Error {
  constructor(public readonly code: string, message: string, public readonly statusCode = 400) { super(message); }
}

function membershipForPackage(durationDays: number): 'Starter 3M' | 'Silver 6M' | 'Gold 12M' | 'Platinum 12M' {
  if (durationDays <= 90) return 'Starter 3M';
  if (durationDays <= 200) return 'Silver 6M';
  return 'Gold 12M';
}

async function linkRichMenu(lineUserId: string, channelAccessToken: string, approvedRichMenuId: string): Promise<void> {
  if (!channelAccessToken || !approvedRichMenuId) return;
  const response = await fetch(`https://api.line.me/v2/bot/user/${encodeURIComponent(lineUserId)}/richmenu/${approvedRichMenuId}`, {
    method: 'POST', headers: { Authorization: `Bearer ${channelAccessToken}` },
  });
  if (!response.ok) throw new Error(`LINE rich menu update failed (${response.status})`);
}

export class LineRegistrationService {
  constructor(
    private readonly repository = new LineRegistrationRepository(),
    private readonly packageService = new PackageService(),
    private readonly memberService = new MemberService(),
    private readonly qrService = new QrCodeService(),
    private readonly settingsService = new SettingsService(),
    private readonly membershipService = new MembershipService(),
  ) {}

  async ensureReady(): Promise<void> { await this.packageService.ensureReady(); await this.repository.ensureSchema(); }

  async getConfig() {
    await this.ensureReady();
    const packages = await this.packageService.getPackages({ page: 1, limit: 100, sortBy: 'packageName', sortOrder: 'asc', status: 'Active' });
    const runtime = await this.settingsService.getRuntime();
    return {
      packages: packages.data,
      payment: { bankName: runtime.bankName, accountName: runtime.accountName, accountNumber: runtime.accountNumber, qrCodeUrl: runtime.qrCodeUrl },
      liffId: runtime.registerLiffId,
      checkinLiffId: runtime.checkinLiffId,
    };
  }

  async submit(input: LineRegistrationInput): Promise<RegistrationListItem> {
    await this.ensureReady();
    if (!/^U[0-9a-f]{32}$/i.test(input.lineUserId)) throw new LineRegistrationError('INVALID_LINE_USER_ID', 'LINE User ID ไม่ถูกต้อง');
    if (!input.firstName.trim() || !input.lastName.trim() || !input.phone.trim() || !input.slipDataUrl.startsWith('data:image/')) throw new LineRegistrationError('INVALID_REGISTRATION', 'กรุณากรอกข้อมูลและแนบรูปสลิปให้ครบ');
    if (input.avatarDataUrl && !input.avatarDataUrl.startsWith('data:image/')) throw new LineRegistrationError('INVALID_AVATAR', 'รูปสมาชิกไม่ถูกต้อง');
    if (input.slipDataUrl.length > 8_000_000) throw new LineRegistrationError('SLIP_TOO_LARGE', 'รูปสลิปมีขนาดใหญ่เกินไป');
    if (input.avatarDataUrl && input.avatarDataUrl.length > 8_000_000) throw new LineRegistrationError('AVATAR_TOO_LARGE', 'รูปสมาชิกมีขนาดใหญ่เกินไป');
    const packageId = Number(input.packageId);
    const selectedPackage = await this.packageService.getPackageById(packageId);
    if (!selectedPackage || selectedPackage.status !== 'Active') throw new LineRegistrationError('PACKAGE_NOT_FOUND', 'ไม่พบแพ็กเกจที่เลือก', 404);
    const latest = await this.repository.findLatestByLineUserId(input.lineUserId);
    if (latest?.status === 'Pending' || latest?.status === 'Approved') throw new LineRegistrationError('ALREADY_REGISTERED', latest.status === 'Pending' ? 'มีรายการรอตรวจสอบอยู่แล้ว' : 'LINE นี้ลงทะเบียนแล้ว');
    const id = await this.repository.create({ ...input, packageId: String(packageId) });
    const created = await this.repository.findById(String(id));
    if (!created) throw new Error('สร้างรายการลงทะเบียนไม่สำเร็จ');
    const mapped = mapRegistration(created);
    // SSE notification should stay small; admin UI refreshes pending list separately.
    appEvents.emit(LINE_REGISTRATION_CREATED, mapRegistration(created, { includeSlip: false }));
    return mapped;
  }

  async list(status?: string): Promise<RegistrationListItem[]> { await this.ensureReady(); return (await this.repository.list(status)).map((row) => mapRegistration(row)); }

  async approve(id: string): Promise<RegistrationListItem> {
    await this.ensureReady();
    const row = await this.repository.findById(id);
    if (!row) throw new LineRegistrationError('REGISTRATION_NOT_FOUND', 'ไม่พบรายการลงทะเบียน', 404);
    if (row.status !== 'Pending') throw new LineRegistrationError('REGISTRATION_ALREADY_REVIEWED', 'รายการนี้ถูกตรวจสอบแล้ว');
    const member = await this.memberService.createMember({ firstName: row.first_name, lastName: row.last_name, phone: row.phone, gender: row.gender, birthDate: row.birth_date ?? '', branch: row.branch, membership: membershipForPackage(Number(row.duration_days) || 30), startDate: new Date().toISOString().slice(0, 10), notes: `LINE User ID: ${row.line_user_id}; Package ID: ${row.package_id}`, avatarUrl: row.avatar_data_url ?? '' });
    await this.repository.approve(id, String(member.id));
    // ออกแพ็กเกจสมาชิกให้ทันทีจากแพ็กเกจที่ลูกค้าเลือกไว้ ไม่งั้นสแกน QR เช็คอินจะไม่ผ่าน
    let membershipWarning: string | undefined;
    try {
      await this.membershipService.createMembership({
        memberId: String(member.id),
        packageId: Number(row.package_id),
        startDate: new Date().toISOString().slice(0, 10),
        remark: `จาก LINE registration #${row.id}`,
      });
    } catch (error) {
      console.error('สร้างแพ็กเกจสมาชิกอัตโนมัติไม่สำเร็จ', error);
      membershipWarning = 'อนุมัติสมาชิกแล้ว แต่สร้างแพ็กเกจอัตโนมัติไม่สำเร็จ — กรุณาเพิ่มแพ็กเกจที่หน้าสมาชิก';
    }
    try { const runtime = await this.settingsService.getRuntime(); await linkRichMenu(row.line_user_id, runtime.lineChannelAccessToken, runtime.approvedRichMenuId); } catch (error) { console.error(error); }
    const updated = await this.repository.findById(id);
    if (!updated) throw new Error('อ่านรายการหลังอนุมัติไม่สำเร็จ');
    const approved = mapRegistration(updated, { includeSlip: false });
    appEvents.emit(LINE_REGISTRATION_APPROVED, approved);
    return membershipWarning ? { ...approved, membershipWarning } : approved;
  }

  async reject(id: string, reason: string): Promise<RegistrationListItem> {
    await this.ensureReady(); await this.repository.reject(id, reason.trim() || 'สลิปไม่ผ่านการตรวจสอบ');
    const updated = await this.repository.findById(id); if (!updated) throw new LineRegistrationError('REGISTRATION_NOT_FOUND', 'ไม่พบรายการลงทะเบียน', 404);
    const rejected = mapRegistration(updated, { includeSlip: false });
    appEvents.emit(LINE_REGISTRATION_REJECTED, rejected);
    return rejected;
  }

  async remove(id: string): Promise<{ id: string }> {
    await this.ensureReady();
    const row = await this.repository.findById(id);
    if (!row) throw new LineRegistrationError('REGISTRATION_NOT_FOUND', 'ไม่พบรายการลงทะเบียน', 404);
    if (row.status === 'Approved' && row.member_id) {
      throw new LineRegistrationError('REGISTRATION_APPROVED', 'รายการนี้อนุมัติเป็นสมาชิกแล้ว ลบไม่ได้ — ให้ลบที่หน้าสมาชิกแทน', 409);
    }
    await this.repository.remove(id);
    appEvents.emit(LINE_REGISTRATION_REMOVED, { id });
    return { id };
  }

  async issueQr(lineUserId: string) {
    await this.ensureReady(); const row = await this.repository.findLatestByLineUserId(lineUserId);
    if (!row || row.status !== 'Approved' || !row.member_id) throw new LineRegistrationError('NOT_APPROVED', 'ยังไม่มีสมาชิกที่ยืนยันการชำระเงินแล้ว', 403);
    return this.qrService.issue(String(row.member_id));
  }
}
