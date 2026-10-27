import { MemberRepository } from './member.repository.js';
import { FingerprintRepository } from '../fingerprints/fingerprint.repository.js';
import { resetRichMenuForMember, releaseLineRegistrationForMember, type LineRichMenuReset } from '../line/line-user-link.service.js';
import type { CreateMemberInput, MemberListQuery, MemberListResult, CreateMemberResult } from './member.types.js';

function mapRowToMemberResult(row: {
  id: string;
  member_code: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  gender: CreateMemberResult['gender'];
  birth_date: Date | string | null;
  branch: string;
  membership: string;
  start_date: Date | string;
  notes: string | null;
  avatar_url: string | null;
  status: CreateMemberResult['status'];
  last_check_in: string | null;
  expired_at: Date | string | null;
  is_deleted: number | boolean;
  created_at: Date | string;
  updated_at: Date | string;
}): CreateMemberResult {
  return {
    id: row.id,
    memberCode: row.member_code,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone ?? '',
    gender: row.gender,
    birthDate: row.birth_date ? (typeof row.birth_date === 'string' ? row.birth_date : row.birth_date.toISOString().slice(0, 10)) : '',
    branch: row.branch,
    membership: row.membership as CreateMemberResult['membership'],
    startDate: typeof row.start_date === 'string' ? row.start_date : row.start_date.toISOString().slice(0, 10),
    notes: row.notes ?? '',
    avatarUrl: row.avatar_url ?? '',
    status: row.status,
    lastCheckIn: row.last_check_in ?? 'Never',
    expiredAt:
      row.expired_at == null
        ? typeof row.start_date === 'string'
          ? row.start_date
          : row.start_date.toISOString().slice(0, 10)
        : typeof row.expired_at === 'string'
          ? row.expired_at
          : row.expired_at.toISOString().slice(0, 10),
    isDeleted: Boolean(row.is_deleted),
    fullName: `${row.first_name} ${row.last_name}`.trim(),
    createdAt: typeof row.created_at === 'string' ? row.created_at : row.created_at.toISOString(),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : row.updated_at.toISOString(),
  };
}

export class MemberService {
  private schemaReady: Promise<void> | null = null;

  constructor(
    private readonly repository = new MemberRepository(),
    private readonly fingerprintRepository = new FingerprintRepository(),
  ) {}

  async ensureReady(): Promise<void> {
    if (!this.schemaReady) {
      this.schemaReady = this.repository.ensureSchema().catch((error) => {
        this.schemaReady = null;
        throw error;
      });
    }
    await this.schemaReady;
  }

  async getMembers(query: MemberListQuery): Promise<MemberListResult> {
    await this.ensureReady();
    return this.repository.findMany(query);
  }

  async getMemberById(id: string): Promise<CreateMemberResult | null> {
    await this.ensureReady();
    const row = await this.repository.findById(id);
    return row ? mapRowToMemberResult(row) : null;
  }

  async memberExists(id: string): Promise<boolean> {
    return (await this.getMemberById(id)) !== null;
  }

  async createMember(input: CreateMemberInput): Promise<CreateMemberResult> {
    await this.ensureReady();
    const row = await this.repository.create(input);
    return mapRowToMemberResult(row);
  }

  async updateMember(id: string, input: CreateMemberInput): Promise<CreateMemberResult | null> {
    await this.ensureReady();
    const row = await this.repository.update(id, input);
    return row ? mapRowToMemberResult(row) : null;
  }

  async deleteMember(id: string): Promise<{ member: CreateMemberResult; lineRichMenuReset: LineRichMenuReset; releasedLineRegistrations: number } | null> {
    await this.ensureReady();
    const row = await this.repository.softDelete(id);
    if (!row) return null;
    await this.fingerprintRepository.ensureSchema();
    await this.fingerprintRepository.deleteByMemberId(id);
    // สมาชิกถูกลบ -> คืน Rich Menu ของ LINE user นั้นกลับเป็นค่าเริ่มต้นของ OA
    const lineRichMenuReset = await resetRichMenuForMember(id, row.notes);
    // ปลดล็อกการลงทะเบียน LINE ของคนนี้ เพื่อให้สมัครใหม่ผ่าน LINE ได้
    const releasedLineRegistrations = await releaseLineRegistrationForMember(id, row.notes);
    return { member: mapRowToMemberResult(row), lineRichMenuReset, releasedLineRegistrations };
  }
}
