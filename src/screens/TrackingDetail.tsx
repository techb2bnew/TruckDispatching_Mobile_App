import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import {
  ApiError, friendlyError, getDriverChat, getTrackingSummary, parseDriverChat, sendDispatchChat, stageIndexOf, trackingAction,
  TRACKING_STAGES, type DriverConversation, type TrackingActionKey, type TrackingAlert, type TrackingSummary,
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

/** The web's one primary button: the step the trip waits for, as a server action. */
const STEP_ACTIONS: TrackingActionKey[] = ['arrive-pickup', 'picked-up', 'arrive-delivery', 'pod', 'complete'];
const HEALTH_LABEL: Record<string, string> = { ON_TRACK: 'On track', AT_RISK: 'At risk', DELAYED: 'Delayed', LATE: 'Late' };
const LEVEL_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2, info: 3 };

const minutesText = (m?: number) => {
  if (!m) return '';
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return h ? `${h}h${r ? ` ${r}m` : ''}` : `${r}m`;
};

/**
 * One shipment, the same tracking the web shows: it reads the same record from the server (GET /tracking/:slug/summary) and does
 * the same steps (POST /tracking/:slug/actions). Status and next step, alerts, the delay and the new ETA, the driver's latest
 * update, the stages, and the driver chat. Refreshed every 10 s while open and at once when a push about it arrives.
 */
