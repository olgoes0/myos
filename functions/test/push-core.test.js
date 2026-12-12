'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isSupportedPushToken } = require('../push-core');

test('accepts web push tokens for phones and desktops plus legacy Android tokens', () => {
  assert.equal(isSupportedPushToken({ platform: 'web', token: 'desktop-browser-token' }), true);
  assert.equal(isSupportedPushToken({ platform: 'web', token: 'phone-browser-token' }), true);
  assert.equal(isSupportedPushToken({ platform: 'android', token: 'existing-android-token' }), true);
});

test('rejects unsupported, blank, or malformed push token records', () => {
  assert.equal(isSupportedPushToken({ platform: 'ios', token: 'token' }), false);
  assert.equal(isSupportedPushToken({ platform: 'web', token: '  ' }), false);
  assert.equal(isSupportedPushToken({ platform: 'web' }), false);
  assert.equal(isSupportedPushToken(null), false);
});
