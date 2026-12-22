import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

import { AuthError, AuthService } from './auth.service.js';
import { extractBearerToken } from './auth.middleware.js';
import type { AdminRole, AdminStatus } from './auth.types.js';

function sendAuthError(res: Response, error: AuthError): void {
  res.status(error.statusCode).json({
    error: {
      code: error.code,
      message: error.message,
      details: [],
      requestId: randomUUID(),
    },
  });
}

export class AuthController {
  constructor(private readonly service = new AuthService()) {}

  status = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.ensureReady();
      res.json({ data: { ok: true } });
    } catch (error) {
      next(error);
    }
  };

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const username = typeof req.body?.username === 'string' ? req.body.username : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const result = await this.service.login(username, password);
      res.json({ data: result });
    } catch (error) {
      if (error instanceof AuthError) sendAuthError(res, error);
      else next(error);
    }
  };

  logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.logout(extractBearerToken(req) ?? req.adminSessionToken);
      res.json({ data: { ok: true } });
    } catch (error) {
      next(error);
    }
  };

  me = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.admin) {
        res.status(401).json({
          error: { code: 'UNAUTHORIZED', message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน', details: [], requestId: randomUUID() },
        });
        return;
      }
      res.json({ data: req.admin });
    } catch (error) {
      next(error);
    }
  };

  listAdmins = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ data: await this.service.listAdmins() });
    } catch (error) {
      next(error);
    }
  };

  createAdmin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.admin) {
        res.status(401).json({
          error: { code: 'UNAUTHORIZED', message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน', details: [], requestId: randomUUID() },
        });
        return;
      }
      const created = await this.service.createAdmin(
        {
          username: String(req.body?.username ?? ''),
          displayName: String(req.body?.displayName ?? ''),
          password: String(req.body?.password ?? ''),
          role: (String(req.body?.role ?? 'admin') as AdminRole),
        },
        req.admin,
      );
      res.status(201).json({ data: created });
    } catch (error) {
      if (error instanceof AuthError) sendAuthError(res, error);
      else next(error);
    }
  };

  updateAdmin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.admin) {
        res.status(401).json({
          error: { code: 'UNAUTHORIZED', message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน', details: [], requestId: randomUUID() },
        });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) {
        res.status(400).json({
          error: { code: 'INVALID_ID', message: 'รหัสแอดมินไม่ถูกต้อง', details: [], requestId: randomUUID() },
        });
        return;
      }
      const patch: {
        displayName?: string;
        password?: string;
        role?: AdminRole;
        status?: AdminStatus;
      } = {};
      if (typeof req.body?.displayName === 'string') patch.displayName = req.body.displayName;
      if (typeof req.body?.password === 'string') patch.password = req.body.password;
      if (typeof req.body?.role === 'string') patch.role = req.body.role as AdminRole;
      if (typeof req.body?.status === 'string') patch.status = req.body.status as AdminStatus;
      const updated = await this.service.updateAdmin(id, patch, req.admin);
      res.json({ data: updated });
    } catch (error) {
      if (error instanceof AuthError) sendAuthError(res, error);
      else next(error);
    }
  };

  deleteAdmin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.admin) {
        res.status(401).json({
          error: { code: 'UNAUTHORIZED', message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน', details: [], requestId: randomUUID() },
        });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) {
        res.status(400).json({
          error: { code: 'INVALID_ID', message: 'รหัสแอดมินไม่ถูกต้อง', details: [], requestId: randomUUID() },
        });
        return;
      }
      await this.service.deleteAdmin(id, req.admin);
      res.json({ data: { id } });
    } catch (error) {
      if (error instanceof AuthError) sendAuthError(res, error);
      else next(error);
    }
  };
}
