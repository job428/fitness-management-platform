import type { NextFunction, Request, Response } from 'express';
import { SettingsService } from './settings.service.js';

export class SettingsController {
  constructor(private readonly service = new SettingsService()) {}
  get = async (_req: Request, res: Response, next: NextFunction) => { try { res.json({ data: await this.service.getPublic() }); } catch (error) { next(error); } };
  createRichMenu = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ data: await this.service.createApprovedRichMenu(req.body ?? {}) }); } catch (error) { next(error); } };
  uploadRichMenuImage = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ data: await this.service.uploadRichMenuImage(req.body ?? {}) }); } catch (error) { next(error); } };

  resetRichMenu = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { lineUserId } = req.body ?? {};
      if (!lineUserId) { res.status(400).json({ error: { message: 'กรุณาระบุ lineUserId' } }); return; }
      const result = await this.service.resetRichMenu(lineUserId);
      res.json({ data: result });
    } catch (error) { next(error); }
  };
  save = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ data: await this.service.save(req.body ?? {}) }); } catch (error) { next(error); } };
}
