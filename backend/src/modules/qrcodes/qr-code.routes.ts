import { Router } from 'express';
import { QrCodeController } from './qr-code.controller.js';

export function createQrCodeRouter(): Router {
  const router = Router();
  const controller = new QrCodeController();
  router.post('/members/:memberId/qr-code', controller.issue);
  router.post('/qr-codes/redeem', controller.redeem);
  return router;
}
