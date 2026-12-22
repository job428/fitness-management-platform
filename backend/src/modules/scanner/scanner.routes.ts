import { Router } from 'express';
import { publishScannerEvent, subscribeScannerEvents } from './scanner.events.js';
import { CheckInError } from '../checkins/checkin.service.js';
import { QrCodeError, QrCodeService } from '../qrcodes/qr-code.service.js';

export function createScannerRouter(): Router {
  const router = Router();
  const qrCodeService = new QrCodeService();

  router.get('/scanner-events/stream', (req, res) => {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    res.write(': connected\n\n');
    subscribeScannerEvents(res);
    const keepAlive = setInterval(() => res.write(': ping\n\n'), 15000);
    res.on('close', () => clearInterval(keepAlive));
    void req;
  });

  /** Broadcast fingerprint check-in results from local Windows bridge / kiosk UI to admin monitors. */
  router.post('/scanner-events/fingerprint', (req, res) => {
    const result = req.body?.result === 'rejected' ? 'rejected' : 'accepted';
    const record = req.body?.checkIn?.record ?? req.body?.record ?? null;
    const preview = req.body?.checkIn?.preview ?? req.body?.preview ?? null;
    const memberId = String(record?.memberId ?? preview?.member?.id ?? '');
    const message = typeof req.body?.message === 'string' ? req.body.message : undefined;

    if (result === 'accepted' && !record) {
      res.status(422).json({ error: { code: 'INVALID_FINGERPRINT_EVENT', message: 'checkIn.record is required' } });
      return;
    }

    publishScannerEvent({
      value: memberId ? `fingerprint:${memberId}` : 'fingerprint',
      scannedAt: new Date().toISOString(),
      source: typeof req.body?.source === 'string' ? req.body.source : 'customer-checkin-fingerprint',
      result,
      ...(result === 'accepted'
        ? { checkIn: { record, preview } }
        : {
            error: {
              code: typeof req.body?.code === 'string' ? req.body.code : 'FINGERPRINT_CHECKIN_REJECTED',
              message: message ?? 'สแกนลายนิ้วมือไม่สำเร็จ',
              ...(preview?.member?.fullName
                ? { member: { name: String(preview.member.fullName), code: String(preview.member.memberCode ?? '') } }
                : {}),
            },
          }),
    });

    res.status(200).json({ data: { ok: true } });
  });

  router.post('/scanner-events', async (req, res, next) => {
    const value = typeof req.body?.value === 'string' ? req.body.value.trim() : '';
    if (!value) {
      res.status(422).json({ error: { code: 'INVALID_SCANNER_EVENT', message: 'value is required' } });
      return;
    }

    try {
      const checkIn = await qrCodeService.redeem(value);
      const event = {
        value,
        scannedAt: new Date().toISOString(),
        source: typeof req.body?.source === 'string' ? req.body.source : 'windows-sunmi-bridge',
        result: 'accepted' as const,
        checkIn,
      };
      publishScannerEvent(event);
      res.status(200).json({ data: event });
    } catch (error) {
      const memberName = error instanceof CheckInError ? error.details.find((d) => d.field === 'memberName')?.reason : undefined;
      const memberCode = error instanceof CheckInError ? error.details.find((d) => d.field === 'memberCode')?.reason : undefined;
      const event = {
        value,
        scannedAt: new Date().toISOString(),
        source: typeof req.body?.source === 'string' ? req.body.source : 'windows-sunmi-bridge',
        result: 'rejected' as const,
        error: {
          ...(error instanceof QrCodeError
            ? { code: error.code, message: error.message }
            : error instanceof CheckInError
              ? { code: error.code, message: error.message }
              : { code: 'QR_REDEEM_FAILED', message: 'QR check-in failed' }),
          ...(memberName ? { member: { name: memberName, code: memberCode ?? '' } } : {}),
        },
      };
      publishScannerEvent(event);
      if (error instanceof QrCodeError || error instanceof CheckInError) {
        const statusCode = error instanceof QrCodeError ? error.statusCode : error.statusCode;
        const code = error instanceof QrCodeError ? error.code : error.code;
        const message = error.message;
        event.error = { code, message };
        res.status(statusCode).json({ data: event });
        return;
      }
      next(error);
    }
  });

  return router;
}
