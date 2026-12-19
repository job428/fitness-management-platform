import { Router } from 'express';

import { FingerprintController } from './fingerprint.controller.js';

export function createFingerprintRouter(): Router {
  const router = Router();
  const controller = new FingerprintController();

  router.post('/fingerprints/scan', controller.scanAndCheckIn);
  router.post('/fingerprints/mock-scan', controller.scanAndCheckIn);
  router.get('/fingerprints/device/progress', controller.fingerprintProgress);
  router.post('/fingerprints/device/capture', controller.captureLiveFingerprint);
  router.post('/fingerprints/device/raw-capture', controller.rawCaptureLiveFingerprint);
  router.post('/fingerprints/device/scan', controller.scanLiveFingerprint);
  router.get('/fingerprints/device/identify-templates', controller.listIdentifyTemplates);
  router.get('/fingerprints/enrollments', controller.listEnrollments);
  router.post('/fingerprints/enrollments', controller.enrollMember);
  router.delete('/fingerprints/enrollments/:id', controller.deleteEnrollment);

  return router;
}
