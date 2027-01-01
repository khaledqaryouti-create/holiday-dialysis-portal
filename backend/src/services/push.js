// Push notifications. Best-effort: a push problem never affects the workflow.
// Web Push uses VAPID_* env vars. If they are unset, in-app notifications still work and nothing is sent to phones.
// Expo tokens remain supported for the unfinished Expo client. Store apps (phase 2) will register apns/fcm later.
import webpush from 'web-push';
import { query } from '../db/pool.js';
import { config } from '../config.js';
import { safePushPayload, vapidConfigured, webSubscriptionProblems } from '../domain/push.js';
import { validationFailed } from '../lib/errors.js';

const EXPO_URL = process.env.EXPO_PUSH_URL || 'https://exp.host/--/api/v2/push/send';
const CHUNK = 90;

let vapidReady = false;

export function webPushEnabled() {
  return vapidConfigured(config.push);
}

function ensureVapid() {
  if (!webPushEnabled() || vapidReady) return webPushEnabled();
  webpush.setVapidDetails(config.push.subject, config.push.publicKey, config.push.privateKey);
  vapidReady = true;
  return true;
}

/** Register (or refresh) an Expo / native device token for a user. */
export async function registerDevice(userId, token, platform, channel = 'expo') {
  const t = String(token || '').trim();
  if (!t || t.length > 4096) return;
  const ch = ['expo', 'apns', 'fcm'].includes(channel) ? channel : 'expo';
  const plat = ['ios', 'android', 'web'].includes(platform) ? platform : null;
  await query(
    `INSERT INTO device_token (user_id, token, platform, channel) VALUES ($1, $2, $3, $4)
     ON CONFLICT (token) DO UPDATE SET user_id = $1, platform = coalesce($3, device_token.platform),
       channel = $4, last_seen_at = now()`,
    [userId, t, plat, ch],
  );
}

export async function unregisterDevice(userId, token) {
  if (token) await query('DELETE FROM device_token WHERE user_id = $1 AND token = $2', [userId, String(token)]);
  else await query('DELETE FROM device_token WHERE user_id = $1', [userId]);
}

export async function registerWebPush(userId, body) {
  const problems = webSubscriptionProblems(body);
  if (Object.keys(problems).length) throw validationFailed(problems);
  const endpoint = String(body.endpoint).trim();
  await query(
    `INSERT INTO device_token (user_id, token, platform, channel, p256dh, auth_secret)
     VALUES ($1, $2, 'web', 'web', $3, $4)
     ON CONFLICT (token) DO UPDATE SET user_id = $1, platform = 'web', channel = 'web',
       p256dh = $3, auth_secret = $4, last_seen_at = now()`,
    [userId, endpoint, String(body.keys.p256dh).trim(), String(body.keys.auth).trim()],
  );
}

export async function unregisterWebPush(userId, endpoint) {
  if (endpoint) await query(`DELETE FROM device_token WHERE user_id = $1 AND token = $2 AND channel = 'web'`, [userId, String(endpoint)]);
}

async function sendExpo(messages) {
  for (let i = 0; i < messages.length; i += CHUNK) {
    const batch = messages.slice(i, i + CHUNK);
    let res;
    try {
      res = await fetch(EXPO_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(batch), signal: AbortSignal.timeout(10_000) });
    } catch (e) { console.error('[push] could not reach the Expo push service:', e.message); return; }
    const body = await res.json().catch(() => null);
    const data = body?.data || [];
    for (let j = 0; j < data.length; j += 1) {
      if (data[j]?.status === 'error' && /DeviceNotRegistered/i.test(data[j]?.details?.error || '')) {
        await query('DELETE FROM device_token WHERE token = $1', [batch[j].to]).catch(() => {});
      }
    }
  }
}

async function sendWeb(rows, payload) {
  if (!ensureVapid() || !rows.length) return;
  const body = JSON.stringify(payload);
  for (const row of rows) {
    try {
      await webpush.sendNotification({
        endpoint: row.token,
        keys: { p256dh: row.p256dh, auth: row.auth_secret },
      }, body, { TTL: 60 * 60 });
    } catch (e) {
      const status = e?.statusCode;
      if (status === 404 || status === 410) {
        await query('DELETE FROM device_token WHERE token = $1', [row.token]).catch(() => {});
      } else {
        console.error('[push] web push failed:', e.message);
      }
    }
  }
}

/** Push a message to all of a set of users' devices. */
export async function sendPushToUsers(userIds, { title, body, data }) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return;
  const payload = safePushPayload({ title, message: body, requestId: data?.requestId });
  const { rows } = await query(
    `SELECT token, channel, p256dh, auth_secret FROM device_token WHERE user_id = ANY($1::uuid[])`,
    [ids],
  );
  if (!rows.length) return;
  const expo = rows.filter((r) => r.channel === 'expo' || !r.channel);
  const web = rows.filter((r) => r.channel === 'web');
  if (expo.length) {
    await sendExpo(expo.map((r) => ({
      to: r.token, title: payload.title, body: payload.body, data: { requestId: payload.requestId },
      sound: 'default', priority: 'high', channelId: 'requests',
    })));
  }
  if (web.length) await sendWeb(web, payload);
}

/** Flush the push targets collected during a workflow action (mirrors flushEmails). Never throws. */
export async function flushPush(targets) {
  for (const t of targets || []) {
    try { await sendPushToUsers(t.userIds, { title: t.title, body: t.message, data: { requestId: t.requestId } }); }
    catch (e) { console.error('[push]', e.message); }
  }
}

export function pushConfigPublic() {
  return { enabled: webPushEnabled(), publicKey: webPushEnabled() ? config.push.publicKey : null };
}
