import { Router } from 'express';

import { CheckInController } from './checkin.controller.js';

export function createCheckInRouter(): Router {
  const router = Router();
  const controller = new CheckInController();

  router.get('/checkins', controller.listCheckIns);
  router.get('/checkins/preview/:memberId', controller.previewCheckIn);
  router.post('/checkins', controller.createCheckIn);

  return router;
}
