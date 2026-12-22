import { randomUUID } from 'node:crypto';

import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

import { mysqlPool } from '../../db/mysql.js';
import type { CreateMemberInput, MemberListQuery, MemberListResult } from './member.types.js';
import { deriveExpiredAt, generateMemberCode, getNextMemberCode, mapRowToMember, type MemberRow } from './member.entity.js';

const sortByColumnMap: Record<MemberListQuery['sortBy'], string> = {
  createdAt: 'm.created_at',
  fullName: "CONCAT(m.first_name, ' ', m.last_name)",
  memberCode: 'm.member_code',
};

interface CountRow extends RowDataPacket {
  total: number;
}

interface MemberCodeRow extends RowDataPacket {
  member_code: string;
}

export class MemberRepository {
  private async ensureTableEncoding(tableName: string): Promise<void> {
    const [rows] = await mysqlPool.query<Array<RowDataPacket & { TABLE_COLLATION: string | null }>>(
      `
      SELECT TABLE_COLLATION
      FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
      LIMIT 1
      `,
      [tableName],
    );

    const collation = rows[0]?.TABLE_COLLATION ?? null;
    if (collation?.toLowerCase().startsWith('utf8mb4')) {
      return;
    }

    await mysqlPool.query(`ALTER TABLE ${tableName} CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  }

  private async ensureColumn(columnName: string, definition: string): Promise<void> {
    const [rows] = await mysqlPool.query<Array<RowDataPacket & { count: number }>>(
      `
      SELECT COUNT(*) AS count
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'members'
        AND COLUMN_NAME = ?
      `,
      [columnName],
    );

    if ((rows[0]?.count ?? 0) > 0) {
      return;
    }

    await mysqlPool.query(`ALTER TABLE members ADD COLUMN ${columnName} ${definition}`);
  }

  private async ensureAvatarUrlLongText(): Promise<void> {
    const [rows] = await mysqlPool.query<Array<RowDataPacket & { DATA_TYPE?: string }>>(
      `
      SELECT DATA_TYPE
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'members'
        AND COLUMN_NAME = 'avatar_url'
      LIMIT 1
      `,
    );
    const dataType = String(rows[0]?.DATA_TYPE ?? '').toLowerCase();
    if (dataType && dataType !== 'longtext') {
      await mysqlPool.query(`ALTER TABLE members MODIFY COLUMN avatar_url LONGTEXT NULL`);
    }
  }

  async ensureSchema(): Promise<void> {
    await this.ensureTableEncoding('members');
    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS members (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        member_code VARCHAR(32) NOT NULL,
        first_name VARCHAR(100) NOT NULL,
        last_name VARCHAR(100) NOT NULL,
        phone VARCHAR(20) NULL,
        gender VARCHAR(16) NOT NULL,
        birth_date DATE NULL,
        branch VARCHAR(100) NOT NULL,
        membership VARCHAR(32) NOT NULL,
        membership_type VARCHAR(32) NULL,
        start_date DATE NOT NULL,
        notes TEXT NULL,
        avatar_url LONGTEXT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'Active',
        last_check_in VARCHAR(100) NOT NULL DEFAULT 'Never',
        expired_at DATE NOT NULL,
        is_deleted TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_members_member_code (member_code),
        KEY idx_members_status (status),
        KEY idx_members_created_at (created_at),
        KEY idx_members_name (first_name, last_name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    const [idColumnRows] = await mysqlPool.query<Array<RowDataPacket & { DATA_TYPE: string; EXTRA: string }>>(
      `
      SELECT DATA_TYPE, EXTRA
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'members'
        AND COLUMN_NAME = 'id'
      LIMIT 1
      `,
    );

    const idColumn = idColumnRows[0];
    const idDataType = idColumn?.DATA_TYPE?.toLowerCase() ?? '';
    const idExtra = idColumn?.EXTRA?.toLowerCase() ?? '';

    if (idDataType !== 'char' && idDataType !== 'varchar' && !idExtra.includes('auto_increment')) {
      await mysqlPool.query(`ALTER TABLE members MODIFY COLUMN id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT`);
    }

    await mysqlPool.query(`
      ALTER TABLE members
        MODIFY COLUMN phone VARCHAR(20) NULL,
        MODIFY COLUMN birth_date DATE NULL
    `);

    await this.ensureColumn('notes', 'TEXT NULL');
    await this.ensureColumn('avatar_url', 'LONGTEXT NULL');
    await this.ensureAvatarUrlLongText();
    await this.ensureColumn('branch', "VARCHAR(100) NULL");
    await this.ensureColumn('membership', "VARCHAR(32) NULL");
    await this.ensureColumn('start_date', 'DATE NULL');
    await this.ensureColumn('status', "VARCHAR(16) NOT NULL DEFAULT 'Active'");
    await this.ensureColumn('last_check_in', "VARCHAR(100) NOT NULL DEFAULT 'Never'");
    await this.ensureColumn('expired_at', 'DATE NULL');
    await this.ensureColumn('is_deleted', 'TINYINT(1) NOT NULL DEFAULT 0');
    await this.ensureColumn('created_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
    await this.ensureColumn('updated_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');

    await mysqlPool.query(`UPDATE members SET branch = 'Main Branch' WHERE branch IS NULL OR branch = ''`);
    await mysqlPool.query(`
      UPDATE members
      SET membership = CASE membership_type
        WHEN 'premium' THEN 'Silver 6M'
        WHEN 'vip' THEN 'Gold 12M'
        ELSE 'Starter 3M'
      END
      WHERE membership IS NULL OR membership = ''
    `);
    await mysqlPool.query(`UPDATE members SET start_date = DATE(created_at) WHERE start_date IS NULL`);
    await mysqlPool.query(`UPDATE members SET expired_at = start_date WHERE expired_at IS NULL`);
  }

  async findMany(query: MemberListQuery): Promise<MemberListResult> {
    const { whereSql, params } = buildWhereClause(query);
    const orderByColumn = sortByColumnMap[query.sortBy];
    const orderByDirection = query.sortOrder.toUpperCase();
    const offset = (query.page - 1) * query.limit;

    const [countRows] = await mysqlPool.query<CountRow[]>(
      `
      SELECT COUNT(*) AS total
      FROM members m
      ${whereSql}
      `,
      params,
    );

    const totalItems = countRows[0]?.total ?? 0;

    const [rows] = await mysqlPool.query<MemberRow[]>(
      `
      SELECT
        m.id,
        m.member_code,
        m.first_name,
        m.last_name,
        m.phone,
        m.gender,
        m.birth_date,
        m.branch,
        m.membership,
        m.start_date,
        m.notes,
        m.avatar_url,
        m.status,
        m.last_check_in,
        (SELECT p.package_name
           FROM member_memberships mm
           JOIN membership_packages p ON p.id = mm.package_id
          WHERE mm.member_id = m.id AND mm.status = 'Active'
          ORDER BY mm.id DESC LIMIT 1) AS active_package_name,
        (SELECT COUNT(*)
           FROM fingerprint_enrollments fe
          WHERE fe.member_id = m.id) AS fingerprint_count,
        m.expired_at,
        m.is_deleted,
        m.created_at,
        m.updated_at
      FROM members m
      ${whereSql}
      ORDER BY ${orderByColumn} ${orderByDirection}
      LIMIT ? OFFSET ?
      `,
      [...params, query.limit, offset],
    );

    const data = rows.map(mapRowToMember).filter((member) => !member.isDeleted);
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / query.limit);

    return {
      data,
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages,
        hasNext: query.page < totalPages,
        hasPrev: query.page > 1,
      },
    };
  }

  async findById(id: number | string): Promise<MemberRow | null> {
    const [rows] = await mysqlPool.query<MemberRow[]>(
      `
      SELECT
        m.id,
        m.member_code,
        m.first_name,
        m.last_name,
        m.phone,
        m.gender,
        m.birth_date,
        m.branch,
        m.membership,
        m.start_date,
        m.notes,
        m.avatar_url,
        m.status,
        m.last_check_in,
        (SELECT p.package_name
           FROM member_memberships mm
           JOIN membership_packages p ON p.id = mm.package_id
          WHERE mm.member_id = m.id AND mm.status = 'Active'
          ORDER BY mm.id DESC LIMIT 1) AS active_package_name,
        (SELECT COUNT(*)
           FROM fingerprint_enrollments fe
          WHERE fe.member_id = m.id) AS fingerprint_count,
        m.expired_at,
        m.is_deleted,
        m.created_at,
        m.updated_at
      FROM members m
      WHERE m.id = ? AND m.is_deleted = 0
      LIMIT 1
      `,
      [id],
    );

    return rows[0] ?? null;
  }

  async update(id: string, input: CreateMemberInput): Promise<MemberRow | null> {
    const expiredAt = deriveExpiredAt(input.startDate, input.membership);

    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      UPDATE members
      SET
        first_name = ?,
        last_name = ?,
        phone = ?,
        gender = ?,
        birth_date = ?,
        branch = ?,
        membership = ?,
        start_date = ?,
        notes = ?,
        avatar_url = ?,
        expired_at = ?
      WHERE id = ? AND is_deleted = 0
      `,
      [
        input.firstName,
        input.lastName,
        input.phone || null,
        input.gender,
        input.birthDate || null,
        input.branch,
        input.membership,
        input.startDate,
        input.notes ?? null,
        input.avatarUrl ?? null,
        expiredAt,
        id,
      ],
    );

    if (result.affectedRows === 0) {
      return null;
    }

    return this.findById(id);
  }

