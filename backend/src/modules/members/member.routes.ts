import { Router } from 'express';

import { MemberController } from './member.controller.js';

export function createMemberRouter(): Router {
  const router = Router();
  const controller = new MemberController();

  router.get('/members', controller.getMembers);
  router.get('/kiosk/members/:id/card', controller.getKioskMemberCard);
  router.get('/members/:id', controller.getMemberById);
  router.post('/members', controller.createMember);
  router.put('/members/:id', controller.updateMember);
  router.delete('/members/:id', controller.deleteMember);

  return router;
}
