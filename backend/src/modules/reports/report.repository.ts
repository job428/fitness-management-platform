import type { RowDataPacket } from 'mysql2/promise';

import { mysqlPool } from '../../db/mysql.js';
import type {
  BranchBreakdown,
  DailyPoint,
  DateRange,
  ExpiringMembership,
  HourPoint,
  PackageBreakdown,
  ReportOverview,
  ReportSummary,
} from './report.types.js';

interface ScalarRow extends RowDataPacket {
  value: number | string | null;
}

interface DailyRow extends RowDataPacket {
  day: string;
  value: number | string;
}

interface PackageRow extends RowDataPacket {
  package_id: number | null;
  package_name: string | null;
  total: number | string;
  revenue: number | string;
}

interface BranchRow extends RowDataPacket {
  branch: string | null;
  total: number | string;
}

interface HourRow extends RowDataPacket {
  hour: number;
  total: number | string;
}

interface ExpiringRow extends RowDataPacket {
  membership_id: number;
  member_id: string;
  member_code: string | null;
  member_name: string | null;
  package_name: string | null;
  expire_date: string;
  days_left: number;
}

const toNumber = (value: number | string | null | undefined): number => {
  if (value === null || value === undefined) return 0;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toIsoDay = (value: string | Date): string => {
  if (typeof value === 'string') return value.slice(0, 10);
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, '0');
  const day = `${value.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
};

function buildDayList(range: DateRange): string[] {
  const days: string[] = [];
  const cursor = new Date(`${range.from}T00:00:00Z`);
  const end = new Date(`${range.to}T00:00:00Z`);
  while (cursor.getTime() <= end.getTime()) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export class ReportRepository {
  async getSummary(range: DateRange): Promise<ReportSummary> {
    const [rows] = await mysqlPool.query<ScalarRow[]>(
      `SELECT
         (SELECT COUNT(*) FROM check_ins WHERE DATE(checked_in_at) BETWEEN ? AND ?) AS checkIns,
         (SELECT COUNT(DISTINCT member_id) FROM check_ins WHERE DATE(checked_in_at) BETWEEN ? AND ?) AS uniqueMembers,
         (SELECT COUNT(*) FROM members WHERE is_deleted = 0 AND DATE(created_at) BETWEEN ? AND ?) AS newMembers,
         (SELECT COALESCE(SUM(p.price), 0)
            FROM member_memberships mm
            JOIN membership_packages p ON p.id = mm.package_id
           WHERE mm.is_deleted = 0 AND DATE(mm.created_at) BETWEEN ? AND ?) AS revenue,
         (SELECT COUNT(*) FROM member_memberships WHERE is_deleted = 0 AND status = 'Active' AND expire_date >= CURDATE()) AS activeMemberships,
         (SELECT COUNT(*) FROM member_memberships
           WHERE is_deleted = 0 AND status = 'Active' AND expire_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 7 DAY)) AS expiringSoon`,
      [range.from, range.to, range.from, range.to, range.from, range.to, range.from, range.to],
    );

    const row = rows[0] as unknown as Record<string, number | string | null> | undefined;
    return {
      checkIns: toNumber(row?.checkIns),
      uniqueMembers: toNumber(row?.uniqueMembers),
      newMembers: toNumber(row?.newMembers),
      revenue: toNumber(row?.revenue),
      activeMemberships: toNumber(row?.activeMemberships),
      expiringSoon: toNumber(row?.expiringSoon),
    };
  }

  async getDaily(range: DateRange): Promise<DailyPoint[]> {
    const checkInRows = await mysqlPool.query<DailyRow[]>(
      `SELECT DATE(checked_in_at) AS day, COUNT(*) AS value
         FROM check_ins
        WHERE DATE(checked_in_at) BETWEEN ? AND ?
        GROUP BY DATE(checked_in_at)`,
      [range.from, range.to],
    );
    const memberRows = await mysqlPool.query<DailyRow[]>(
      `SELECT DATE(created_at) AS day, COUNT(*) AS value
         FROM members
        WHERE is_deleted = 0 AND DATE(created_at) BETWEEN ? AND ?
        GROUP BY DATE(created_at)`,
      [range.from, range.to],
    );
    const revenueRows = await mysqlPool.query<DailyRow[]>(
      `SELECT DATE(mm.created_at) AS day, COALESCE(SUM(p.price), 0) AS value
         FROM member_memberships mm
         JOIN membership_packages p ON p.id = mm.package_id
        WHERE mm.is_deleted = 0 AND DATE(mm.created_at) BETWEEN ? AND ?
        GROUP BY DATE(mm.created_at)`,
      [range.from, range.to],
    );

    const checkIns = new Map<string, number>();
    const newMembers = new Map<string, number>();
    const revenue = new Map<string, number>();

    for (const row of checkInRows[0]) checkIns.set(toIsoDay(row.day), toNumber(row.value));
    for (const row of memberRows[0]) newMembers.set(toIsoDay(row.day), toNumber(row.value));
    for (const row of revenueRows[0]) revenue.set(toIsoDay(row.day), toNumber(row.value));

    return buildDayList(range).map((date) => ({
      date,
      checkIns: checkIns.get(date) ?? 0,
      newMembers: newMembers.get(date) ?? 0,
      revenue: revenue.get(date) ?? 0,
    }));
  }

  async getPackages(range: DateRange): Promise<PackageBreakdown[]> {
    const [rows] = await mysqlPool.query<PackageRow[]>(
      `SELECT p.id AS package_id, p.package_name, COUNT(*) AS total, COALESCE(SUM(p.price), 0) AS revenue
         FROM member_memberships mm
         JOIN membership_packages p ON p.id = mm.package_id
        WHERE mm.is_deleted = 0 AND DATE(mm.created_at) BETWEEN ? AND ?
        GROUP BY p.id, p.package_name
        ORDER BY total DESC`,
      [range.from, range.to],
    );

    return rows.map((row) => ({
      packageId: row.package_id ?? null,
      packageName: row.package_name ?? 'ไม่ระบุแพ็กเกจ',
      count: toNumber(row.total),
      revenue: toNumber(row.revenue),
    }));
  }

  async getBranches(range: DateRange): Promise<BranchBreakdown[]> {
    const [rows] = await mysqlPool.query<BranchRow[]>(
      `SELECT NULLIF(TRIM(branch), '') AS branch, COUNT(*) AS total
         FROM check_ins
        WHERE DATE(checked_in_at) BETWEEN ? AND ?
        GROUP BY NULLIF(TRIM(branch), '')
        ORDER BY total DESC`,
      [range.from, range.to],
    );

    return rows.map((row) => ({
      branch: row.branch ?? 'ไม่ระบุสาขา',
      checkIns: toNumber(row.total),
    }));
  }

  async getPeakHours(range: DateRange): Promise<HourPoint[]> {
    const [rows] = await mysqlPool.query<HourRow[]>(
      `SELECT HOUR(checked_in_at) AS hour, COUNT(*) AS total
         FROM check_ins
        WHERE DATE(checked_in_at) BETWEEN ? AND ?
        GROUP BY HOUR(checked_in_at)
        ORDER BY hour`,
      [range.from, range.to],
    );

    const counts = new Map<number, number>();
    for (const row of rows) counts.set(Number(row.hour), toNumber(row.total));

    return Array.from({ length: 24 }, (_, hour) => ({ hour, checkIns: counts.get(hour) ?? 0 }));
  }

  async getExpiring(limitDays = 14, limit = 12): Promise<ExpiringMembership[]> {
    const [rows] = await mysqlPool.query<ExpiringRow[]>(
      `SELECT mm.id AS membership_id,
              mm.member_id,
              m.member_code,
              CONCAT_WS(' ', m.first_name, m.last_name) AS member_name,
              p.package_name,
              mm.expire_date,
              DATEDIFF(mm.expire_date, CURDATE()) AS days_left
         FROM member_memberships mm
         JOIN members m ON m.id = mm.member_id
         LEFT JOIN membership_packages p ON p.id = mm.package_id
        WHERE mm.is_deleted = 0
          AND m.is_deleted = 0
          AND mm.status = 'Active'
          AND mm.expire_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL ? DAY)
        ORDER BY mm.expire_date ASC
        LIMIT ?`,
      [limitDays, limit],
    );

    return rows.map((row) => ({
      membershipId: row.membership_id,
      memberId: row.member_id,
      memberCode: row.member_code ?? '',
      memberName: row.member_name?.trim() || 'ไม่ระบุชื่อ',
      packageName: row.package_name ?? 'ไม่ระบุแพ็กเกจ',
      expireDate: toIsoDay(row.expire_date),
      daysLeft: Number(row.days_left),
    }));
  }

  async getOverview(range: DateRange): Promise<ReportOverview> {
    const [summary, daily, packages, branches, peakHours, expiring] = await Promise.all([
      this.getSummary(range),
      this.getDaily(range),
      this.getPackages(range),
      this.getBranches(range),
      this.getPeakHours(range),
      this.getExpiring(),
    ]);

    return { range, summary, daily, packages, branches, peakHours, expiring };
  }
}
