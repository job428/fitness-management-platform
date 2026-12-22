import type { RowDataPacket } from 'mysql2/promise';

import type { CreatePackageInput, PackageListItem } from './package.types.js';

export interface PackageRow extends RowDataPacket {
  id: number;
  package_code: string;
  package_name: string;
  price: number;
  duration_days: number;
  session_limit: number | null;
  color: string;
  description: string | null;
  status: 'Active' | 'Inactive';
  is_deleted: number | boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function boolFromDb(value: number | boolean): boolean {
  return value === true || value === 1;
}

export function mapRowToPackage(row: PackageRow): PackageListItem {
  return {
    id: row.id,
    packageCode: row.package_code,
    packageName: row.package_name,
    price: Number(row.price),
    durationDays: Number(row.duration_days),
    sessionLimit: row.session_limit == null ? null : Number(row.session_limit),
    isUnlimited: row.session_limit == null,
    color: row.color,
    description: row.description ?? '',
    status: row.status,
    isDeleted: boolFromDb(row.is_deleted),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export function mapPackageInputToInsertValues(input: CreatePackageInput): Array<string | number | null> {
  return [
    input.packageCode ?? '',
    input.packageName,
    input.price,
    input.durationDays,
    input.sessionLimit,
    input.color,
    input.description ?? null,
    input.status,
  ];
}
