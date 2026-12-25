'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword, can, ROLES } = require('../src/auth');
const { toPiastres, fromPiastres, median, percent } = require('../src/util');

test('a password hashes and verifies, and a wrong password does not', function () {
  const stored = hashPassword('correct horse battery staple');
  assert.equal(verifyPassword('correct horse battery staple', stored), true);
  assert.equal(verifyPassword('correct horse battery stapl', stored), false);
  assert.equal(verifyPassword('', stored), false);
});

test('the same password hashes differently every time, and both verify', function () {
  const first = hashPassword('same-password');
  const second = hashPassword('same-password');
  assert.notEqual(first, second);
  assert.equal(verifyPassword('same-password', first), true);
  assert.equal(verifyPassword('same-password', second), true);
});

test('a malformed stored hash fails instead of throwing', function () {
  assert.equal(verifyPassword('x', 'not-a-hash'), false);
  assert.equal(verifyPassword('x', 'scrypt$zz$zz'), false);
  assert.equal(verifyPassword('x', null), false);
});

test('roles carry the permissions they are meant to carry', function () {
  assert.deepEqual(ROLES, ['owner', 'manager', 'viewer']);
  assert.equal(can('owner', 'settings'), true);
  assert.equal(can('owner', 'users'), true);
  assert.equal(can('manager', 'write'), true);
  assert.equal(can('manager', 'settings'), false);
  assert.equal(can('viewer', 'write'), false);
  assert.equal(can('viewer', 'read'), true);
  assert.equal(can('nobody', 'read'), false);
});

test('money converts to piastres and back without drift', function () {
  assert.equal(toPiastres('89.99'), 8999);
  assert.equal(toPiastres('1,250.5'), 125050);
  assert.equal(toPiastres('0'), 0);
  assert.equal(toPiastres(''), null);
  assert.equal(toPiastres('abc'), null);
  assert.equal(toPiastres('1.234'), null);
  assert.equal(fromPiastres(8999), 89.99);
  assert.equal(fromPiastres(null), null);
});

test('the median handles odd, even and empty lists', function () {
  assert.equal(median([13500, 14500, 15500]), 14500);
  assert.equal(median([13500, 15500]), 14500);
  assert.equal(median([]), null);
  assert.equal(median([null, undefined, 500]), 500);
});

test('percent returns one decimal and refuses a zero whole', function () {
  assert.equal(percent(25, 100), 25);
  assert.equal(percent(1, 3), 33.3);
  assert.equal(percent(5, 0), null);
});
