import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { acceptCall, ApiError, endCall, friendlyError, getCall, getDriverMap, getLoadCached, type ApiLoad, type Driver } from '../api';
import { PulseRings } from '../components/Bits';
import { LinearGradient } from '../components/Gradient';
import { Screen } from '../components/glass';
import { Avatar, PressScale } from '../components/ui';
import { callHref } from '../lib/callHref';
import { hueOf } from '../lib/format';
import { placeLabel } from '../lib/loadFormat';
import { router, useLocalSearchParams } from '../lib/router';
import { useThemed, type Palette } from '../theme';

const RING_TIMEOUT_SEC = 30;

/** A driver is calling the student. Accept opens the call, Decline hangs up. */
export default function IncomingCall() {
  const { callId, driverId, loadId } = useLocalSearchParams<{ callId: string; driverId?: string; loadId?: string }>();
  const [t, s] = useThemed(styles);
  const [driver, setDriver] = useState<Driver | undefined>();
  const [load, setLoad] = useState<ApiLoad | undefined>();

  useEffect(() => { if (driverId) getDriverMap().then((m) => setDriver(m.get(driverId))).catch(() => {}); }, [driverId]);
  useEffect(() => { if (loadId) getLoadCached(loadId).then(setLoad).catch(() => {}); }, [loadId]);

  // Read the call once, then count the ring down locally (no polling). Close if it already ended.
  const [left, setLeft] = useState(RING_TIMEOUT_SEC);
  useEffect(() => {
    getCall(callId)
      .then((c) => {
        if (c.status === 'ENDED' || c.status === 'MISSED') router.back();
        else if (typeof c.ringSecondsLeft === 'number') setLeft(c.ringSecondsLeft);
      })
      .catch(() => {});
  }, [callId]);
  useEffect(() => {
    if (left <= 0) { router.back(); return; }
    const h = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(h);
  }, [left]);

  const name = driver?.name ?? 'Driver';
  const [busy, setBusy] = useState(false);
  const accept = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await acceptCall(callId);
      router.replace(callHref({ callId }));
    } catch (e) {
      setBusy(false);
      if (e instanceof ApiError && e.status === 409) { router.back(); return; } // call-missed: ring already ended
      Alert.alert('Could not answer', friendlyError(e), [{ text: 'OK', onPress: () => router.back() }]);
    }
  };
  const decline = async () => {
    try { await endCall(callId, 'HANGUP'); } catch { /* already ended */ }
    router.back();
  };

  return (
    <Screen dark>
      <View style={s.root}>
        <View style={s.head}>
          <Text style={s.label}>Incoming call</Text>
          <PulseRings size={120} color={t.green}>
            <Avatar name={name} h={driver?.hue ?? hueOf(driverId ?? 'd')} size={108} />
          </PulseRings>
          <Text style={s.name}>{name}</Text>
          {load ? <Text style={s.ctx}>{load.referenceId} · {placeLabel(load.trip.origin)} → {placeLabel(load.trip.destination)}</Text> : null}
        </View>
        <View style={s.actions}>
          <View style={s.col}>
            <PressScale onPress={decline}>
              <LinearGradient colors={['#fda4af', '#f43f5e']} style={s.btn}><Ionicons name="call" size={30} color="#fff" style={s.hang} /></LinearGradient>
            </PressScale>
            <Text style={s.btnLabel}>Decline</Text>
          </View>
          <View style={s.col}>
            <PressScale onPress={accept}>
              <LinearGradient colors={['#6ee7b7', '#10b981']} style={s.btn}><Ionicons name="call" size={30} color="#fff" /></LinearGradient>
            </PressScale>
            <Text style={s.btnLabel}>Accept</Text>
          </View>
        </View>
      </View>
    </Screen>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    root: { flex: 1, justifyContent: 'space-between', alignItems: 'center', paddingTop: 110, paddingBottom: 90 },
    head: { alignItems: 'center', gap: 14, paddingHorizontal: 24 },
    label: { color: t.dim, fontSize: 15, letterSpacing: 1.5, textTransform: 'uppercase' },
    name: { color: t.ink, fontSize: 30, fontWeight: '800', marginTop: 10 },
    ctx: { color: t.muted, fontSize: 14, textAlign: 'center' },
    actions: { flexDirection: 'row', gap: 90 },
    col: { alignItems: 'center', gap: 8 },
    btn: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
    hang: { transform: [{ rotate: '135deg' }] },
    btnLabel: { color: t.dim, fontWeight: '700' },
  });
