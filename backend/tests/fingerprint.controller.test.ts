import assert from 'node:assert/strict';
import test from 'node:test';

import { FingerprintController } from '../src/modules/fingerprints/fingerprint.controller.js';
import { FingerprintError } from '../src/modules/fingerprints/fingerprint.service.js';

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

test('scanAndCheckIn returns 201 with fingerprint scan and check-in payload', async () => {
  const service = {
    scanAndCheckIn: async () => ({
      scan: { provider: 'mock-fingerprint', memberId: '12', scanCode: 'MOCK-12', scannedAt: '2026-05-14T10:00:00.000Z' },
      checkIn: {
        record: { id: 7, memberId: 12 },
        preview: { member: { id: '12', fullName: 'Aom' }, currentMembership: null, recentCheckIns: [] },
      },
    }),
  };
  const controller = new FingerprintController(service as any);
  const res = createRes();

  await controller.scanAndCheckIn({ body: { fingerprintToken: '12' } } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.data.provider, 'mock-fingerprint');
  assert.equal(res.body.checkIn.id, 7);
});

test('scanAndCheckIn returns 404 when fingerprint is not recognized', async () => {
  const service = {
    scanAndCheckIn: async () => {
      throw new FingerprintError(404, 'FINGERPRINT_NOT_RECOGNIZED', 'Fingerprint identity not recognized');
    },
  };
  const controller = new FingerprintController(service as any);
  const res = createRes();

  await controller.scanAndCheckIn({ body: { fingerprintToken: 'missing' } } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error.code, 'FINGERPRINT_NOT_RECOGNIZED');
});
