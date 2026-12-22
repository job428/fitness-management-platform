import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { appEvents, LINE_REGISTRATION_APPROVED, LINE_REGISTRATION_CREATED, LINE_REGISTRATION_REJECTED, LINE_REGISTRATION_REMOVED } from '../events/app-events.js';
import { LineRegistrationError, LineRegistrationService } from './line-registration.service.js';

function errorResponse(res: Response, error: unknown): void {
  const known = error instanceof LineRegistrationError;
  res.status(known ? error.statusCode : 500).json({ error: { code: known ? error.code : 'LINE_REGISTRATION_ERROR', message: known ? error.message : 'ระบบลงทะเบียนขัดข้อง', details: [], requestId: randomUUID() } });
}

export class LineRegistrationController {
  constructor(private readonly service = new LineRegistrationService()) {}
  config = async (_req: Request, res: Response, next: NextFunction) => { try { res.json({ data: await this.service.getConfig() }); } catch (e) { next(e); } };
  submit = async (req: Request, res: Response, next: NextFunction) => { try { res.status(201).json({ data: await this.service.submit(req.body) }); } catch (e) { if (e instanceof LineRegistrationError) errorResponse(res, e); else next(e); } };
  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.json({ data: await this.service.list(typeof req.query.status === 'string' ? req.query.status : undefined) });
    } catch (e) {
      next(e);
    }
  };
  approve = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ data: await this.service.approve(String(req.params.id)) }); } catch (e) { if (e instanceof LineRegistrationError) errorResponse(res, e); else next(e); } };
  reject = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ data: await this.service.reject(String(req.params.id), String(req.body?.reason ?? '')) }); } catch (e) { if (e instanceof LineRegistrationError) errorResponse(res, e); else next(e); } };
  issueQr = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ data: await this.service.issueQr(String(req.body?.lineUserId ?? '')) }); } catch (e) { if (e instanceof LineRegistrationError) errorResponse(res, e); else next(e); } };
  remove = async (req: Request, res: Response, next: NextFunction) => { try { res.json({ data: await this.service.remove(String(req.params.id)) }); } catch (e) { if (e instanceof LineRegistrationError) errorResponse(res, e); else next(e); } };
  /** SSE: คอนโซลแอดมินเปิดค้างไว้เพื่อรับแจ้งเตือนลูกค้าสมัครใหม่แบบเรียลไทม์ */
  stream = (req: Request, res: Response): void => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    res.write(': connected\n\n');

    const send = (event: string) => (payload: unknown) => { res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`); };
    const subscriptions: Array<[string, (payload: unknown) => void]> = [
      [LINE_REGISTRATION_CREATED, send('registration')],
      [LINE_REGISTRATION_APPROVED, send('approved')],
      [LINE_REGISTRATION_REJECTED, send('rejected')],
      [LINE_REGISTRATION_REMOVED, send('removed')],
    ];
    subscriptions.forEach(([name, handler]) => appEvents.on(name, handler));

    const keepAlive = setInterval(() => res.write(': ping\n\n'), 20_000);
    req.on('close', () => {
      clearInterval(keepAlive);
      subscriptions.forEach(([name, handler]) => appEvents.off(name, handler));
    });
  };
}
