import type { RowDataPacket } from 'mysql2/promise';

import type { CreateMemberInput, MemberListItem } from './member.types.js';

export interface MemberRow extends RowDataPacket {
  id: string;
  member_code: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  gender: 'Male' | 'Female' | 'Other';
  birth_date: Date | string | null;
  branch: string;
  membership: string;
  start_date: Date | string;
  notes: string | null;
  avatar_url: string | null;
  status: 'Active' | 'Paused' | 'Expired' | 'Deleted';
  last_check_in: string | null;
  active_package_name?: string | null;
  fingerprint_count?: number | null;
  expired_at: Date | string | null;
  is_deleted: number | boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

function toDateOnly(value: Date | string | null): string {
  if (!value) return '';
  return value instanceof Date ? value.toISOString().slice(0, 10) : new Date(value).toISOString().slice(0, 10);
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function boolFromDb(value: number | boolean): boolean {
  return value === true || value === 1;
}

export function addMonths(dateOnly: string, months: number): string {
  const date = new Date(`${dateOnly}T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

export function getMembershipDurationMonths(membership: CreateMemberInput['membership']): number {
  switch (membership) {
    case 'Starter 3M':
      return 3;
    case 'Silver 6M':
      return 6;
    case 'Gold 12M':
    case 'Platinum 12M':
      return 12;
    default:
      // Real expiry comes from membership_packages assignment; keep a safe placeholder.
      return 12;
  }
}

export function deriveExpiredAt(startDate: string, membership: CreateMemberInput['membership']): string {
  return addMonths(startDate, getMembershipDurationMonths(membership));
}

export function generateMemberCode(year: number, sequence: number): string {
  return `MBR-${year}-${String(sequence).padStart(4, '0')}`;
}

export function getNextMemberCode(currentYear: number, latestCode?: string | null): string {
  if (!latestCode) {
    return generateMemberCode(currentYear, 1);
  }

  const match = latestCode.match(/^MBR-(\d{4})-(\d{4})$/);
  if (!match) {
    return generateMemberCode(currentYear, 1);
  }

  const codeYear = Number(match[1]);
  const sequence = Number(match[2]);
  if (codeYear !== currentYear) {
    return generateMemberCode(currentYear, 1);
  }

  return generateMemberCode(currentYear, sequence + 1);
}

export function mapRowToMember(row: MemberRow): MemberListItem {
  return {
    id: row.id,
    memberCode: row.member_code,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone ?? '',
    gender: row.gender,
    birthDate: toDateOnly(row.birth_date),
    branch: row.branch,
    membership: row.membership as MemberListItem['membership'],
    startDate: toDateOnly(row.start_date),
    notes: row.notes ?? '',
    avatarUrl: row.avatar_url ?? '',
    status: row.status,
    lastCheckIn: row.last_check_in ?? 'Never',
    packageName: row.active_package_name ?? null,
    fingerprintCount: Number(row.fingerprint_count ?? 0),
    hasFingerprint: Number(row.fingerprint_count ?? 0) > 0,
    expiredAt: row.expired_at ? toDateOnly(row.expired_at) : toDateOnly(row.start_date),
    isDeleted: boolFromDb(row.is_deleted),
    fullName: `${row.first_name} ${row.last_name}`.trim(),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}
