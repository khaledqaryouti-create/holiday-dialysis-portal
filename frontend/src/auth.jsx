import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { ROLES } from '@domain/constants.js';
import { currentPushSubscription, unsubscribeWebPush } from './pwa.js';

/** Keep this browser's push subscription tied to whoever is signed in now. */
async function bindPushToCurrentUser() {
  try {
    const cfg = await api.get('/notifications/push-config');
    if (!cfg?.enabled) return;
    const sub = await currentPushSubscription();
    if (sub) await api.post('/notifications/push-subscribe', sub.toJSON());
  } catch {
    // Phone notifications are optional; a bind failure must not block sign-in.
  }
}

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, unread: 0, mode: 'dev', options: { dev: true } });

  const refresh = useCallback(async () => {
    try {
      const [cfg, me] = await Promise.all([api.get('/auth/config'), api.get('/auth/me').catch(() => null)]);
      setState({ loading: false, user: me?.user || null, unread: me?.unread || 0, mode: cfg.mode, options: cfg.options || { dev: cfg.mode === 'dev' } });
      if (me?.user) void bindPushToCurrentUser();
    } catch {
      setState((s) => ({ ...s, loading: false, user: null }));
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const onUnauth = () => setState((s) => ({ ...s, user: null }));
    window.addEventListener('hdp:unauthorized', onUnauth);
    return () => window.removeEventListener('hdp:unauthorized', onUnauth);
  }, []);

  const value = useMemo(() => ({
    ...state,
    refresh,
    async devLogin(userId) { await api.post('/auth/dev-login', { userId }); await refresh(); },
    async passwordLogin(username, password, clinicId = '') { await api.post('/auth/login', { username, password, clinicId }); await refresh(); },
    async logout() {
      const endpoint = await unsubscribeWebPush().catch(() => null);
      if (endpoint) await api.post('/notifications/push-unsubscribe', { endpoint }).catch(() => {});
      await api.post('/auth/logout');
      await refresh();
    },
    setUnread: (n) => setState((s) => ({ ...s, unread: n })),
  }), [state.loading, state.user, state.unread, state.mode, state.options, refresh]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);

export const roleHelpers = (user) => {
  const has = (r) => !!user?.roles?.includes(r);
  return {
    has,
    isClinicStaff: has(ROLES.CLINIC_STAFF),
    isCoordInternal: has(ROLES.COORD_INTERNAL),
    isCoordExternalKsa: has(ROLES.COORD_EXTERNAL_KSA),
    isCoordIntl: has(ROLES.COORD_INTERNATIONAL),
    isCoord: has(ROLES.COORD_INTERNAL) || has(ROLES.COORD_EXTERNAL_KSA) || has(ROLES.COORD_INTERNATIONAL),
    isAdmin: has(ROLES.IT_ADMIN),
    isProvider: has(ROLES.PROVIDER_STAFF),
    usesRequests: has(ROLES.CLINIC_STAFF) || has(ROLES.COORD_INTERNAL) || has(ROLES.COORD_EXTERNAL_KSA) || has(ROLES.COORD_INTERNATIONAL) || has(ROLES.PROVIDER_STAFF),
  };
};
