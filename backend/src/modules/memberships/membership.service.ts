import { MemberRepository } from '../members/member.repository.js';
import { PackageRepository } from '../packages/package.repository.js';
import { MembershipRepository } from './membership.repository.js';
import type { CreateMembershipInput, CreateMembershipRecord, MembershipListItem, MembershipListQuery, MembershipListResult } from './membership.types.js';
import { addDays, calculateRemainingDays, mapRowToMembership, type MembershipRow } from './membership.entity.js';

class ConflictError extends Error {
  statusCode = 409;
  code = 'ACTIVE_MEMBERSHIP_EXISTS';
  details = [] as Array<{ field: string; reason: string }>;

  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

class NotFoundError extends Error {
  statusCode = 404;
  code = 'NOT_FOUND';
  details = [] as Array<{ field: string; reason: string }>;

  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

function mapRow(row: MembershipRow): MembershipListItem {
  return mapRowToMembership(row);
}

export class MembershipService {
  constructor(
    private readonly repository = new MembershipRepository(),
    private readonly memberRepository = new MemberRepository(),
    private readonly packageRepository = new PackageRepository(),
  ) {}

  async ensureReady(): Promise<void> {
    await this.repository.ensureSchema();
  }

  async getMemberships(query: MembershipListQuery): Promise<MembershipListResult> {
    await this.repository.syncDerivedFields();
    return this.repository.findMany(query);
  }

  async getMembershipById(id: number): Promise<MembershipListItem | null> {
    await this.repository.syncDerivedFields();
    const row = await this.repository.findById(id);
    return row ? mapRow(row) : null;
  }

  async getCurrentMembership(memberId: string): Promise<MembershipListItem | null> {
    await this.repository.syncDerivedFields();
    const row = await this.repository.findCurrentByMemberId(memberId);
    return row ? mapRow(row) : null;
  }

  async createMembership(input: CreateMembershipInput): Promise<MembershipListItem> {
    const prepared = await this.buildRecord(input);
    const active = await this.repository.findActiveByMemberId(input.memberId);
    if (active) {
      throw new ConflictError('Member already has an active membership');
    }

    const row = await this.repository.create(prepared);
    return mapRow(row);
  }

  async updateMembership(id: number, input: CreateMembershipInput): Promise<MembershipListItem | null> {
    const existing = await this.repository.findById(id);
    if (!existing) return null;

    const prepared = await this.buildRecord(input);
    const active = await this.repository.findActiveByMemberId(input.memberId);
    if (active && active.id !== id) {
      throw new ConflictError('Member already has an active membership');
    }

    const row = await this.repository.update(id, prepared);
    return row ? mapRow(row) : null;
  }

  async deleteMembership(id: number): Promise<{ id: number; deleted: true } | null> {
    const deleted = await this.repository.softDelete(id);
    return deleted ? { id, deleted: true } : null;
  }

  private async buildRecord(input: CreateMembershipInput): Promise<CreateMembershipRecord> {
    const member = await this.memberRepository.findById(input.memberId);
    if (!member) throw new NotFoundError('Member not found');

    const pkg = await this.packageRepository.findById(input.packageId);
    if (!pkg) throw new NotFoundError('Package not found');

    const durationDays = Number((pkg as { duration_days?: number; durationDays?: number }).duration_days ?? (pkg as { duration_days?: number; durationDays?: number }).durationDays);
    const sessionLimit = (pkg as { session_limit?: number | null; sessionLimit?: number | null }).session_limit ?? (pkg as { session_limit?: number | null; sessionLimit?: number | null }).sessionLimit ?? null;

    const expireDate = addDays(input.startDate, durationDays);
    const remainingDays = calculateRemainingDays(expireDate);
    const remainingVisits = sessionLimit == null ? null : sessionLimit;
    const status = input.status ?? 'Active';

    const record: CreateMembershipRecord = {
      memberId: input.memberId,
      packageId: input.packageId,
      startDate: input.startDate,
      expireDate,
      status: status === 'Active' && remainingDays === 0 ? 'Expired' : status,
      remainingDays: status === 'Active' && remainingDays === 0 ? 0 : remainingDays,
      remainingVisits,
    };

    if (input.remark !== undefined) {
      record.remark = input.remark;
    }

    return record;
  }
}

export { ConflictError, NotFoundError };
