import { Router } from 'express';

import { FinanceController } from './finance.controller.js';

export function createFinanceRouter(): Router {
  const router = Router();
  const controller = new FinanceController();

  router.get('/finance', controller.getOverview);
  router.post('/finance', controller.createEntry);
  router.delete('/finance/:id', controller.deleteEntry);

  return router;
}
