export type AdminRole = 'owner' | 'admin';
export type AdminStatus = 'Active' | 'Disabled';

export interface AdminRecord {
  id: number;
  username: string;
  displayName: string;
  role: AdminRole;
  status: AdminStatus;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface PublicAdmin {
  id: number;
  username: string;
  displayName: string;
  role: AdminRole;
  status: AdminStatus;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface AuthSessionAdmin extends PublicAdmin {}

export interface CreateAdminInput {
  username: string;
  displayName: string;
  password: string;
  role: AdminRole;
}

export interface UpdateAdminInput {
  displayName?: string;
  password?: string;
  role?: AdminRole;
  status?: AdminStatus;
}

declare global {
  namespace Express {
    interface Request {
      admin?: AuthSessionAdmin;
      adminSessionToken?: string;
    }
  }
}

export {};
