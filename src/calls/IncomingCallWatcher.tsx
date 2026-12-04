import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { ApiError, FEATURES, listCalls } from '../api';
import { navigationRef } from '../lib/router';

/**
 * How often the app asks for ringing calls while it is open on screen. The real alert is the push
 * (type "call"); this is only a fallback, so it stays slow to spare the server.
 */
const POLL_MS = 20_000;

/**
 * Foreground incoming calls (doc A8). Only while the app is open (foreground) and signed in: the timer is
 * stopped as soon as the app goes to the background, and a check runs when it comes back. A killed or
 * backgrounded app is reached by the push, never by polling. Rate limits (429) pause the polling.
 */
export function IncomingCallWatcher() {
  const shown = useRef(new Set<string>());

  useEffect(() => {
    if (!FEATURES.incomingCalls) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    let pausedUntil = 0;
    let busy = false;

    const tick = async () => {
      if (busy || Date.now() < pausedUntil || AppState.currentState !== 'active' || !navigationRef.isReady()) return;
      if (navigationRef.getCurrentRoute()?.name === 'IncomingCall') return;
      busy = true;
      try {
        const { items } = await listCalls({ status: 'RINGING', type: 'DRIVER', limit: 1 });
        const c = items[0];
        if (c && !shown.current.has(c.id)) {
          shown.current.add(c.id);
          navigationRef.navigate('IncomingCall', { callId: c.id, driverId: c.driverId ?? undefined, loadId: c.loadId ?? undefined });
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 429) pausedUntil = Date.now() + (e.retryAfterSec ?? 60) * 1000;
        // offline or not signed in yet: try again at the next tick
      } finally {
        busy = false;
      }
    };

    const start = () => {
      if (timer) return;
      timer = setInterval(tick, POLL_MS);
      tick();
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };

    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()));
    return () => { stop(); sub.remove(); };
  }, []);

  return null;
}
