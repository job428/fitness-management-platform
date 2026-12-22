import { Router } from 'express';
import { SettingsController } from './settings.controller.js';
export function createSettingsRouter(): Router { const router = Router(); const controller = new SettingsController(); router.get('/settings/line', controller.get); router.put('/settings/line', controller.save); router.post('/settings/line/rich-menu', controller.createRichMenu); router.post('/settings/line/rich-menu/image', controller.uploadRichMenuImage);
  router.post('/settings/line/rich-menu/reset', controller.resetRichMenu); return router; }
