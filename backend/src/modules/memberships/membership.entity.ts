import type { RowDataPacket } from 'mysql2/promise';

import type { MembershipListItem, MembershipStatus } from './membership.types.js';

export interface MembershipRow extends RowDataPacket {
  id: number;
  member_id: string;
  package_id: number;
  member_code: string;
  first_name: string;
  last_name: string;
  phone: string;
  package_code: string;
  package_name: string;
  price: number;
  duration_days: number;
  session_limit: number | null;
  color: string;
  start_date: Date | string;
  expire_date: Date | string;
  status: MembershipStatus;
  remaining_days: number;
  remaining_visits: number | null;
  remark: string | null;
  is_deleted: number | boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function toIsoDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function toIsoDateTime(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function boolFromDb(value: number | boolean): boolean {
  return value === true || value === 1;
}

export function addDays(dateOnly: string, days: number): string {
  const date = new Date(`${dateOnly}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function calculateRemainingDays(expireDate: string, today = new Date()): number {
  const expiry = new Date(`${expireDate}T00:00:00.000Z`);
  const current = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const diff = Math.ceil((expiry.getTime() - current.getTime()) / 86400000);
  return Math.max(diff, 0);
}

export function mapRowToMembership(row: MembershipRow): MembershipListItem {
  return {
    id: row.id,
    memberId: row.member_id,
    packageId: row.package_id,
    member: {
      id: row.member_id,
      memberCode: row.member_code,
      fullName: `${row.first_name} ${row.last_name}`.trim(),
      phone: row.phone,
    },
    package: {
      id: row.package_id,
      packageCode: row.package_code,
      packageName: row.package_name,
      price: Number(row.price),
      durationDays: Number(row.duration_days),
      sessionLimit: row.session_limit == null ? null : Number(row.session_limit),
      isUnlimited: row.session_limit == null,
      color: row.color,
    },
    startDate: toIsoDate(row.start_date),
    expireDate: toIsoDate(row.expire_date),
    status: row.status,
    remainingDays: Number(row.remaining_days),
    remainingVisits: row.remaining_visits == null ? null : Number(row.remaining_visits),
    remark: row.remark ?? '',
    isDeleted: boolFromDb(row.is_deleted),
    createdAt: toIsoDateTime(row.created_at),
    updatedAt: toIsoDateTime(row.updated_at),
  };
}
