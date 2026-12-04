import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import {
  friendlyError, getDriverChat, getTrackingLogs, getTrackingState, parseDriverChat, parseLogs,
  sendDispatchChat, setShipmentStatus, SHIPMENT_STEPS, stateStatus,
  type DriverConversation, type ShipmentStatus, type TrackingLog,
} from '../api';
import { DayPill } from '../components/Bits';
import { Composer } from '../components/Composer';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { LinearGradient } from '../components/Gradient';
import { Glass, Screen } from '../components/glass';
import { Header, PressScale } from '../components/ui';
import { clock, sameDay } from '../lib/format';
import { useLocalSearchParams } from '../lib/router';
import { usePushRefresh } from '../push/pushEvents';
import { radius, useThemed, type Palette } from '../theme';

/** One shipment: status, progress steps, tracking log and the driver chat (refreshed every 15 s while open). */
export default function TrackingDetail() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const [t, s] = useThemed(styles);
  const [status, setStatus] = useState<string | undefined>();
  const [logs, setLogs] = useState<TrackingLog[]>([]);
  const [chat, setChat] = useState<DriverConversation | null>(null);
  const [ask, setAsk] = useState<ShipmentStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<{ title: string; message: string } | null>(null);
  const ref = useRef<ScrollViewInstance>(null);

  const refresh = useCallback(async () => {
    const [st, lg, ch] = await Promise.allSettled([getTrackingState(slug), getTrackingLogs(slug), getDriverChat({ dispatchSlug: slug })]);
    if (st.status === 'fulfilled') setStatus(stateStatus(st.value));
    if (lg.status === 'fulfilled') setLogs(parseLogs(lg.value));
    if (ch.status === 'fulfilled') setChat(parseDriverChat(ch.value));
  }, [slug]);

  usePushRefresh(['driver_chat', 'tracking'], refresh);

  useEffect(() => {
    refresh();
    const h = setInterval(refresh, 15_000);
    return () => clearInterval(h);
  }, [refresh]);

  const msgs = chat?.messages ?? [];
  useEffect(() => { setTimeout(() => ref.current?.scrollToEnd({ animated: true }), 60); }, [msgs.length]);

  const stepIndex = SHIPMENT_STEPS.findIndex((x) => x.status === status);
  const next = SHIPMENT_STEPS[stepIndex + 1];
  const done = stepIndex === SHIPMENT_STEPS.length - 1;

  const move = async () => {
    const to = ask;
    setAsk(null);
    if (!to) return;
    setBusy(true);
    try {
      await setShipmentStatus(slug, to);
      await refresh();
    } catch (e) {
      setDialog({ title: 'Could not update status', message: friendlyError(e) });
    }
    setBusy(false);
  };

  const send = async (text: string) => {
    try {
      await sendDispatchChat({ dispatchSlug: slug, text });
      await refresh();
    } catch (e) {
      setDialog({ title: 'Could not send', message: friendlyError(e) });
    }
  };

  const incidents = useMemo(() => logs.filter((l) => /incident|delay|break|rest|fuel|issue/i.test(`${l.kind ?? ''} ${l.text}`)), [logs]);

  return (
    <Screen>
      <Header title="Shipment" subtitle={slug} />
      <KeyboardAvoidingView style={s.flex} behavior="padding">
        <ScrollView ref={ref} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Glass strong style={s.card}>
            <Text style={s.k}>Status</Text>
            <Text style={s.status}>{status ? status.replace(/_/g, ' ') : 'Waiting for the server…'}</Text>
            {SHIPMENT_STEPS.map((x, i) => (
              <View key={x.status} style={s.step}>
                <Ionicons name={i <= stepIndex ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={i <= stepIndex ? t.green : t.muted} />
                <Text style={[s.stepText, i <= stepIndex && { color: t.ink }]}>{x.label}</Text>
              </View>
            ))}
            {next && (
              <PressScale onPress={busy ? undefined : () => setAsk(next.status)} style={busy && s.dim}>
                <LinearGradient colors={t.accentGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.btn}>
                  <Text style={s.btnText}>Mark: {next.label}</Text>
                </LinearGradient>
              </PressScale>
            )}
            {done && <Text style={s.finished}>This dispatch is completed.</Text>}
          </Glass>

          {incidents.length > 0 && (
            <Glass style={[s.card, { borderColor: t.amber }]}>
              <Text style={[s.k, { color: t.amber }]}>Incidents and delays</Text>
              {incidents.slice(-5).map((l) => <Text key={l.id} style={s.logText}>• {l.text}</Text>)}
            </Glass>
          )}

          {logs.length > 0 && (
            <Glass style={s.card}>
              <Text style={s.k}>Tracking log</Text>
              {logs.slice(-12).map((l) => (
                <View key={l.id} style={s.logRow}>
                  <Text style={s.logTime}>{l.ts ? clock(l.ts) : ''}</Text>
                  <Text style={s.logText}>{l.text}</Text>
                </View>
              ))}
            </Glass>
          )}

          <Text style={s.k}>Driver chat</Text>
          {msgs.length === 0 && <Text style={s.empty}>No messages yet. The driver posts updates here during the trip.</Text>}
          {msgs.map((m, i) => (
            <View key={m.id} style={s.gap}>
              {(i === 0 || !sameDay(msgs[i - 1].ts, m.ts)) && <DayPill ts={m.ts} />}
              <View style={[s.bubble, m.from === 'me' ? s.me : s.them]}>
                <Text style={[s.bubbleText, m.from === 'me' && { color: t.onAccent }]}>{m.body}</Text>
                <Text style={[s.time, m.from === 'me' && { color: 'rgba(255,255,255,0.75)' }]}>{clock(m.ts)}</Text>
              </View>
            </View>
          ))}
        </ScrollView>
        <Composer placeholder="Message driver" onSend={send} />
      </KeyboardAvoidingView>
      <ConfirmDialog
        visible={!!ask}
        icon="navigate-circle-outline"
        title="Update shipment?"
        message={`Mark this shipment as ${SHIPMENT_STEPS.find((x) => x.status === ask)?.label.toLowerCase() ?? ''}.`}
        confirmLabel="Update"
        onCancel={() => setAsk(null)}
        onConfirm={move}
      />
      <ConfirmDialog
        visible={!!dialog}
        icon="alert-circle-outline"
        destructive
        hideCancel
        title={dialog?.title ?? ''}
        message={dialog?.message}
        confirmLabel="OK"
        onCancel={() => setDialog(null)}
        onConfirm={() => setDialog(null)}
      />
    </Screen>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    flex: { flex: 1 },
    content: { padding: 14, gap: 10 },
    dim: { opacity: 0.5 },
    card: { padding: 14, gap: 8 },
    k: { color: t.dim, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1.2, fontWeight: '800' },
    status: { color: t.ink, fontSize: 20, fontWeight: '900', textTransform: 'capitalize' },
    step: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    stepText: { color: t.muted, fontSize: 14 },
    btn: { height: 46, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', marginTop: 4 },
    btnText: { color: t.onAccent, fontWeight: '900', fontSize: 15 },
    finished: { color: t.green, fontWeight: '800' },
    logRow: { flexDirection: 'row', gap: 10 },
    logTime: { color: t.muted, fontSize: 12, width: 56 },
    logText: { color: t.ink, fontSize: 13, flex: 1 },
    empty: { color: t.muted, fontSize: 13 },
    gap: { gap: 6 },
    bubble: { maxWidth: '82%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, gap: 2 },
    me: { alignSelf: 'flex-end', backgroundColor: t.blue },
    them: { alignSelf: 'flex-start', backgroundColor: t.glassFill, borderWidth: 1, borderColor: t.glassBorder },
    bubbleText: { color: t.ink, fontSize: 15, lineHeight: 21 },
    time: { color: t.muted, fontSize: 11, alignSelf: 'flex-end' },
  });
