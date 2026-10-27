import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

import { mysqlPool } from '../../db/mysql.js';
import type { FingerprintEnrollmentRecord } from './fingerprint.types.js';

interface FingerprintEnrollmentRow extends RowDataPacket {
  id: number;
  member_id: string;
  member_code: string;
  member_name: string;
  finger_name: string;
  template_token: string;
  template_hash: string;
  template_data: string | null;
  quality_score: number;
  provider: string;
  captured_at: Date | string;
  enrolled_at: Date | string;
  updated_at: Date | string;
}

function mapRow(row: FingerprintEnrollmentRow): FingerprintEnrollmentRecord {
  return {
    id: row.id,
    memberId: row.member_id,
    memberCode: row.member_code,
    memberName: row.member_name,
    fingerName: row.finger_name,
    templateToken: row.template_token,
    templateHash: row.template_hash,
    templateData: row.template_data,
    qualityScore: row.quality_score,
    provider: row.provider,
    capturedAt: typeof row.captured_at === 'string' ? row.captured_at : row.captured_at.toISOString(),
    enrolledAt: typeof row.enrolled_at === 'string' ? row.enrolled_at : row.enrolled_at.toISOString(),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : row.updated_at.toISOString(),
  };
}

const selectColumns = `
  id, member_id, member_code, member_name, finger_name, template_token,
  template_hash, template_data, quality_score, provider, captured_at,
  enrolled_at, updated_at
`;

export class FingerprintRepository {
  async ensureSchema(): Promise<void> {
    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS fingerprint_enrollments (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        member_id VARCHAR(64) NOT NULL,
        member_code VARCHAR(32) NOT NULL,
        member_name VARCHAR(255) NOT NULL,
        finger_name VARCHAR(64) NOT NULL,
        template_token VARCHAR(128) NOT NULL,
        template_hash CHAR(64) NOT NULL,
        template_data LONGTEXT NULL,
        quality_score TINYINT UNSIGNED NOT NULL,
        provider VARCHAR(64) NOT NULL,
        captured_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        enrolled_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_fingerprint_member_finger (member_id, finger_name),
        UNIQUE KEY uq_fingerprint_member_template (member_id, template_hash),
        KEY idx_fingerprint_member_id (member_id),
        KEY idx_fingerprint_member_code (member_code)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    try {
      await mysqlPool.query('ALTER TABLE fingerprint_enrollments ADD COLUMN template_data LONGTEXT NULL AFTER template_hash');
    } catch (error) {
      const code = (error as { code?: string | number }).code;
      if (code !== 'ER_DUP_FIELDNAME' && code !== 1060 && !String(error).includes('Duplicate column')) throw error;
    }
  }

  async findMany(memberId?: string): Promise<FingerprintEnrollmentRecord[]> {
    const params: Array<string> = [];
    const whereSql = memberId ? 'WHERE member_id = ?' : '';
    if (memberId) params.push(memberId);
    const [rows] = await mysqlPool.query<FingerprintEnrollmentRow[]>(`SELECT ${selectColumns} FROM fingerprint_enrollments ${whereSql} ORDER BY enrolled_at DESC, id DESC`, params);
    return rows.map(mapRow);
  }

  async findById(id: number): Promise<FingerprintEnrollmentRecord | null> {
    const [rows] = await mysqlPool.query<FingerprintEnrollmentRow[]>(`SELECT ${selectColumns} FROM fingerprint_enrollments WHERE id = ? LIMIT 1`, [id]);
    return rows[0] ? mapRow(rows[0]) : null;
  }

  async findByMemberAndFinger(memberId: string, fingerName: string): Promise<FingerprintEnrollmentRecord | null> {
    const [rows] = await mysqlPool.query<FingerprintEnrollmentRow[]>(`SELECT ${selectColumns} FROM fingerprint_enrollments WHERE member_id = ? AND finger_name = ? LIMIT 1`, [memberId, fingerName]);
    return rows[0] ? mapRow(rows[0]) : null;
  }

  async findByTemplateHash(memberId: string, templateHash: string): Promise<FingerprintEnrollmentRecord | null> {
    const [rows] = await mysqlPool.query<FingerprintEnrollmentRow[]>(`SELECT ${selectColumns} FROM fingerprint_enrollments WHERE member_id = ? AND template_hash = ? LIMIT 1`, [memberId, templateHash]);
    return rows[0] ? mapRow(rows[0]) : null;
  }

  async findByTemplateData(templateData: string): Promise<FingerprintEnrollmentRecord | null> {
    const [rows] = await mysqlPool.query<FingerprintEnrollmentRow[]>(
      `SELECT ${selectColumns} FROM fingerprint_enrollments WHERE template_data = ? LIMIT 1`,
      [templateData],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }

  async create(record: Omit<FingerprintEnrollmentRecord, 'id' | 'enrolledAt' | 'updatedAt'>): Promise<FingerprintEnrollmentRecord> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `INSERT INTO fingerprint_enrollments (member_id, member_code, member_name, finger_name, template_token, template_hash, template_data, quality_score, provider, captured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [record.memberId, record.memberCode, record.memberName, record.fingerName, record.templateToken, record.templateHash, record.templateData, record.qualityScore, record.provider, record.capturedAt ? new Date(record.capturedAt) : new Date()],
    );
    const created = await this.findById(Number(result.insertId));
    if (!created) throw new Error('Failed to read created fingerprint enrollment record');
    return created;
  }

  async deleteByMemberId(memberId: string): Promise<number> {
    const [result] = await mysqlPool.query<ResultSetHeader>('DELETE FROM fingerprint_enrollments WHERE member_id = ?', [memberId]);
    return result.affectedRows;
  }

  async deleteById(id: number): Promise<boolean> {
    const [result] = await mysqlPool.query<ResultSetHeader>('DELETE FROM fingerprint_enrollments WHERE id = ?', [id]);
    return result.affectedRows > 0;
  }
}
