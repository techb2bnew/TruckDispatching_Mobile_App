import messaging, { type FirebaseMessagingTypes } from '@react-native-firebase/messaging';
import { useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { FEATURES, registerDevice, unregisterDevice } from '../api';
import { navigationRef } from '../lib/router';
import { openPush, showDriverAlert, showPushBanner, type PushKind } from './inAppBanner';
import { emitPush } from './pushEvents';

type Msg = FirebaseMessagingTypes.RemoteMessage;

/** Payloads from the backend: call {callId, driverId, loadId}, broker {sessionId}, driver_chat {slug, driverId}, tracking {slug}. */
function openFrom(msg: Msg | null) {
  if (!msg) return;
  const d = (msg.data ?? {}) as Record<string, string | undefined>;
  openPush(d.type, d);
}

/** The navigator may not be mounted yet (app opened from a killed state): wait for it. */
function openWhenReady(msg: Msg, tries = 0) {
  if (navigationRef.isReady()) openFrom(msg);
  else if (tries < 20) setTimeout(() => openWhenReady(msg, tries + 1), 250);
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
  const pending = useRef<Msg | null>(null);

  useEffect(() => {
    if (!signedIn || !pending.current) return;
    const m = pending.current;
    pending.current = null;
    const h = setTimeout(() => openWhenReady(m), 400);
    return () => clearTimeout(h);
  }, [signedIn]);

  // At app start: permission, token, listeners.
  useEffect(() => {
    if (!FEATURES.push) return;
    const subs: (() => void)[] = [];
    // Notification taps only route once the student is signed in (the signed-out stack has no such screens).
    // A tap that arrives before sign-in (app was killed) waits and opens right after sign-in.
    const route = (m: Msg | null) => {
      if (!m) return;
      if (signedInRef.current) openWhenReady(m);
      else pending.current = m;
    };
    (async () => {
      try {
        if (!(await askPermission())) return;
        const t = await messaging().getToken();
        // Copy this token into Firebase console > Messaging > Send test message to test push on this device.
        console.log(`[push] FCM token (${Platform.OS}): ${t}`);
        setToken(t);
        subs.push(messaging().onTokenRefresh((n) => { console.log(`[push] FCM token refreshed (${Platform.OS}): ${n}`); setToken(n); }));
        // App is open: the OS shows no banner, so an incoming call opens its screen and the rest get an in-app banner.
        subs.push(messaging().onMessage((m) => {
          const d = (m.data ?? {}) as Record<string, string | undefined>;
          if (!signedInRef.current) return;
          if (d.type === 'call') route(m);
          else if (d.type === 'driver_chat' && d.alert) {
            // a delay / new ETA from the driver: a popup that waits to be closed
            showDriverAlert(d, m.notification?.title, m.notification?.body);
            emitPush(d.type, d);
          } else if (d.type === 'broker' || d.type === 'driver_chat' || d.type === 'tracking') {
            showPushBanner(d.type as PushKind, d, m.notification?.title, m.notification?.body);
            emitPush(d.type, d); // open screens refresh their data
          }
        }));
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
