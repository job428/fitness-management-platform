import assert from 'node:assert/strict';
import test from 'node:test';

import { MemberController } from '../src/modules/members/member.controller.js';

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

test('getMemberById returns 200 with the member payload', async () => {
  const service = {
    getMemberById: async (id: number) => ({ id, firstName: 'Aom', lastName: 'Doe' }),
  };
  const controller = new MemberController(service as any);
  const res = createRes();

  await controller.getMemberById({ params: { id: '12' } } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { data: { id: 12, firstName: 'Aom', lastName: 'Doe' } });
});

test('getMemberById returns 404 when the member does not exist', async () => {
  const service = {
    getMemberById: async () => null,
  };
  const controller = new MemberController(service as any);
  const res = createRes();

  await controller.getMemberById({ params: { id: '999' } } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
});

test('updateMember returns 200 with the updated member payload', async () => {
  const service = {
    updateMember: async (id: number, payload: any) => ({ id, ...payload, firstName: 'Nina' }),
  };
  const controller = new MemberController(service as any);
  const res = createRes();
  const body = {
    firstName: 'Aom',
    lastName: 'Phattaraporn',
    phone: '0812345678',
    gender: 'Female',
    birthDate: '1996-04-10',
    branch: 'Asoke',
    membership: 'Gold 12M',
    startDate: '2026-01-14',
    notes: 'updated',
    avatarUrl: '',
  };

  await controller.updateMember({ params: { id: '5' }, body } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.id, 5);
  assert.equal(res.body.data.firstName, 'Nina');
});

test('updateMember validates id and returns 422 for invalid payload', async () => {
  const service = {
    updateMember: async () => ({ id: 1 }),
  };
  const controller = new MemberController(service as any);
  const res = createRes();

  await controller.updateMember({ params: { id: 'abc' }, body: {} } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 422);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
});
