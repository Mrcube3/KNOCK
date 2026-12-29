import test from 'node:test';
import assert from 'node:assert/strict';
import { visitorAddress } from '../app/server/address.mjs';

const PROXY = '10.0.0.1';

test('without a proxy, headers from the visitor are ignored', () => {
  assert.equal(visitorAddress({ 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' }, '9.9.9.9', undefined), '9.9.9.9');
});
test('behind a proxy, two visitors have two addresses', () => {
  const from = (ip) => visitorAddress({ 'x-real-ip': ip }, PROXY, 'X-Real-IP');
  assert.deepEqual([from('1.1.1.1'), from('2.2.2.2')], ['1.1.1.1', '2.2.2.2']);
});
test('only the chosen header counts', () => {
  assert.equal(visitorAddress({ 'x-real-ip': '1.1.1.1', 'x-forwarded-for': 'fake' }, PROXY, 'X-Real-IP'), '1.1.1.1');
});
test('in a list, an address the visitor added in front is ignored', () => {
  assert.equal(visitorAddress({ 'x-forwarded-for': 'fake, 1.1.1.1' }, PROXY, 'X-Forwarded-For'), '1.1.1.1');
});
test('a missing header falls back to the connection', () => {
  assert.equal(visitorAddress({}, PROXY, 'X-Real-IP'), PROXY);
});
