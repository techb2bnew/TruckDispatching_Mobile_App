import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { FEATURES, listCalls } from '../api';
import { navigationRef } from '../lib/router';

const POLL_MS = 4000;

/**
 * Foreground incoming calls (doc A8). While the app is open it asks the server for calls that are
 * RINGING and opens the incoming-call screen once per call. Background ringing (CallKit / ConnectionService)
 * needs push and device registration on the backend and is not part of this.
 */
export function IncomingCallWatcher() {
  const shown = useRef(new Set<string>());

  useEffect(() => {
    if (!FEATURES.incomingCalls) return;
    let stop = false;
    const tick = async () => {
      if (stop || AppState.currentState !== 'active' || !navigationRef.isReady()) return;
      if (navigationRef.getCurrentRoute()?.name === 'IncomingCall') return;
      try {
        const { items } = await listCalls({ status: 'RINGING', type: 'DRIVER', limit: 1 });
        const c = items[0];
        if (c && !shown.current.has(c.id)) {
          shown.current.add(c.id);
          navigationRef.navigate('IncomingCall', { callId: c.id, driverId: c.driverId ?? undefined, loadId: c.loadId ?? undefined });
        }
      } catch { /* offline or not signed in yet: try again next tick */ }
    };
    const h = setInterval(tick, POLL_MS);
    tick();
    return () => { stop = true; clearInterval(h); };
  }, []);

  return null;
}
