import messaging, { type FirebaseMessagingTypes } from '@react-native-firebase/messaging';
import { useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { FEATURES, registerDevice, unregisterDevice } from '../api';
import { navigationRef } from '../lib/router';

type Msg = FirebaseMessagingTypes.RemoteMessage;

/** Payloads proposed by the backend: call {callId, driverId, loadId}, broker {sessionId, loadId}, tracking {slug}. */
function openFrom(msg: Msg | null) {
  const d = (msg?.data ?? {}) as Record<string, string | undefined>;
  if (!msg || !navigationRef.isReady()) return;
  if (d.type === 'call' && d.callId) navigationRef.navigate('IncomingCall', { callId: d.callId, driverId: d.driverId, loadId: d.loadId });
  else if (d.type === 'broker' && d.sessionId) navigationRef.navigate('MailThread', { id: d.sessionId });
  else if (d.type === 'tracking' && d.slug) navigationRef.navigate('TrackingDetail', { slug: d.slug });
}

async function askPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    if (Number(Platform.Version) < 33) return true;
    return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)) === PermissionsAndroid.RESULTS.GRANTED;
  }
  const s = await messaging().requestPermission();
  return s === messaging.AuthorizationStatus.AUTHORIZED || s === messaging.AuthorizationStatus.PROVISIONAL;
}

/**
 * Asks for notification permission and gets the FCM token as soon as the app starts (before login).
 * The token is registered with the backend only while signed in, and removed again on sign out.
 */
export function PushSetup({ signedIn }: { signedIn: boolean }) {
  const [token, setToken] = useState<string | undefined>();
  const signedInRef = useRef(signedIn);
  signedInRef.current = signedIn;

  // At app start: permission, token, listeners.
  useEffect(() => {
    if (!FEATURES.push) return;
    const subs: (() => void)[] = [];
    // Notification taps only route once the student is signed in (the signed-out stack has no such screens).
    const route = (m: Msg | null) => { if (signedInRef.current) openFrom(m); };
    (async () => {
      try {
        if (!(await askPermission())) return;
        const t = await messaging().getToken();
        // Copy this token into Firebase console > Messaging > Send test message to test push on this device.
        console.log(`[push] FCM token (${Platform.OS}): ${t}`);
        setToken(t);
        subs.push(messaging().onTokenRefresh((n) => { console.log(`[push] FCM token refreshed (${Platform.OS}): ${n}`); setToken(n); }));
        subs.push(messaging().onMessage((m) => { if (m.data?.type === 'call') route(m); }));
        subs.push(messaging().onNotificationOpenedApp(route));
        route(await messaging().getInitialNotification());
      } catch (e) {
        // Firebase not configured on this build (no google-services / GoogleService-Info): push stays off.
        console.log('[push] disabled:', (e as Error)?.message);
      }
    })();
    return () => subs.forEach((u) => u());
  }, []);

  // Tell the backend about this device while signed in.
  useEffect(() => {
    if (!FEATURES.push || !token || !signedIn) return;
    registerDevice(token)
      .then(() => console.log('[push] device registered with the backend'))
      .catch((e) => console.log('[push] device registration failed:', (e as Error)?.message));
    return () => { unregisterDevice(token).catch(() => {}); };
  }, [token, signedIn]);

  return null;
}
