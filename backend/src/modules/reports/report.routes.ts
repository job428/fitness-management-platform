import { Router } from 'express';

import { ReportController } from './report.controller.js';

export function createReportRouter(): Router {
  const router = Router();
  const controller = new ReportController();

  router.get('/reports/overview', controller.getOverview);
  router.get('/reports/export', controller.exportCsv);

  return router;
}
