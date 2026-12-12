import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, webcrypto } from 'node:crypto';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

test('builds an RFC 8291 encrypted payload and VAPID authorization header', async () => {
  const { buildPushPayload } = await import('@block65/webcrypto-web-push');
  const vapidPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const vapidPublic = vapidPair.publicKey.export({ format: 'jwk' });
  const vapidPrivate = vapidPair.privateKey.export({ format: 'jwk' });
  const publicKey = Buffer.concat([
    Buffer.from([4]), Buffer.from(vapidPublic.x, 'base64url'), Buffer.from(vapidPublic.y, 'base64url')
  ]).toString('base64url');

  const clientPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const clientPublic = clientPair.publicKey.export({ format: 'jwk' });
  const p256dh = Buffer.concat([
    Buffer.from([4]), Buffer.from(clientPublic.x, 'base64url'), Buffer.from(clientPublic.y, 'base64url')
  ]).toString('base64url');
  const payload = await buildPushPayload({
    data: JSON.stringify({ title: 'Life OS', body: 'Czas na wodę.' }),
    options: { ttl: 3600, urgency: 'high' }
  }, {
    endpoint: 'https://fcm.googleapis.com/fcm/send/example',
    keys: { p256dh, auth: randomBytes(16).toString('base64url') }
  }, {
    subject: 'mailto:test@example.com', publicKey, privateKey: vapidPrivate.d
  });

  assert.equal(payload.method, 'post');
  assert.equal(payload.headers['content-encoding'], 'aes128gcm');
  assert.match(payload.headers.authorization, /^vapid t=.+, k=/);
  assert.equal(payload.body.byteLength, 4096);
});
