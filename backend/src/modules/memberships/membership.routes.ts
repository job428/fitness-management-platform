import { Router } from 'express';

import { MembershipController } from './membership.controller.js';

export function createMembershipRouter(): Router {
  const router = Router();
  const controller = new MembershipController();

  router.get('/memberships', controller.getMemberships);
  router.get('/memberships/:id', controller.getMembershipById);
  router.post('/memberships', controller.createMembership);
  router.put('/memberships/:id', controller.updateMembership);
  router.delete('/memberships/:id', controller.deleteMembership);

  router.get('/members/:memberId/memberships/current', controller.getCurrentMembershipByMemberId);

  return router;
}
