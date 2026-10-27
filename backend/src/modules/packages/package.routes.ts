import { Router } from 'express';

import { PackageController } from './package.controller.js';

export function createPackageRouter(): Router {
  const router = Router();
  const controller = new PackageController();

  router.get('/packages', controller.getPackages);
  router.get('/packages/:id', controller.getPackageById);
  router.post('/packages', controller.createPackage);
  router.put('/packages/:id', controller.updatePackage);
  router.delete('/packages/:id', controller.deletePackage);

  return router;
}
