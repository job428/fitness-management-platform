import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

import { mysqlPool } from '../../db/mysql.js';
import { SettingsService } from '../settings/settings.service.js';

interface LineUserRow extends RowDataPacket {
  line_user_id: string;
}

export interface LineRichMenuReset {
  ok: boolean;
  lineUserId: string;
  message: string;
}

function extractFromNotes(notes?: string | null): string {
  const match = /LINE User ID:\s*(U[0-9a-f]{32})/i.exec(notes ?? '');
  return match?.[1] ?? '';
}

/**
 * A member's LINE user id lives in line_registrations (member_id link) and,
 * as a fallback, inside members.notes written when the registration was approved.
 */
export async function findLineUserIdByMemberId(memberId: string, notes?: string | null): Promise<string> {
  try {
    const [rows] = await mysqlPool.query<LineUserRow[]>(
      `SELECT line_user_id FROM line_registrations WHERE member_id = ? ORDER BY id DESC LIMIT 1`,
      [memberId],
    );
    if (rows[0]?.line_user_id) return rows[0].line_user_id;
  } catch (error) {
    console.error('[line-user-link] lookup failed', error);
  }
  return extractFromNotes(notes);
}

/**
 * Unlink the rich menu from a LINE user, so LINE shows the OA's default (เริ่มต้น) rich menu again.
 */
export async function unlinkRichMenu(lineUserId: string): Promise<LineRichMenuReset> {
  if (!lineUserId) return { ok: false, lineUserId: '', message: 'ไม่พบ LINE User ID ของสมาชิก' };

  const runtime = await new SettingsService().getRuntime();
  const token = runtime.lineChannelAccessToken;
  if (!token) return { ok: false, lineUserId, message: 'ยังไม่ได้ตั้งค่า LINE Channel Access Token' };

  try {
    const response = await fetch(`https://api.line.me/v2/bot/user/${encodeURIComponent(lineUserId)}/richmenu`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return { ok: false, lineUserId, message: `เปลี่ยน Rich Menu กลับค่าเริ่มต้นไม่สำเร็จ (${response.status}) ${detail}`.trim() };
    }
    return { ok: true, lineUserId, message: 'เปลี่ยน Rich Menu กลับค่าเริ่มต้นแล้ว' };
  } catch (error) {
    return { ok: false, lineUserId, message: error instanceof Error ? error.message : 'เชื่อมต่อ LINE API ไม่สำเร็จ' };
  }
}

export async function resetRichMenuForMember(memberId: string, notes?: string | null): Promise<LineRichMenuReset> {
  const lineUserId = await findLineUserIdByMemberId(memberId, notes);
  return unlinkRichMenu(lineUserId);
}

/**
 * A deleted member must be able to register from LINE again, otherwise the
 * Approved/Pending registration row keeps answering "LINE นี้ลงทะเบียนแล้ว".
 */
export async function releaseLineRegistrationForMember(memberId: string, notes?: string | null): Promise<number> {
  const lineUserId = await findLineUserIdByMemberId(memberId, notes);
  try {
    const [result] = await mysqlPool.execute<ResultSetHeader>(
      `UPDATE line_registrations
          SET status = 'Rejected', rejection_reason = 'สมาชิกถูกลบออกจากระบบ', reviewed_at = NOW()
        WHERE status IN ('Pending', 'Approved')
          AND (member_id = ? OR (member_id IS NULL AND line_user_id = ?))`,
      [memberId, lineUserId],
    );
    return result.affectedRows;
  } catch (error) {
    console.error('[line-user-link] release registration failed', error);
    return 0;
  }
}
