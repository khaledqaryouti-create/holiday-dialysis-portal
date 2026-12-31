// Push notification text and subscription checks. No Node or npm imports — shared rules only.

export const PUSH_CHANNELS = Object.freeze(['expo', 'web', 'apns', 'fcm']);

const ID10 = /\b\d{10}\b/g;
const MRN = /\bMRN\s*[:#]?\s*[A-Z0-9*]{3,}\b/gi;
const PASSPORT = /\b[A-Z]{1,2}\d{6,8}\b/g;

/** Lock-screen text: keep the in-app title/body, strip identifier-shaped tokens. */
export function safePushText(value, max = 180) {
  let s = String(value ?? '').replace(/\s+/g, ' ').trim();
  s = s.replace(ID10, '[hidden]').replace(MRN, 'MRN [hidden]').replace(PASSPORT, '[hidden]');
  if (s.length > max) s = `${s.slice(0, max - 1)}…`;
  return s;
}

export function safePushPayload({ title, message, requestId } = {}) {
  return {
    title: safePushText(title, 80) || 'Holiday Dialysis Portal',
    body: safePushText(message, 180),
    requestId: requestId || null,
  };
}

export function isPushChannel(channel) {
  return PUSH_CHANNELS.includes(channel);
}

/** Browser PushSubscription JSON: endpoint + keys.p256dh + keys.auth. */
export function webSubscriptionProblems(body) {
  const endpoint = String(body?.endpoint || '').trim();
  const p256dh = String(body?.keys?.p256dh || '').trim();
  const auth = String(body?.keys?.auth || '').trim();
  const problems = {};
  if (!endpoint.startsWith('https://') || endpoint.length > 2048) problems.endpoint = 'The push subscription is not valid.';
  if (!p256dh || p256dh.length > 255) problems.p256dh = 'The push subscription is not valid.';
  if (!auth || auth.length > 255) problems.auth = 'The push subscription is not valid.';
  return problems;
}

export function vapidConfigured({ publicKey, privateKey, subject } = {}) {
  return Boolean(String(publicKey || '').trim() && String(privateKey || '').trim() && String(subject || '').trim());
}
