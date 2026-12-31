import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Icon } from '../components/Icon.jsx';
import { useLoad, Loading, ErrorBox } from '../components/ui.jsx';
import { fmtTS } from '../lib/format.js';
import { currentPushSubscription, isIos, isStandalone, subscribeWebPush, unsubscribeWebPush } from '../pwa.js';

function PhonePushCard() {
  const [cfg, setCfg] = useState(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    api.get('/notifications/push-config').then(setCfg).catch(() => setCfg({ enabled: false }));
    currentPushSubscription().then((s) => setOn(!!s)).catch(() => {});
  }, []);

  if (!cfg) return null;
  if (!cfg.enabled) {
    return (
      <div className="banner" style={{ marginBottom: 16 }}>
        <Icon name="bell" />
        <span>Phone notifications are not switched on for this portal yet. You still see updates on this page.</span>
      </div>
    );
  }

  const iosNeedsInstall = isIos() && !isStandalone();

  async function enable() {
    setBusy(true); setNote('');
    try {
      if (!('Notification' in window) || !('PushManager' in window)) {
        setNote('This browser cannot show phone notifications.');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setNote('Notifications are blocked. Allow them in the phone settings, then try again.');
        return;
      }
      const sub = await subscribeWebPush(cfg.publicKey);
      await api.post('/notifications/push-subscribe', sub.toJSON());
      setOn(true);
    } catch (e) {
      setNote(e.message || 'Could not turn on phone notifications.');
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setNote('');
    try {
      const endpoint = await unsubscribeWebPush();
      if (endpoint) await api.post('/notifications/push-unsubscribe', { endpoint });
      setOn(false);
    } catch (e) {
      setNote(e.message || 'Could not turn off phone notifications.');
    } finally { setBusy(false); }
  }

  return (
    <div className="card pad" style={{ marginBottom: 16 }}>
      <h2 style={{ marginBottom: 8 }}>Phone notifications</h2>
      <p className="muted small">The same updates as this list, without patient names or ID numbers. On iPhone, add the portal to the Home Screen first, then open it from that icon.</p>
      {iosNeedsInstall && <p className="small" style={{ marginTop: 8 }}>On iPhone: tap Share, then Add to Home Screen. Open Holiday Dialysis from the new icon, then turn notifications on.</p>}
      {note && <p className="small" style={{ marginTop: 8 }}>{note}</p>}
      <div className="row" style={{ marginTop: 12 }}>
        {on
          ? <button className="btn" disabled={busy} onClick={disable}>Turn off phone notifications</button>
          : <button className="btn primary" disabled={busy || iosNeedsInstall} onClick={enable}>Turn on phone notifications</button>}
      </div>
    </div>
  );
}

export default function NotificationsPage() {
  const { setUnread } = useAuth();
  const nav = useNavigate();
  const data = useLoad(() => api.get('/notifications'), []);
  const items = data.data?.items || [];
  const open = async (n) => {
    if (!n.read_at) { await api.post(`/notifications/${n.id}/read`).catch(() => {}); setUnread(Math.max(0, (data.data?.unread || 1) - 1)); }
    if (n.request_id) nav(`/requests/${n.request_id}`); else data.reload();
  };
  return (
    <>
      <div className="page-head">
        <div><h1>Notifications</h1><p>Status changes and reminders for requests you’re involved in. Copies are also sent by email.</p></div>
        {items.some((n) => !n.read_at) && <button className="btn" onClick={async () => { await api.post('/notifications/read-all'); setUnread(0); data.reload(); }}><Icon name="check" />Mark all as read</button>}
      </div>
      <PhonePushCard />
      <ErrorBox error={data.error} />
      {data.loading && !data.data ? <Loading /> : (
        <div className="card notes">
          {items.length ? items.map((n) => (
            <button key={n.id} className={`note ${n.read_at ? '' : 'unread'}`} onClick={() => open(n)}>
              <span className="u" /><span><b>{n.title}</b><p>{n.message}</p></span><small>{fmtTS(n.created_at)}</small>
            </button>
          )) : <div className="empty">No notifications yet.</div>}
        </div>
      )}
    </>
  );
}
