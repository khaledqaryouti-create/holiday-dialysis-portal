import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safePushPayload, safePushText, vapidConfigured, webSubscriptionProblems } from '../../src/domain/push.js';

test('push text keeps request numbers and drops identifier-shaped tokens', () => {
  assert.equal(safePushText('HD-2026-01018 was submitted.'), 'HD-2026-01018 was submitted.');
  assert.match(safePushText('ID 1234567890 on file'), /\[hidden\]/);
  assert.doesNotMatch(safePushText('ID 1234567890 on file'), /1234567890/);
  assert.match(safePushText('See MRN 248211 please'), /MRN \[hidden\]/);
  assert.match(safePushText('See MRN:248211 please'), /MRN \[hidden\]/);
  assert.equal(safePushPayload({ title: 'Request confirmed', message: 'HD-2026-01018 was approved.', requestId: 'abc' }).requestId, 'abc');
});

test('web subscription validation requires an https endpoint and keys', () => {
  assert.deepEqual(webSubscriptionProblems({}), {
    endpoint: 'The push subscription is not valid.',
    p256dh: 'The push subscription is not valid.',
    auth: 'The push subscription is not valid.',
  });
  assert.deepEqual(webSubscriptionProblems({
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    keys: { p256dh: 'aaa', auth: 'bbb' },
  }), {});
});

test('VAPID is off unless public key, private key and subject are all set', () => {
  assert.equal(vapidConfigured({}), false);
  assert.equal(vapidConfigured({ publicKey: 'a', privateKey: 'b', subject: '' }), false);
  assert.equal(vapidConfigured({ publicKey: 'a', privateKey: 'b', subject: 'mailto:it@example.com' }), true);
});