  async updateLastCheckIn(id: string, lastCheckIn: string): Promise<MemberRow | null> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      UPDATE members
      SET last_check_in = ?
      WHERE id = ? AND is_deleted = 0
      `,
      [lastCheckIn, id],
    );

    if (result.affectedRows === 0) {
      return null;
    }

    return this.findById(id);
  }

  async softDelete(id: string): Promise<MemberRow | null> {
    // findById filters out soft-deleted rows, so read the row BEFORE the update;
    // otherwise a successful delete would report "not found" to the caller.
    const existing = await this.findById(id);
    if (!existing) return null;
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `UPDATE members SET is_deleted = 1, status = 'Deleted', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND is_deleted = 0`,
      [id],
    );
    if (result.affectedRows === 0) return null;
    return { ...existing, is_deleted: 1, status: 'Deleted' };
  }

  async create(input: CreateMemberInput): Promise<MemberRow> {
    const memberId = randomUUID();
    const expiredAt = deriveExpiredAt(input.startDate, input.membership);
    const lastCheckIn = 'Never';

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const nextCode = await this.generateNextMemberCode();

      try {
        await mysqlPool.query<ResultSetHeader>(
          `
          INSERT INTO members (
            id,
            member_code,
            first_name,
            last_name,
            phone,
            gender,
            birth_date,
            branch,
            membership,
            start_date,
            notes,
            avatar_url,
            status,
            last_check_in,
            expired_at,
            is_deleted
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, 0)
          `,
          [
            memberId,
            nextCode,
            input.firstName,
            input.lastName,
            input.phone || null,
            input.gender,
            input.birthDate || null,
            input.branch,
            input.membership,
            input.startDate,
            input.notes ?? null,
            input.avatarUrl ?? null,
            lastCheckIn,
            expiredAt,
          ],
        );
        break;
      } catch (error) {
        const mysqlError = error as { code?: string; errno?: number; sqlMessage?: string };
        const isDuplicateMemberCode = mysqlError.code === 'ER_DUP_ENTRY' || mysqlError.errno === 1062;
        if (!isDuplicateMemberCode || attempt === 3) {
          throw error;
        }
      }
    }

    const [rows] = await mysqlPool.query<MemberRow[]>(
      `
      SELECT
        id,
        member_code,
        first_name,
        last_name,
        phone,
        gender,
        birth_date,
        branch,
        membership,
        start_date,
        notes,
        avatar_url,
        status,
        last_check_in,
        expired_at,
        is_deleted,
        created_at,
        updated_at
      FROM members
      WHERE id = ?
      LIMIT 1
      `,
      [memberId],
    );

    const row = rows[0];
    if (!row) {
      throw new Error('Created member could not be loaded from the database');
    }

    return row;
  }

  private async generateNextMemberCode(): Promise<string> {
    const currentYear = new Date().getFullYear();
    const prefix = `MBR-${currentYear}-`;
    const [rows] = await mysqlPool.query<MemberCodeRow[]>(
      `
      SELECT member_code
      FROM members
      WHERE member_code LIKE ?
      ORDER BY member_code DESC
      LIMIT 1
      `,
      [`${prefix}%`],
    );

    const latestCode = rows[0]?.member_code;
    if (!latestCode) {
      return generateMemberCode(currentYear, 1);
    }

    const match = latestCode.match(/^MBR-(\d{4})-(\d{4})$/);
    if (!match) {
      return generateMemberCode(currentYear, 1);
    }

    const sequence = Number(match[2]);
    return generateMemberCode(currentYear, sequence + 1);
  }
}

function buildWhereClause(query: MemberListQuery): { whereSql: string; params: Array<string | number> } {
  const where: string[] = ['m.is_deleted = 0'];
  const params: Array<string | number> = [];

  if (query.q) {
    where.push(`(
      m.member_code LIKE ? OR
      m.first_name LIKE ? OR
      m.last_name LIKE ? OR
      CONCAT(m.first_name, ' ', m.last_name) LIKE ? OR
      m.phone LIKE ? OR
      m.branch LIKE ? OR
      m.membership LIKE ?
    )`);
    const like = `%${query.q}%`;
    params.push(like, like, like, like, like, like, like);
  }

  if (query.status) {
    where.push('m.status = ?');
    params.push(query.status);
  }

  if (query.membership) {
    where.push('m.membership = ?');
    params.push(query.membership);
  }

  if (query.gender) {
    where.push('m.gender = ?');
    params.push(query.gender);
  }

  if (query.createdFrom) {
    where.push('DATE(m.created_at) >= ?');
    params.push(query.createdFrom);
  }

  if (query.createdTo) {
    where.push('DATE(m.created_at) <= ?');
    params.push(query.createdTo);
  }

  return {
    whereSql: `WHERE ${where.join(' AND ')}`,
    params,
  };
}
