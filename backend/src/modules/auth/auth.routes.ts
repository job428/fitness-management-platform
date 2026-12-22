import { Router } from 'express';

import { AuthController } from './auth.controller.js';

export function createAuthRouter(): Router {
  const router = Router();
  const controller = new AuthController();

  router.get('/auth/status', controller.status);
  router.post('/auth/login', controller.login);
  router.post('/auth/logout', controller.logout);
  router.get('/auth/me', controller.me);
  router.get('/admins', controller.listAdmins);
  router.post('/admins', controller.createAdmin);
  router.put('/admins/:id', controller.updateAdmin);
  router.delete('/admins/:id', controller.deleteAdmin);

  return router;
}
