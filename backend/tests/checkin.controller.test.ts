import assert from 'node:assert/strict';
import test from 'node:test';

import { CheckInController } from '../src/modules/checkins/checkin.controller.js';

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

test('createCheckIn rejects direct memberId submissions and requires fingerprint flow', async () => {
  const service = {
    listCheckIns: async () => [],
    previewCheckIn: async () => null,
    checkIn: async () => ({ record: null, preview: null }),
  };
  const controller = new CheckInController(service as any);
  const res = createRes();

  await controller.createCheckIn({ body: { memberId: 12 } } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 405);
  assert.equal(res.body.error.code, 'METHOD_NOT_ALLOWED');
  assert.match(res.body.error.message, /fingerprints\/scan/i);
});
