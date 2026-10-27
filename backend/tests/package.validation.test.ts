import assert from 'node:assert/strict';
import test from 'node:test';

import { parsePackageCreateBody, parsePackageListQuery, parsePackageUpdateBody } from '../src/modules/packages/package.validation.js';

test('parsePackageCreateBody returns validation errors for missing required fields', () => {
  const result = parsePackageCreateBody({});

  assert.equal(result.value, null);
  assert.deepEqual(
    result.errors.map((error) => error.field).sort(),
    ['color', 'durationDays', 'packageCode', 'packageName', 'price', 'status'].sort(),
  );
});

test('parsePackageCreateBody accepts a valid payload with unlimited sessions', () => {
  const result = parsePackageCreateBody({
    packageName: 'Annual VIP',
    packageCode: 'PKG-ANNUAL-VIP',
    price: 12900,
    durationDays: 365,
    sessionLimit: null,
    color: '#7c3aed',
    description: 'แพ็กเกจสำหรับสมาชิกสายจริงจัง',
    status: 'Active',
  });

  assert.equal(result.errors.length, 0);
  assert.ok(result.value);
  assert.equal(result.value?.packageName, 'Annual VIP');
  assert.equal(result.value?.sessionLimit, null);
});

test('parsePackageUpdateBody accepts the same valid payload shape as create', () => {
  const result = parsePackageUpdateBody({
    packageName: 'Annual VIP',
    packageCode: 'PKG-ANNUAL-VIP',
    price: 12900,
    durationDays: 365,
    sessionLimit: 30,
    color: '#7c3aed',
    description: 'ปรับคำอธิบาย',
    status: 'Inactive',
  });

  assert.equal(result.errors.length, 0);
  assert.ok(result.value);
  assert.equal(result.value?.status, 'Inactive');
});

test('parsePackageListQuery parses pagination and search defaults', () => {
  const result = parsePackageListQuery({ q: 'vip', page: '2', limit: '15', sortBy: 'price', sortOrder: 'asc' });

  assert.equal(result.errors.length, 0);
  assert.ok(result.value);
  assert.equal(result.value?.page, 2);
  assert.equal(result.value?.limit, 15);
  assert.equal(result.value?.q, 'vip');
  assert.equal(result.value?.sortBy, 'price');
});
