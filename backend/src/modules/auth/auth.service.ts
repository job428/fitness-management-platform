import { createHash, randomBytes } from 'node:crypto';

import { env } from '../../config/env.js';
import { AuthRepository } from './auth.repository.js';
import { hashPassword, verifyPassword } from './password.js';
import type {
  AdminRole,
  AuthSessionAdmin,
  CreateAdminInput,
  PublicAdmin,
  UpdateAdminInput,
} from './auth.types.js';

const SESSION_DAYS = 14;

export class AuthError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 400,
  ) {
    super(message);
  }
}

function toPublic(admin: {
  id: number;
  username: string;
  displayName: string;
  role: AdminRole;
  status: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}): PublicAdmin {
  return {
    id: admin.id,
    username: admin.username,
    displayName: admin.displayName,
    role: admin.role,
    status: admin.status as PublicAdmin['status'],
    createdAt: admin.createdAt,
    updatedAt: admin.updatedAt,
    lastLoginAt: admin.lastLoginAt,
  };
}

function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export class AuthService {
  constructor(private readonly repository = new AuthRepository()) {}

  async ensureReady(): Promise<void> {
    await this.repository.ensureSchema();
    await this.repository.deleteExpiredSessions();
    await this.ensureBootstrapAdmin();
  }

  private async ensureBootstrapAdmin(): Promise<void> {
    const total = await this.repository.countAdmins();
    if (total > 0) return;

    const username = normalizeUsername(env.auth.bootstrapUsername);
    const password = env.auth.bootstrapPassword;
    const passwordHash = await hashPassword(password);
    await this.repository.createAdmin({
      username,
      displayName: 'Owner',
      role: 'owner',
      passwordHash,
    });
    console.info(`[auth] bootstrap admin created: ${username}`);
  }

  async login(usernameRaw: string, password: string): Promise<{ token: string; admin: PublicAdmin }> {
    await this.ensureReady();
    const username = normalizeUsername(usernameRaw);
    if (!username || !password) {
      throw new AuthError('INVALID_CREDENTIALS', 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน', 400);
    }

    const admin = await this.repository.findByUsername(username);
    if (!admin || admin.status !== 'Active') {
      throw new AuthError('INVALID_CREDENTIALS', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', 401);
    }

    const ok = await verifyPassword(password, admin.passwordHash);
    if (!ok) {
      throw new AuthError('INVALID_CREDENTIALS', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', 401);
    }

    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
    await this.repository.createSession(admin.id, hashToken(token), expiresAt);
    await this.repository.touchLogin(admin.id);
    const fresh = await this.repository.findById(admin.id);
    return { token, admin: toPublic(fresh ?? admin) };
  }

  async logout(token?: string): Promise<void> {
    await this.ensureReady();
    if (!token) return;
    await this.repository.deleteSessionByTokenHash(hashToken(token));
  }

  async resolveSession(token?: string): Promise<AuthSessionAdmin | null> {
    await this.ensureReady();
    if (!token) return null;
    const session = await this.repository.findSessionByTokenHash(hashToken(token));
    if (!session) return null;
    if (session.expiresAt.getTime() < Date.now()) {
      await this.repository.deleteSessionByTokenHash(hashToken(token));
      return null;
    }
    const admin = await this.repository.findById(session.adminId);
    if (!admin || admin.status !== 'Active') return null;
    return toPublic(admin);
  }

  async listAdmins(): Promise<PublicAdmin[]> {
    await this.ensureReady();
    return (await this.repository.listAdmins()).map(toPublic);
  }

  async createAdmin(input: CreateAdminInput, actor: AuthSessionAdmin): Promise<PublicAdmin> {
    await this.ensureReady();
    if (actor.role !== 'owner' && input.role === 'owner') {
      throw new AuthError('FORBIDDEN', 'เฉพาะ owner เท่านั้นที่สร้าง owner ได้', 403);
    }

    const username = normalizeUsername(input.username);
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      throw new AuthError('INVALID_USERNAME', 'ชื่อผู้ใช้ต้องเป็น a-z 0-9 ._- ความยาว 3-32 ตัว');
    }
    if (!input.displayName.trim()) {
      throw new AuthError('INVALID_DISPLAY_NAME', 'กรุณากรอกชื่อที่แสดง');
    }
    if (input.password.trim().length < 8) {
      throw new AuthError('INVALID_PASSWORD', 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
    }
    if (!['owner', 'admin'].includes(input.role)) {
      throw new AuthError('INVALID_ROLE', 'role ไม่ถูกต้อง');
    }

    const existing = await this.repository.findByUsername(username);
    if (existing) throw new AuthError('USERNAME_TAKEN', 'ชื่อผู้ใช้นี้ถูกใช้แล้ว', 409);

    const created = await this.repository.createAdmin({
      username,
      displayName: input.displayName.trim(),
      role: input.role,
      passwordHash: await hashPassword(input.password),
    });
    return toPublic(created);
  }

  async updateAdmin(id: number, input: UpdateAdminInput, actor: AuthSessionAdmin): Promise<PublicAdmin> {
    await this.ensureReady();
    const current = await this.repository.findById(id);
    if (!current) throw new AuthError('NOT_FOUND', 'ไม่พบแอดมิน', 404);

    if (actor.role !== 'owner' && (current.role === 'owner' || input.role === 'owner')) {
      throw new AuthError('FORBIDDEN', 'เฉพาะ owner เท่านั้นที่จัดการ owner ได้', 403);
    }

    if (input.password != null && input.password.trim().length > 0 && input.password.trim().length < 8) {
      throw new AuthError('INVALID_PASSWORD', 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
    }
    if (input.displayName != null && !input.displayName.trim()) {
      throw new AuthError('INVALID_DISPLAY_NAME', 'กรุณากรอกชื่อที่แสดง');
    }
    if (input.role && !['owner', 'admin'].includes(input.role)) {
      throw new AuthError('INVALID_ROLE', 'role ไม่ถูกต้อง');
    }
    if (input.status && !['Active', 'Disabled'].includes(input.status)) {
      throw new AuthError('INVALID_STATUS', 'สถานะไม่ถูกต้อง');
    }

    if (actor.id === id && input.status === 'Disabled') {
      throw new AuthError('CANNOT_DISABLE_SELF', 'ไม่สามารถปิดบัญชีของตัวเองได้');
    }

    if (current.role === 'owner' && input.role === 'admin') {
      const owners = (await this.repository.listAdmins()).filter((item) => item.role === 'owner' && item.status === 'Active');
      if (owners.length <= 1) {
        throw new AuthError('LAST_OWNER', 'ต้องเหลือ owner อย่างน้อย 1 คน');
      }
    }

    const patch: {
      displayName?: string;
      role?: AdminRole;
      status?: PublicAdmin['status'];
      passwordHash?: string;
    } = {};
    if (input.displayName != null) patch.displayName = input.displayName.trim();
    if (input.role != null) patch.role = input.role;
    if (input.status != null) patch.status = input.status;
    if (input.password && input.password.trim()) {
      patch.passwordHash = await hashPassword(input.password.trim());
    }
    const updated = await this.repository.updateAdmin(id, patch);
    if (!updated) throw new AuthError('NOT_FOUND', 'ไม่พบแอดมิน', 404);

    if (input.password && input.password.trim()) {
      await this.repository.deleteSessionsForAdmin(id);
    }
    if (input.status === 'Disabled') {
      await this.repository.deleteSessionsForAdmin(id);
    }
    return toPublic(updated);
  }

  async deleteAdmin(id: number, actor: AuthSessionAdmin): Promise<void> {
    await this.ensureReady();
    const current = await this.repository.findById(id);
    if (!current) throw new AuthError('NOT_FOUND', 'ไม่พบแอดมิน', 404);
    if (actor.id === id) throw new AuthError('CANNOT_DELETE_SELF', 'ไม่สามารถลบบัญชีของตัวเองได้');
    if (actor.role !== 'owner' && current.role === 'owner') {
      throw new AuthError('FORBIDDEN', 'เฉพาะ owner เท่านั้นที่ลบ owner ได้', 403);
    }
    if (current.role === 'owner') {
      const owners = (await this.repository.listAdmins()).filter((item) => item.role === 'owner');
      if (owners.length <= 1) throw new AuthError('LAST_OWNER', 'ต้องเหลือ owner อย่างน้อย 1 คน');
    }
    await this.repository.deleteAdmin(id);
  }
}
