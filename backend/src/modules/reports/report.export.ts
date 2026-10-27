import type { RowDataPacket } from 'mysql2/promise';

import { mysqlPool } from '../../db/mysql.js';
import type { DateRange, ExportType } from './report.types.js';

interface ExportRow extends RowDataPacket {
  [key: string]: unknown;
}

const pad = (value: number): string => `${value}`.padStart(2, '0');

const asText = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    const date = `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
    const time = `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`;
    return time === '00:00:00' ? date : `${date} ${time}`;
  }
  return String(value);
};

const escapeCsv = (value: unknown): string => {
  const text = asText(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
};

const toCsv = (headers: string[], rows: unknown[][]): string =>
  [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');

async function queryCheckIns(range: DateRange): Promise<ExportRow[]> {
  const [rows] = await mysqlPool.query<ExportRow[]>(
    `SELECT DATE_FORMAT(checked_in_at, '%Y-%m-%d') AS วันที่,
            DATE_FORMAT(checked_in_at, '%H:%i') AS เวลา,
            member_code AS รหัสสมาชิก,
            member_name AS ชื่อสมาชิก,
            phone AS เบอร์โทร,
            branch AS สาขา,
            package_name AS แพ็กเกจ,
            status AS สถานะ
       FROM check_ins
      WHERE DATE(checked_in_at) BETWEEN ? AND ?
      ORDER BY checked_in_at ASC`,
    [range.from, range.to],
  );
  return rows;
}

async function queryMembers(range: DateRange): Promise<ExportRow[]> {
  const [rows] = await mysqlPool.query<ExportRow[]>(
    `SELECT m.member_code AS รหัสสมาชิก,
            CONCAT_WS(' ', m.first_name, m.last_name) AS ชื่อสมาชิก,
            m.phone AS เบอร์โทร,
            m.email AS อีเมล,
            m.status AS สถานะสมาชิก,
            m.branch AS สาขา,
            COALESCE(p.package_name, m.membership) AS แพ็กเกจ,
            mm.start_date AS วันที่เริ่ม,
            mm.expire_date AS วันหมดอายุ,
            DATE_FORMAT(m.created_at, '%Y-%m-%d') AS วันที่สมัคร
       FROM members m
       LEFT JOIN member_memberships mm
         ON mm.member_id = m.id AND mm.is_deleted = 0
       LEFT JOIN membership_packages p ON p.id = mm.package_id
      WHERE m.is_deleted = 0 AND DATE(m.created_at) BETWEEN ? AND ?
      ORDER BY m.created_at ASC`,
    [range.from, range.to],
  );
  return rows;
}

async function queryRevenue(range: DateRange): Promise<ExportRow[]> {
  const [rows] = await mysqlPool.query<ExportRow[]>(
    `SELECT DATE_FORMAT(mm.created_at, '%Y-%m-%d') AS วันที่ขาย,
            m.member_code AS รหัสสมาชิก,
            CONCAT_WS(' ', m.first_name, m.last_name) AS ชื่อสมาชิก,
            p.package_name AS แพ็กเกจ,
            p.price AS ราคา,
            mm.start_date AS วันที่เริ่ม,
            mm.expire_date AS วันหมดอายุ,
            mm.status AS สถานะ
       FROM member_memberships mm
       JOIN members m ON m.id = mm.member_id
       JOIN membership_packages p ON p.id = mm.package_id
      WHERE mm.is_deleted = 0 AND DATE(mm.created_at) BETWEEN ? AND ?
      ORDER BY mm.created_at ASC`,
    [range.from, range.to],
  );
  return rows;
}

export async function buildExportCsv(type: ExportType, range: DateRange): Promise<string> {
  if (type === 'checkins') {
    const rows = await queryCheckIns(range);
    const headers = ['วันที่', 'เวลา', 'รหัสสมาชิก', 'ชื่อสมาชิก', 'เบอร์โทร', 'สาขา', 'แพ็กเกจ', 'สถานะ'];
    return toCsv(
      headers,
      rows.map((row) => headers.map((header) => row[header])),
    );
  }

  if (type === 'members') {
    const rows = await queryMembers(range);
    const headers = [
      'รหัสสมาชิก',
      'ชื่อสมาชิก',
      'เบอร์โทร',
      'อีเมล',
      'สถานะสมาชิก',
      'สาขา',
      'แพ็กเกจ',
      'วันที่เริ่ม',
      'วันหมดอายุ',
      'วันที่สมัคร',
    ];
    return toCsv(
      headers,
      rows.map((row) => headers.map((header) => row[header])),
    );
  }

  const rows = await queryRevenue(range);
  const headers = ['วันที่ขาย', 'รหัสสมาชิก', 'ชื่อสมาชิก', 'แพ็กเกจ', 'ราคา', 'วันที่เริ่ม', 'วันหมดอายุ', 'สถานะ'];
  return toCsv(
    headers,
    rows.map((row) => headers.map((header) => row[header])),
  );
}
