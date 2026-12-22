import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

import { MemberService } from './member.service.js';
import { parseMemberCreateBody, parseMemberListQuery, parseMemberUpdateBody, ValidationError } from './member.validation.js';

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

function parseMemberId(value: string | string[] | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export class MemberController {
  constructor(private readonly service = new MemberService()) {}

  getMembers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parseMemberListQuery(req.query as Record<string, unknown>);

      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid request parameters');
        return;
      }

      const result = await this.service.getMembers(parsed.value);
      res.status(200).json({ data: result.data, meta: result.meta });
    } catch (error) {
      next(error);
    }
  };

  getMemberById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = parseMemberId(req.params.id);
      if (!id) {
        sendValidationError(res, [{ field: 'id', reason: 'must be a non-empty member id' }], 'Invalid member id');
        return;
      }

      const member = await this.service.getMemberById(id);
      if (!member) {
        sendNotFoundError(res, 'Member not found');
        return;
      }

      res.status(200).json({ data: member });
    } catch (error) {
      next(error);
    }
  };

  /** Public kiosk card: only safe display fields for check-in screens. */
  getKioskMemberCard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = parseMemberId(req.params.id);
      if (!id) {
        sendValidationError(res, [{ field: 'id', reason: 'must be a non-empty member id' }], 'Invalid member id');
        return;
      }

      const member = await this.service.getMemberById(id);
      if (!member || member.isDeleted) {
        sendNotFoundError(res, 'Member not found');
        return;
      }

      res.status(200).json({
        data: {
          id: member.id,
          memberCode: member.memberCode,
          fullName: member.fullName ?? `${member.firstName} ${member.lastName}`.trim(),
          avatarUrl: member.avatarUrl ?? '',
        },
      });
    } catch (error) {
      next(error);
    }
  };

  createMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parseMemberCreateBody(req.body as Record<string, unknown>);

      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid member payload');
        return;
      }

      const created = await this.service.createMember(parsed.value);
      res.status(201).json({ data: created });
    } catch (error) {
      if (error instanceof ValidationError) {
        sendValidationError(res, error.details, error.message);
        return;
      }

      next(error);
    }
  };

  updateMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = parseMemberId(req.params.id);
      if (!id) {
        sendValidationError(res, [{ field: 'id', reason: 'must be a non-empty member id' }], 'Invalid member id');
        return;
      }
      const parsed = parseMemberUpdateBody(req.body as Record<string, unknown>);
      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid member payload');
        return;
      }
      const updated = await this.service.updateMember(id, parsed.value);
      if (!updated) {
        sendNotFoundError(res, 'Member not found');
        return;
      }
      res.status(200).json({ data: updated });
    } catch (error) {
      if (error instanceof ValidationError) {
        sendValidationError(res, error.details, error.message);
        return;
      }
      next(error);
    }
  };

  deleteMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = parseMemberId(req.params.id);
      if (!id) {
        sendValidationError(res, [{ field: 'id', reason: 'must be a non-empty member id' }], 'Invalid member id');
        return;
      }
      const deleted = await this.service.deleteMember(id);
      if (!deleted) {
        sendNotFoundError(res, 'Member not found');
        return;
      }
      res.status(200).json({ data: deleted.member, lineRichMenuReset: deleted.lineRichMenuReset, releasedLineRegistrations: deleted.releasedLineRegistrations });
    } catch (error) {
      next(error);
    }
  };
}
