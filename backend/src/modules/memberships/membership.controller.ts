import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

import { ConflictError, MembershipService, NotFoundError } from './membership.service.js';
import { parseMembershipCreateBody, parseMembershipListQuery, parseMembershipUpdateBody, ValidationError } from './membership.validation.js';

function sendValidationError(res: Response, errors: Array<{ field: string; reason: string }>, message: string): void {
  res.status(422).json({
    error: {
      code: 'VALIDATION_ERROR',
      message,
      details: errors,
      requestId: randomUUID(),
    },
  });
}

function sendNotFoundError(res: Response, message: string): void {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message,
      details: [],
      requestId: randomUUID(),
    },
  });
}

function sendConflictError(res: Response, message: string): void {
  res.status(409).json({
    error: {
      code: 'ACTIVE_MEMBERSHIP_EXISTS',
      message,
      details: [],
      requestId: randomUUID(),
    },
  });
}

function parsePositiveId(value: string | string[] | undefined): number | null {
  if (!value) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return null;
  return parsed;
}

function parseMemberIdParam(value: string | string[] | undefined): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) return null;
  return value.trim();
}

export class MembershipController {
  constructor(private readonly service = new MembershipService()) {}

  getMemberships = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parseMembershipListQuery(req.query as Record<string, unknown>);
      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid request parameters');
        return;
      }

      const result = await this.service.getMemberships(parsed.value);
      res.status(200).json({ data: result.data, meta: result.meta });
    } catch (error) {
      next(error);
    }
  };

  getMembershipById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        sendValidationError(res, [{ field: 'id', reason: 'must be a positive integer' }], 'Invalid membership id');
        return;
      }

      const item = await this.service.getMembershipById(id);
      if (!item) {
        sendNotFoundError(res, 'Membership not found');
        return;
      }

      res.status(200).json({ data: item });
    } catch (error) {
      next(error);
    }
  };

  getCurrentMembershipByMemberId = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const memberId = parseMemberIdParam(req.params.memberId);
      if (!memberId) {
        sendValidationError(res, [{ field: 'memberId', reason: 'must be a non-empty member id' }], 'Invalid member id');
        return;
      }

      const item = await this.service.getCurrentMembership(memberId);
      res.status(200).json({ data: item });
    } catch (error) {
      next(error);
    }
  };

  createMembership = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parseMembershipCreateBody(req.body as Record<string, unknown>);
      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid membership payload');
        return;
      }

      const created = await this.service.createMembership(parsed.value);
      res.status(201).json({ data: created });
    } catch (error) {
      if (error instanceof ValidationError) {
        sendValidationError(res, error.details, error.message);
        return;
      }
      if (error instanceof ConflictError) {
        sendConflictError(res, error.message);
        return;
      }
      if (error instanceof NotFoundError) {
        sendNotFoundError(res, error.message);
        return;
      }
      next(error);
    }
  };

  updateMembership = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        sendValidationError(res, [{ field: 'id', reason: 'must be a positive integer' }], 'Invalid membership id');
        return;
      }

      const parsed = parseMembershipUpdateBody(req.body as Record<string, unknown>);
      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid membership payload');
        return;
      }

      const updated = await this.service.updateMembership(id, parsed.value);
      if (!updated) {
        sendNotFoundError(res, 'Membership not found');
        return;
      }

      res.status(200).json({ data: updated });
    } catch (error) {
      if (error instanceof ValidationError) {
        sendValidationError(res, error.details, error.message);
        return;
      }
      if (error instanceof ConflictError) {
        sendConflictError(res, error.message);
        return;
      }
      if (error instanceof NotFoundError) {
        sendNotFoundError(res, error.message);
        return;
      }
      next(error);
    }
  };

  deleteMembership = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        sendValidationError(res, [{ field: 'id', reason: 'must be a positive integer' }], 'Invalid membership id');
        return;
      }

      const deleted = await this.service.deleteMembership(id);
      if (!deleted) {
        sendNotFoundError(res, 'Membership not found');
        return;
      }

      res.status(200).json({ data: deleted });
    } catch (error) {
      next(error);
    }
  };
}
