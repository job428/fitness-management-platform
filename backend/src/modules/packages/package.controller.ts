import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

import { PackageService } from './package.service.js';
import { parsePackageCreateBody, parsePackageListQuery, parsePackageUpdateBody, ValidationError } from './package.validation.js';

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

function parsePositiveId(value: string | string[] | undefined): number | null {
  if (!value) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return null;
  return parsed;
}

export class PackageController {
  constructor(private readonly service = new PackageService()) {}

  getPackages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parsePackageListQuery(req.query as Record<string, unknown>);
      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid request parameters');
        return;
      }

      const result = await this.service.getPackages(parsed.value);
      res.status(200).json({ data: result.data, meta: result.meta });
    } catch (error) {
      next(error);
    }
  };

  getPackageById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        sendValidationError(res, [{ field: 'id', reason: 'must be a positive integer' }], 'Invalid package id');
        return;
      }

      const item = await this.service.getPackageById(id);
      if (!item) {
        sendNotFoundError(res, 'Package not found');
        return;
      }

      res.status(200).json({ data: item });
    } catch (error) {
      next(error);
    }
  };

  createPackage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = parsePackageCreateBody(req.body as Record<string, unknown>);
      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid package payload');
        return;
      }

      const created = await this.service.createPackage(parsed.value);
      res.status(201).json({ data: created });
    } catch (error) {
      if (error instanceof ValidationError) {
        sendValidationError(res, error.details, error.message);
        return;
      }

      next(error);
    }
  };

  updatePackage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        sendValidationError(res, [{ field: 'id', reason: 'must be a positive integer' }], 'Invalid package id');
        return;
      }

      const parsed = parsePackageUpdateBody(req.body as Record<string, unknown>);
      if (parsed.errors.length > 0 || !parsed.value) {
        sendValidationError(res, parsed.errors, 'Invalid package payload');
        return;
      }

      const updated = await this.service.updatePackage(id, parsed.value);
      if (!updated) {
        sendNotFoundError(res, 'Package not found');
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

  deletePackage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        sendValidationError(res, [{ field: 'id', reason: 'must be a positive integer' }], 'Invalid package id');
        return;
      }

      const deleted = await this.service.deletePackage(id);
      if (!deleted) {
        sendNotFoundError(res, 'Package not found');
        return;
      }

      res.status(200).json({ data: deleted });
    } catch (error) {
      next(error);
    }
  };
}