export default function TrackingDetail() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const [t, s] = useThemed(styles);
  const [sum, setSum] = useState<TrackingSummary | null>(null);
  const [notReady, setNotReady] = useState(false); // 409: the trip has not started yet (the driver has not confirmed)
  const [loadError, setLoadError] = useState<string | null>(null);
  const [chat, setChat] = useState<DriverConversation | null>(null);
  const [ask, setAsk] = useState<{ action: TrackingActionKey; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<{ title: string; message: string } | null>(null);
  const ref = useRef<ScrollViewInstance>(null);

  const refresh = useCallback(async () => {
    const [sm, ch] = await Promise.allSettled([getTrackingSummary(slug), getDriverChat({ dispatchSlug: slug })]);
    if (sm.status === 'fulfilled') {
      setSum(sm.value);
      setNotReady(false);
      setLoadError(null);
    } else if (sm.reason instanceof ApiError && sm.reason.status === 409) {
      setNotReady(true);
    } else {
      setLoadError(friendlyError(sm.reason));
    }
    if (ch.status === 'fulfilled') setChat(parseDriverChat(ch.value));
  }, [slug]);

  usePushRefresh(['driver_chat', 'tracking'], refresh);

  useEffect(() => {
    refresh();
    const h = setInterval(refresh, 10_000);
    return () => clearInterval(h);
  }, [refresh]);

  const msgs = chat?.messages ?? [];
  const lastMsg = msgs.length;
  const firstLoad = useRef(true);
  useEffect(() => {
    if (!lastMsg) return;
    // on open the screen starts at the top (status first); a new message later scrolls the chat into view
    if (firstLoad.current) { firstLoad.current = false; return; }
    setTimeout(() => ref.current?.scrollToEnd({ animated: true }), 60);
  }, [lastMsg]);

  const run = async (action: TrackingActionKey) => {
    setBusy(true);
    try {
      const r = await trackingAction(slug, action);
      if (r?.summary) setSum(r.summary);
      await refresh();
    } catch (e) {
      const notNow = e instanceof ApiError && e.status === 409;
      setDialog({ title: notNow ? 'Not yet' : 'Could not update', message: notNow ? 'The trip is not at that point yet. Try again in a moment.' : friendlyError(e) });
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

  // ---- the primary button, as on the web
  const next = sum?.nextAction;
  let primary: { action: TrackingActionKey; label: string } | null = null;
  if (sum && !sum.completed && next) {
    if (next.key === 'complete') primary = sum.canComplete ? { action: 'complete', label: 'Complete shipment' } : null;
    else if (STEP_ACTIONS.includes(next.key as TrackingActionKey)) primary = { action: next.key as TrackingActionKey, label: next.label };
  }
  const alerts = [...(sum?.alerts ?? [])].sort((a, b) => (LEVEL_ORDER[a.level] ?? 9) - (LEVEL_ORDER[b.level] ?? 9));
  const health = sum?.health?.state;
  const healthColor = health === 'LATE' ? t.rose : health === 'DELAYED' || health === 'AT_RISK' ? t.amber : t.green;
  const levelColor = (a: TrackingAlert) => (a.level === 'critical' ? t.rose : a.level === 'info' ? t.blue : t.amber);
  const stage = sum ? stageIndexOf(sum) : -1;

  return (
    <Screen>
      <Header title="Shipment" subtitle={slug} />
      <KeyboardAvoidingView style={s.flex} behavior="padding">
        <ScrollView ref={ref} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          {!sum && (
            <Glass style={s.card}>
              <Text style={s.muted}>
                {notReady ? 'Tracking starts once the driver confirms the load.' : loadError ? `Could not load the shipment. ${loadError}` : 'Loading…'}
              </Text>
            </Glass>
          )}

          {sum && (
            <>
              {/* status, health, ETAs and the next step */}
              <Glass strong style={s.card}>
                <View style={s.row}>
                  <Text style={s.status}>{sum.completed ? 'Completed' : sum.statusLabel}</Text>
                  {health && !sum.completed ? (
                    <View style={[s.pill, { borderColor: healthColor }]}><Text style={[s.pillText, { color: healthColor }]}>{HEALTH_LABEL[health] ?? health}</Text></View>
                  ) : null}
                </View>
                {sum.location?.text ? <Text style={s.muted}>{sum.location.text}</Text> : null}
                {typeof sum.tripProgressPct === 'number' && (
                  <View style={s.bar}><View style={[s.barFill, { width: `${Math.min(100, Math.max(0, sum.tripProgressPct))}%`, backgroundColor: healthColor }]} /></View>
                )}
                <View style={s.facts}>
                  <Fact s={s} k="Pickup ETA" v={sum.eta?.pickup ?? 'Reached'} warn={sum.eta?.pickupLate} t={t} />
                  <Fact s={s} k="Delivery ETA" v={sum.eta?.delivery ?? '—'} warn={health === 'LATE'} t={t} />
                  <Fact s={s} k="Miles left" v={sum.miles?.remaining != null ? `${sum.miles.remaining} mi` : '—'} t={t} />
                </View>
                {sum.stalled ? (
                  <View style={[s.note, { borderColor: t.amber }]}>
                    <Ionicons name="pause-circle" size={16} color={t.amber} />
                    <Text style={s.noteText}>Truck stopped: {sum.stalled.reason}{sum.stalled.minutes ? ` (about ${minutesText(sum.stalled.minutes)})` : ''}</Text>
                  </View>
                ) : null}
                {!sum.completed && next?.description ? <Text style={s.desc}>{next.description}</Text> : null}
                {!sum.completed && next?.key === 'complete' && sum.tasks?.length ? (
                  <View style={s.gap}>
                    {sum.tasks.map((x) => (
                      <View key={x.id} style={s.step}>
                        <Ionicons name={x.done ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={x.done ? t.green : t.muted} />
                        <Text style={[s.stepText, x.done && { color: t.ink }]}>{x.label}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                {primary && (
                  <PressScale onPress={busy ? undefined : () => setAsk(primary)} style={busy && s.dim}>
                    <LinearGradient colors={t.accentGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.btn}>
                      <Text style={s.btnText}>{primary.label}</Text>
                    </LinearGradient>
                  </PressScale>
                )}
                {sum.completed && sum.result?.score != null ? <Text style={s.finished}>Shipment completed · score {sum.result.score}%</Text> : null}
              </Glass>

              {/* the driver's new ETA / delay */}
              {sum.delay && (sum.delay.minutes ?? 0) > 0 ? (
                <Glass style={[s.card, { borderColor: t.amber }]}>
                  <Text style={[s.k, { color: t.amber }]}>Delay{sum.delay.active ? ' · in progress' : ''}</Text>
                  {sum.delay.reason ? <Text style={s.body}>{sum.delay.reason}</Text> : null}
                  <View style={s.facts}>
                    <Fact s={s} k="Added" v={`+${minutesText(sum.delay.minutes)}`} t={t} />
                    <Fact s={s} k="Original ETA" v={sum.delay.originalEta ?? '—'} t={t} />
                    <Fact s={s} k="New ETA" v={sum.delay.updatedEta ?? '—'} warn t={t} />
                  </View>
                </Glass>
              ) : null}

              {/* what needs attention: the web's Alerts tab */}
              <Glass style={[s.card, alerts.length > 0 && { borderColor: levelColor(alerts[0]) }]}>
                <Text style={s.k}>Needs attention{alerts.length ? ` · ${alerts.length}` : ''}</Text>
                {alerts.length === 0 && <Text style={[s.body, { color: t.green }]}>✓ All operations are on track</Text>}
                {alerts.map((a) => (
                  <View key={a.id} style={s.alert}>
                    <Ionicons name="warning" size={16} color={levelColor(a)} />
                    <View style={s.flex}>
                      <Text style={[s.alertTitle, { color: levelColor(a) }]}>{a.title}</Text>
                      {a.text ? <Text style={s.muted}>{a.text}</Text> : null}
                      {a.id === 'broker-update' && (
                        <PressScale onPress={busy ? undefined : () => setAsk({ action: 'broker-update', label: 'Send broker update' })} style={s.chip}>
                          <Text style={s.chipText}>Send broker update</Text>
                        </PressScale>
                      )}
                      {a.id === 'check-call' && <Text style={s.hint}>Message the driver below to make the check call.</Text>}
                    </View>
                  </View>
                ))}
              </Glass>

              {/* latest driver update */}
              {sum.lastUpdate?.text ? (
                <Glass style={[s.card, sum.lastUpdate.delay && { borderColor: t.amber }]}>
                  <Text style={s.k}>Latest driver update{sum.lastUpdate.ago ? ` · ${sum.lastUpdate.ago}` : ''}</Text>
                  <Text style={s.body}>“{sum.lastUpdate.text}”</Text>
                </Glass>
              ) : null}

              {/* shipment stages */}
              <Glass style={s.card}>
                <Text style={s.k}>Shipment stages</Text>
                {TRACKING_STAGES.map((label, i) => {
                  const done = i < stage;
                  const current = i === stage;
                  return (
                    <View key={label} style={s.step}>
                      <Ionicons name={done ? 'checkmark-circle' : current ? 'radio-button-on' : 'ellipse-outline'} size={18} color={done ? t.green : current ? t.accent : t.muted} />
                      <Text style={[s.stepText, (done || current) && { color: t.ink }, current && { fontWeight: '800' }]}>{label}</Text>
                    </View>
                  );
                })}
              </Glass>

              {/* truck and driver at a glance */}
              <Glass style={s.card}>
                <Text style={s.k}>Truck and driver</Text>
                <View style={s.facts}>
                  <Fact s={s} k="Speed" v={sum.telemetry?.speed?.currentMph != null ? `${sum.telemetry.speed.currentMph} mph` : '—'} t={t} />
                  <Fact s={s} k="Fuel" v={sum.telemetry?.fuel?.pct != null ? `${Math.round(sum.telemetry.fuel.pct)}%` : '—'} warn={sum.telemetry?.fuel?.stopRequired} t={t} />
                  <Fact s={s} k="Drive hours left" v={sum.hos?.left != null ? `${Math.round(sum.hos.left * 10) / 10}h` : '—'} warn={sum.hos?.state === 'risk'} t={t} />
                </View>
                {sum.location?.nextCheckpoint?.label ? (
                  <Text style={s.muted}>Next: {sum.location.nextCheckpoint.label}{sum.location.nextCheckpoint.miles != null ? ` · ${sum.location.nextCheckpoint.miles} mi` : ''}</Text>
                ) : null}
                {sum.hos?.message ? <Text style={s.muted}>{sum.hos.message}</Text> : null}
              </Glass>
            </>
          )}

          <Text style={s.k}>Driver chat</Text>
          {msgs.length === 0 && <Text style={s.muted}>No messages yet. The driver posts updates here during the trip.</Text>}
          {msgs.map((m, i) => (
            <View key={m.id} style={s.gap}>
              {(i === 0 || !sameDay(msgs[i - 1].ts, m.ts)) && <DayPill ts={m.ts} />}
              <View style={[s.bubble, m.from === 'me' ? s.me : s.them, m.alert && { borderColor: t.amber, borderWidth: 1.5 }]}>
                {m.alert ? <Text style={[s.alertTag, { color: t.amber }]}>Driver alert</Text> : null}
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
        title={ask?.action === 'broker-update' ? 'Send broker update?' : 'Update shipment?'}
        message={ask?.action === 'broker-update' ? 'Tell the broker the new ETA of this shipment.' : ask ? `${ask.label}.` : ''}
        confirmLabel={ask?.action === 'broker-update' ? 'Send' : 'Confirm'}
        onCancel={() => setAsk(null)}
        onConfirm={() => { const a = ask; setAsk(null); if (a) run(a.action); }}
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

function Fact({ k, v, warn, s, t }: { k: string; v: string; warn?: boolean; s: ReturnType<typeof styles>; t: Palette }) {
  return (
    <View style={s.fact}>
      <Text style={s.factK}>{k}</Text>
      <Text style={[s.factV, warn && { color: t.amber }]} numberOfLines={1}>{v}</Text>
    </View>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    flex: { flex: 1 },
    content: { padding: 14, gap: 10 },
    dim: { opacity: 0.5 },
    card: { padding: 14, gap: 8 },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    k: { color: t.dim, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1.2, fontWeight: '800' },
    status: { color: t.ink, fontSize: 20, fontWeight: '900', flexShrink: 1 },
    pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
    pillText: { fontSize: 11, fontWeight: '800' },
    bar: { height: 6, borderRadius: 3, backgroundColor: t.glassFill, overflow: 'hidden' },
    barFill: { height: 6, borderRadius: 3 },
    facts: { flexDirection: 'row', gap: 10 },
    fact: { flex: 1, gap: 2 },
    factK: { color: t.muted, fontSize: 11, fontWeight: '700' },
    factV: { color: t.ink, fontSize: 14, fontWeight: '800' },
    note: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, padding: 8 },
    noteText: { color: t.ink, fontSize: 13, flex: 1 },
    desc: { color: t.dim, fontSize: 13, lineHeight: 19 },
    body: { color: t.ink, fontSize: 14, lineHeight: 20 },
    muted: { color: t.muted, fontSize: 13, lineHeight: 18 },
    hint: { color: t.dim, fontSize: 12, marginTop: 4 },
    step: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    stepText: { color: t.muted, fontSize: 14 },
    alert: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
    alertTitle: { fontSize: 14, fontWeight: '800' },
    chip: { alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: t.chipBorder, backgroundColor: t.chipBg },
    chipText: { color: t.accent, fontWeight: '800', fontSize: 12 },
    btn: { height: 46, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', marginTop: 4 },
    btnText: { color: t.onAccent, fontWeight: '900', fontSize: 15 },
    finished: { color: t.green, fontWeight: '800' },
    gap: { gap: 6 },
    bubble: { maxWidth: '82%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, gap: 2 },
    me: { alignSelf: 'flex-end', backgroundColor: t.blue },
    them: { alignSelf: 'flex-start', backgroundColor: t.glassFill, borderWidth: 1, borderColor: t.glassBorder },
    alertTag: { fontSize: 11, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 0.8 },
    bubbleText: { color: t.ink, fontSize: 15, lineHeight: 21 },
    time: { color: t.muted, fontSize: 11, alignSelf: 'flex-end' },
  });
