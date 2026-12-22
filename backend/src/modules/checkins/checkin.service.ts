import { MemberRepository } from '../members/member.repository.js';
import { MemberService } from '../members/member.service.js';
import { MembershipRepository } from '../memberships/membership.repository.js';
import { MembershipService } from '../memberships/membership.service.js';
import { CheckInRepository } from './checkin.repository.js';
import type {
  CheckInCurrentMembershipSummary,
  CheckInEligibility,
  CheckInMemberSummary,
  CheckInPreviewResult,
  CheckInRecord,
  CreateCheckInInput,
} from './checkin.types.js';

export class CheckInError extends Error {
  statusCode: number;
  code: string;
  details: Array<{ field: string; reason: string }>;

  constructor(statusCode: number, code: string, message: string, details: Array<{ field: string; reason: string }> = []) {
    super(message);
    this.name = 'CheckInError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function formatDateTime(date: Date): string {
  return new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function bangkokDateKey(value: Date | string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(typeof value === 'string' ? new Date(value) : value);
}

function isSameBangkokDay(left: Date | string, right: Date | string): boolean {
  return bangkokDateKey(left) === bangkokDateKey(right);
}

// เวลาเช็คอินต้องเป็นเวลาไทย (Asia/Bangkok) — ก่อนหน้านี้ใช้ UTC ทำให้หน้าจอโชว์ช้ากว่า 7 ชั่วโมง
function bangkokDateTime(value: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(value);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

function mapMemberSummary(member: Awaited<ReturnType<MemberService['getMemberById']>>): CheckInMemberSummary | null {
  if (!member) return null;
  return {
    id: member.id,
    memberCode: member.memberCode,
    fullName: member.fullName,
    phone: member.phone,
    branch: member.branch,
    status: member.status,
    lastCheckIn: member.lastCheckIn,
    membership: member.membership,
    avatarUrl: member.avatarUrl,
  };
}

function mapCurrentMembership(item: Awaited<ReturnType<MembershipService['getCurrentMembership']>>): CheckInCurrentMembershipSummary | null {
  if (!item) return null;
  return {
    id: item.id,
    memberId: item.memberId,
    packageId: item.packageId,
    package: {
      id: item.package.id,
      packageCode: item.package.packageCode,
      packageName: item.package.packageName,
      price: item.package.price,
      durationDays: item.package.durationDays,
      sessionLimit: item.package.sessionLimit,
      isUnlimited: item.package.isUnlimited,
      color: item.package.color,
    },
    startDate: item.startDate,
    expireDate: item.expireDate,
    status: item.status,
    remainingDays: item.remainingDays,
    remainingVisits: item.remainingVisits,
    remark: item.remark,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export class CheckInService {
  constructor(
    private readonly checkInRepository = new CheckInRepository(),
    private readonly memberRepository = new MemberRepository(),
    private readonly memberService = new MemberService(),
    private readonly membershipRepository = new MembershipRepository(),
    private readonly membershipService = new MembershipService(),
  ) {}

  async ensureReady(): Promise<void> {
    await this.checkInRepository.ensureSchema();
  }

  async preview(memberId: string): Promise<CheckInPreviewResult> {
    const todayKey = bangkokDateKey(new Date());
    const [member, currentMembership, recentCheckIns, alreadyCheckedInToday] = await Promise.all([
      this.memberService.getMemberById(memberId),
      this.membershipService.getCurrentMembership(memberId),
      this.checkInRepository.findRecentByMemberId(memberId, 5),
      this.checkInRepository.hasCheckInOnBangkokDay(memberId, todayKey),
    ]);

    if (!member) {
      throw new CheckInError(404, 'MEMBER_NOT_FOUND', 'Member not found');
    }

    const eligibility = this.evaluateEligibility(member, currentMembership, alreadyCheckedInToday);

    return {
      member: mapMemberSummary(member)!,
      currentMembership: mapCurrentMembership(currentMembership),
      eligibility,
      recentCheckIns,
    };
  }

  async checkIn(input: CreateCheckInInput): Promise<{ record: CheckInRecord; preview: CheckInPreviewResult }> {
    const todayKey = bangkokDateKey(new Date());
    const alreadyCheckedInToday = await this.checkInRepository.hasCheckInOnBangkokDay(input.memberId, todayKey);
    const preview = await this.preview(input.memberId);

    if (!preview.eligibility.canCheckIn) {
      throw new CheckInError(409, 'CHECKIN_NOT_ALLOWED', preview.eligibility.reason ?? 'ไม่สามารถเช็กอินได้');
    }

    const checkedInAt = bangkokDateTime();
    const membership = preview.currentMembership;
    let remainingVisitsAfter = membership?.remainingVisits ?? null;

    // นับเป็นวันใช้งาน: สแกนวันแรกของวันนั้นหัก 1 วัน, สแกนซ้ำวันเดียวกันไม่หักซ้ำ
    if (membership && membership.remainingVisits != null && !alreadyCheckedInToday) {
      remainingVisitsAfter = Math.max(membership.remainingVisits - 1, 0);
      await this.membershipRepository.updateRemainingVisits(membership.id, remainingVisitsAfter);
    }

    await this.memberRepository.updateLastCheckIn(input.memberId, checkedInAt);

    const record = await this.checkInRepository.create({
      memberId: preview.member.id,
      membershipId: membership?.id ?? null,
      memberCode: preview.member.memberCode,
      memberName: preview.member.fullName,
      phone: preview.member.phone,
      branch: preview.member.branch,
      packageCode: membership?.package.packageCode ?? null,
      packageName: membership?.package.packageName ?? null,
      checkedInAt,
      status: 'CheckedIn',
      remainingVisitsAfter,
      ...(input.remark ? { remark: input.remark } : {}),
    });

    const updatedPreview = await this.preview(input.memberId);
    return {
      record,
      preview: updatedPreview,
    };
  }

  async list(memberId: string | undefined, page: number, limit: number) {
    return this.checkInRepository.findMany({
      ...(memberId ? { memberId } : {}),
      page,
      limit,
    });
  }

  private evaluateEligibility(
    member: NonNullable<Awaited<ReturnType<MemberService['getMemberById']>>>,
    currentMembership: Awaited<ReturnType<MembershipService['getCurrentMembership']>>,
    alreadyCheckedInToday: boolean,
  ): CheckInEligibility {
    if (member.status === 'Deleted') {
      return { canCheckIn: false, reason: 'สมาชิกถูกลบออกจากระบบ', remainingVisitsAfter: null };
    }

    if (member.status === 'Paused') {
      return { canCheckIn: false, reason: 'สมาชิกถูกพักการใช้งาน', remainingVisitsAfter: null };
    }

    if (!currentMembership) {
      return { canCheckIn: false, reason: 'ไม่พบแพ็กเกจสมาชิกที่ใช้งานอยู่', remainingVisitsAfter: null };
    }

    if (currentMembership.status !== 'Active') {
      return { canCheckIn: false, reason: 'แพ็กเกจสมาชิกไม่ได้เปิดใช้งาน', remainingVisitsAfter: null };
    }

    const expireDate = new Date(`${currentMembership.expireDate}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (expireDate < today) {
      return { canCheckIn: false, reason: 'แพ็กเกจสมาชิกหมดอายุแล้ว', remainingVisitsAfter: null };
    }

    const remainingVisits = currentMembership.remainingVisits;
    if (remainingVisits != null && remainingVisits <= 0 && !alreadyCheckedInToday) {
      return {
        canCheckIn: false,
        reason: 'ใช้ครบจำนวนวันใช้งานของแพ็กเกจแล้ว',
        remainingVisitsAfter: 0,
      };
    }

    const remainingVisitsAfter =
      remainingVisits == null
        ? null
        : alreadyCheckedInToday
          ? remainingVisits
          : Math.max(remainingVisits - 1, 0);

    return {
      canCheckIn: true,
      reason: null,
      remainingVisitsAfter,
    };
  }
}

