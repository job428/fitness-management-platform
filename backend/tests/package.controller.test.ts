import assert from 'node:assert/strict';
import test from 'node:test';

import { PackageController } from '../src/modules/packages/package.controller.js';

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

test('getPackages returns 200 with list payload', async () => {
  const service = {
    getPackages: async () => ({ data: [{ id: 1, packageName: 'Annual VIP' }], meta: { page: 1, limit: 20, totalItems: 1, totalPages: 1, hasNext: false, hasPrev: false } }),
  };
  const controller = new PackageController(service as any);
  const res = createRes();

  await controller.getPackages({ query: {} } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data[0].packageName, 'Annual VIP');
});

test('getPackageById returns 404 when missing', async () => {
  const service = {
    getPackageById: async () => null,
  };
  const controller = new PackageController(service as any);
  const res = createRes();

  await controller.getPackageById({ params: { id: '999' } } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
});

test('deletePackage returns 200 after soft delete', async () => {
  const service = {
    deletePackage: async (id: number) => ({ id, deleted: true }),
  };
  const controller = new PackageController(service as any);
  const res = createRes();

  await controller.deletePackage({ params: { id: '5' } } as any, res, (() => undefined) as any);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.deleted, true);
});
