import assert from 'node:assert/strict';
import test from 'node:test';

import { createEmptyForm, createMemberFormValues, replaceMemberInList } from '../src/member-form.helpers';

test('createMemberFormValues pre-fills the edit dialog from an existing member', () => {
  const member = {
    id: 7,
    memberCode: 'MBR-2026-0007',
    firstName: 'Nina',
    lastName: 'Sukanya',
    phone: '0812345678',
    gender: 'Female' as const,
    birthDate: '1996-04-10',
    branch: 'Asoke',
    membership: 'Gold 12M' as const,
    startDate: '2026-01-14',
    notes: 'prefilled note',
    avatarUrl: '',
  };

  const values = createMemberFormValues(member);

  assert.deepEqual(values, {
    memberCode: 'MBR-2026-0007',
    firstName: 'Nina',
    lastName: 'Sukanya',
    phone: '0812345678',
    gender: 'Female',
    birthDate: '1996-04-10',
    branch: 'Asoke',
    membership: 'Gold 12M',
    startDate: '2026-01-14',
    notes: 'prefilled note',
    avatarUrl: '',
  });
});

test('createEmptyForm keeps the next member code for a fresh add dialog', () => {
  const values = createEmptyForm('MBR-2026-0101');

  assert.equal(values.memberCode, 'MBR-2026-0101');
  assert.equal(values.firstName, '');
});

test('replaceMemberInList only replaces the edited member', () => {
  const original = [
    { id: 1, memberCode: 'MBR-1', firstName: 'A', lastName: 'One', phone: '1', gender: 'Female' as const, birthDate: '2000-01-01', branch: 'Asoke', membership: 'Gold 12M' as const, startDate: '2026-01-01', notes: '', avatarUrl: '' },
    { id: 2, memberCode: 'MBR-2', firstName: 'B', lastName: 'Two', phone: '2', gender: 'Female' as const, birthDate: '2000-01-01', branch: 'Asoke', membership: 'Gold 12M' as const, startDate: '2026-01-01', notes: '', avatarUrl: '' },
  ];
  const updated = { ...original[1], firstName: 'Bee' };

  const result = replaceMemberInList(original, 2, updated);

  assert.deepEqual(result, [original[0], updated]);
  assert.notEqual(result, original);
});
