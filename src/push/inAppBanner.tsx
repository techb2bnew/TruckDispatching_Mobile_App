import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PressScale } from '../components/ui';
import * as Haptics from '../lib/haptics';
import { navigationRef } from '../lib/router';
import { useThemed, type Palette } from '../theme';

export type PushKind = 'call' | 'broker' | 'driver_chat' | 'tracking';
export interface BannerData { id: number; kind: PushKind; title: string; body: string; data: Record<string, string | undefined> }

/** Every push type has a default line, because broker and tracking pushes may arrive as data only. */
const DEFAULTS: Record<PushKind, { title: string; body: string; icon: string }> = {
  call: { title: 'Incoming call', body: 'A driver is calling you', icon: 'call' },
  broker: { title: 'Broker replied', body: 'You have a new message in your inbox', icon: 'mail' },
  driver_chat: { title: 'Driver message', body: 'Your driver sent you a message', icon: 'chatbubble' },
  tracking: { title: 'Shipment update', body: 'There is news on one of your shipments', icon: 'navigate' },
};

type Listener = (b: BannerData) => void;
let listener: Listener | null = null;
let nextId = 1;

/** Shows the in-app banner for a push that arrived while the app is open. */
export function showPushBanner(kind: PushKind, data: Record<string, string | undefined>, title?: string, body?: string) {
  listener?.({ id: nextId++, kind, data, title: title || DEFAULTS[kind].title, body: body || DEFAULTS[kind].body });
}

/** Opens the screen a push points to. Shared by notification taps and the in-app banner. */
export function openPush(kind: string | undefined, d: Record<string, string | undefined>) {
  if (!navigationRef.isReady()) return;
  if (kind === 'call' && d.callId) navigationRef.navigate('IncomingCall', { callId: d.callId, driverId: d.driverId, loadId: d.loadId });
  else if (kind === 'broker' && d.sessionId) navigationRef.navigate('MailThread', { id: d.sessionId });
  else if ((kind === 'tracking' || kind === 'driver_chat') && d.slug) navigationRef.navigate('TrackingDetail', { slug: d.slug });
}

// ---------------------------------------------------------------- driver alert popup
// A delay or a new ETA from the driver (push `driver_chat` with `alert`) is something the dispatcher must act on (tell the broker,
// re-plan), so it is a popup that stays until it is closed, not a banner that slides away.
interface AlertData { id: number; title: string; body: string; data: Record<string, string | undefined> }
let alertListener: ((a: AlertData) => void) | null = null;

/** Shows the driver-alert popup for a push that arrived while the app is open. */
export function showDriverAlert(data: Record<string, string | undefined>, title?: string, body?: string) {
  alertListener?.({ id: nextId++, data, title: title || 'Driver alert', body: data.text || body || 'Your driver reported a change on the trip' });
}

export function DriverAlertPopup() {
  const [alert, setAlert] = useState<AlertData | null>(null);
  useEffect(() => {
    alertListener = (a) => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setAlert(a);
    };
    return () => { alertListener = null; };
  }, []);
  const close = () => setAlert(null);
  return (
    <ConfirmDialog
      visible={!!alert}
      icon="warning-outline"
      title={alert?.title ?? ''}
      message={alert?.body}
      confirmLabel="View shipment"
      cancelLabel="Close"
      onCancel={close}
      onConfirm={() => { const a = alert; close(); if (a) openPush('driver_chat', a.data); }}
    />
  );
}

const SHOW_MS = 5000;

/** Slides in from the top for a few seconds. Tap opens the thing the push is about. */
export function InAppBanner() {
  const [t, s] = useThemed(styles);
  const { top } = useSafeAreaInsets();
  const [banner, setBanner] = useState<BannerData | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setBanner(null);
  }, []);

  useEffect(() => {
    listener = (b) => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setBanner(b);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(hide, SHOW_MS);
    };
    return () => { listener = null; if (timer.current) clearTimeout(timer.current); };
  }, [hide]);

  if (!banner) return null;
  const icon = DEFAULTS[banner.kind].icon;
  return (
    <Animated.View key={banner.id} entering={FadeInUp.duration(250)} exiting={FadeOutUp.duration(200)} style={[s.wrap, { top: top + 8 }]} pointerEvents="box-none">
      <PressScale onPress={() => { const b = banner; hide(); openPush(b.kind, b.data); }}>
        <View style={s.card}>
          <View style={s.icon}><Ionicons name={icon as 'mail'} size={20} color={t.accent} /></View>
          <View style={s.text}>
            <Text style={s.title} numberOfLines={1}>{banner.title}</Text>
            <Text style={s.body} numberOfLines={2}>{banner.body}</Text>
          </View>
        </View>
      </PressScale>
    </Animated.View>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    wrap: { position: 'absolute', left: 12, right: 12, zIndex: 100, elevation: 20 },
    card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 20, borderWidth: 1, borderColor: t.glassBorder, backgroundColor: t.isDark ? '#0e1c38' : '#ffffff', shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
    icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: t.press },
    text: { flex: 1 },
    title: { color: t.ink, fontSize: 15, fontWeight: '800' },
    body: { color: t.dim, fontSize: 13, marginTop: 2 },
  });
