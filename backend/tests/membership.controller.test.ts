import assert from 'node:assert/strict';
import test from 'node:test';

import { MembershipController } from '../src/modules/memberships/membership.controller.js';
import { ConflictError } from '../src/modules/memberships/membership.service.js';

function createRes() {
  const res: any = {};
  res.statusCode = 200;
  res.body = null;
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body: unknown) => {
    res.body = body;
    return res;
  };
  return res;
}

test('getMemberships returns 200 with list payload', async () => {
  const service = {
    getMemberships: async () => ({ data: [{ id: 1, memberId: 1, packageId: 2 }], meta: { page: 1, limit: 20, totalItems: 1, totalPages: 1, hasNext: false, hasPrev: false } }),
  };
  const controller = new MembershipController(service as any);
  const res = createRes();

  await controller.getMemberships({ query: {} } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data[0].id, 1);
});

test('createMembership returns 409 when active membership already exists', async () => {
  const service = {
    createMembership: async () => {
      throw new ConflictError('Member already has an active membership');
    },
  };
  const controller = new MembershipController(service as any);
  const res = createRes();

  await controller.createMembership({ body: { memberId: 'MBR-2026-0001', packageId: 2, startDate: '2026-05-14' } } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.error.code, 'ACTIVE_MEMBERSHIP_EXISTS');
});
