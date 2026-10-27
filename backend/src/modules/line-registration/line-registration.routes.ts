import { Router } from 'express';
import { LineRegistrationController } from './line-registration.controller.js';

export function createLineRegistrationRouter(): Router {
  const router = Router(); const controller = new LineRegistrationController();
  router.get('/line-registration/config', controller.config);
  router.get('/line-registration/stream', controller.stream);
  router.post('/line-registration', controller.submit);
  router.get('/line-registration', controller.list);
  router.post('/line-registration/:id/approve', controller.approve);
  router.post('/line-registration/:id/reject', controller.reject);
  router.delete('/line-registration/:id', controller.remove);
  router.post('/line-registration/qr', controller.issueQr);
  return router;
}
