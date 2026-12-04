import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { ApiError, commitDeal, friendlyError, getDriverMap, getLoadCached, listBrokerSessions, type ApiLoad, type Driver } from '../api';
import { ensureThread, refreshThread, sendChat, threadKey, useChatThread } from '../chat/chatStore';
import { DayPill, SystemPill, Ticks, TypingBubble } from '../components/Bits';
import { Composer } from '../components/Composer';
import { LinearGradient } from '../components/Gradient';
import { Doodles, Glass, Screen } from '../components/glass';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { TopicChecklist } from '../components/TopicChecklist';
import { ThreadHeader } from '../components/ThreadHeader';
import { LoadChip, PressScale } from '../components/ui';
import { clock, hueOf, sameDay } from '../lib/format';
import { equipmentLabel, placeLabel, rateLabel } from '../lib/loadFormat';
import { router, useLocalSearchParams } from '../lib/router';
import { usePushRefresh } from '../push/pushEvents';
import { useThemed, type Palette } from '../theme';

export default function ChatThread() {
  const { loadId, driverId, truckId, dealId } = useLocalSearchParams<{ loadId: string; driverId: string; truckId?: string; dealId?: string }>();
  const [t, s] = useThemed(styles);
  const key = threadKey(loadId, driverId, truckId);
  const thread = useChatThread(key);
  const [driver, setDriver] = useState<Driver | undefined>();
  const [load, setLoad] = useState<ApiLoad | undefined>();
  const ref = useRef<ScrollViewInstance>(null);
  const mountedAt = useRef(Date.now());
  const [prefill, setPrefill] = useState<{ text: string; n: number } | undefined>();
  const [dialog, setDialog] = useState<{ title: string; message: string; error?: boolean } | null>(null);
  const [assigned, setAssigned] = useState(false);
  const [committing, setCommitting] = useState(false);

  useEffect(() => { ensureThread(loadId, driverId, truckId); }, [loadId, driverId, truckId]);
  useEffect(() => { getDriverMap().then((m) => setDriver(m.get(driverId))).catch(() => {}); }, [driverId]);
  useEffect(() => { getLoadCached(loadId).then(setLoad).catch(() => {}); }, [loadId]);

  // History, checklist and canAssign come from the server; refresh now and every 15 s while the screen is open.
  useEffect(() => {
    const load = () => { refreshThread(key).catch(() => {}); };
    load();
    const h = setInterval(load, 15_000);
    return () => clearInterval(h);
  }, [key]);

  usePushRefresh(['driver_chat'], () => { refreshThread(key).catch(() => {}); });

  const msgs = useMemo(() => thread?.messages ?? [], [thread?.messages]);
  const typing = !!thread?.typing;
  useEffect(() => { setTimeout(() => ref.current?.scrollToEnd({ animated: true }), 60); }, [msgs.length, typing]);

  // single tick = sent, double tick = the driver replied after it
  const lastReplyTs = useMemo(() => Math.max(0, ...msgs.filter((m) => m.from === 'driver').map((m) => m.ts)), [msgs]);

  const name = driver?.name ?? 'Driver';
  const contact = { name, title: truckId ? `Truck ${truckId}` : '', hue: driver?.hue ?? hueOf(driverId) };
  const send = (text: string) => { sendChat(key, text).catch((e) => setDialog({ title: 'Could not send', message: friendlyError(e), error: true })); };
  // Confirm driver: the server validates the team and creates the dispatch (PUT team was done on the assign screen).
  const confirmDriver = async () => {
    setCommitting(true);
    try {
      const sessionId = dealId ?? (await listBrokerSessions()).items.find((x) => x.loadId === loadId && (x.agreementConfirmed || x.confirmedAt))?.id;
      if (!sessionId) throw new Error('Open this load from Loads > Booked and choose the truck and driver first.');
      const { dispatchSlug } = await commitDeal(sessionId);
      setAssigned(true);
      if (dispatchSlug) router.replace(`/track/${encodeURIComponent(dispatchSlug)}`);
    } catch (e) {
      const blockers = e instanceof ApiError ? ((e.details as { blockers?: unknown[] } | undefined)?.blockers ?? []).filter((b): b is string => typeof b === 'string') : [];
      setDialog({ title: 'Could not confirm the driver', message: [friendlyError(e), ...blockers.map((b) => `• ${b}`)].join('\n'), error: true });
    } finally {
      setCommitting(false);
    }
  };
  const callDriver = () =>
    router.push(`/call/new?type=DRIVER&loadId=${encodeURIComponent(loadId)}&driverId=${encodeURIComponent(driverId)}${truckId ? `&truckId=${encodeURIComponent(truckId)}` : ''}`);

  return (
    <Screen>
      <Doodles />
      <KeyboardAvoidingView style={s.fill} behavior="padding">
        <ThreadHeader contact={contact} onCall={callDriver} onPressTitle={() => router.push(`/load/${loadId}`)} />
        {load && (
          <Pressable onPress={() => router.push(`/load/${load.id}`)} style={s.ctxWrap}>
            <Glass radius={16} lite style={s.ctx}>
              <LoadChip id={load.id} label={load.referenceId} />
              <Text style={s.ctxText} numberOfLines={1}>
                {placeLabel(load.trip.origin)} → {placeLabel(load.trip.destination)} · {rateLabel(load)} · {equipmentLabel(load)}
              </Text>
              <Ionicons name="chevron-forward" size={14} color={t.muted} />
            </Glass>
          </Pressable>
        )}
        <ScrollView ref={ref} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <TopicChecklist title="Driver information" topics={thread?.topics ?? null} onSuggest={(text) => setPrefill({ text, n: Date.now() })} />
          {msgs.length === 0 && !typing && <SystemPill icon="chatbubble" text={`Brief ${name} about this load`} ts={Date.now()} />}
          {msgs.map((m, i) => {
            const showDay = i === 0 || !sameDay(msgs[i - 1].ts, m.ts);
            const fresh = m.ts > mountedAt.current - 1500;
            const enter = fresh ? FadeInDown.duration(200).easing(Easing.out(Easing.quad)) : undefined;
            return (
              <View key={m.id} style={s.gap6}>
                {showDay && <DayPill ts={m.ts} />}
                {m.from === 'me' ? (
                  <Animated.View entering={enter} style={s.meWrap}>
                    <LinearGradient colors={t.meGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.bubble, s.me]}>
                      <Text style={[s.text, { color: t.onMe }]}>{m.body}</Text>
                      <View style={s.foot}>
                        <Text style={[s.time, s.timeMe]}>{clock(m.ts)}</Text>
                        <Ticks done={lastReplyTs > m.ts} color="rgba(255,255,255,0.75)" doneColor="#ffffff" />
                      </View>
                    </LinearGradient>
                  </Animated.View>
                ) : (
                  <Animated.View entering={enter} style={s.themWrap}>
                    <Glass radius={20} strong style={s.them}>
                      <View style={s.bubbleIn}>
                        <Text style={[s.text, { color: t.ink }]}>{m.body}</Text>
                        <View style={s.foot}><Text style={[s.time, { color: t.muted }]}>{clock(m.ts)}</Text></View>
                      </View>
                    </Glass>
                  </Animated.View>
                )}
              </View>
            );
          })}
          {typing && <TypingBubble />}
          {thread?.decision === 'rejected' && <SystemPill icon="close-circle" text={`${name} declined the load`} ts={Date.now()} />}
          {thread?.decision === 'accepted' && <SystemPill icon="checkmark-circle" text={`${name} accepted the load`} ts={Date.now()} />}
          <View style={s.assignWrap}>
            <PressScale onPress={thread?.canAssign && !assigned && !committing ? () => setDialog({ title: 'Confirm driver?', message: `${name} accepted the load. Confirm to assign this driver.` }) : undefined}>
              <Glass strong style={[s.assign, !thread?.canAssign && s.assignOff]}>
                <Text style={[s.assignText, !thread?.canAssign && { color: t.muted }]}>
                  {assigned ? 'Driver confirmed' : committing ? 'Confirming…' : thread?.canAssign ? 'Confirm driver' : 'Confirm driver (driver must accept and all points be covered)'}
                </Text>
              </Glass>
            </PressScale>
          </View>
        </ScrollView>
        <Composer placeholder="Message driver" onSend={send} prefill={prefill} />
      </KeyboardAvoidingView>
      <ConfirmDialog
        visible={!!dialog}
        icon={dialog?.error ? 'alert-circle-outline' : 'checkmark-circle-outline'}
        destructive={!!dialog?.error}
        hideCancel={!!dialog?.error}
        title={dialog?.title ?? ''}
        message={dialog?.message}
        confirmLabel={dialog?.error ? 'OK' : 'Confirm'}
        onCancel={() => setDialog(null)}
        onConfirm={() => { const ok = !dialog?.error; setDialog(null); if (ok) confirmDriver(); }}
      />
    </Screen>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    fill: { flex: 1 },
    ctxWrap: { marginHorizontal: 14, marginBottom: 4 },
    ctx: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 9 },
    ctxText: { color: t.dim, fontSize: 12, flex: 1 },
    scroll: { padding: 14, gap: 6 },
    gap6: { gap: 6 },
    meWrap: { alignSelf: 'flex-end', maxWidth: '82%' },
    themWrap: { alignSelf: 'flex-start', maxWidth: '82%' },
    bubble: { borderRadius: 22, paddingHorizontal: 14, paddingTop: 9, paddingBottom: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
    me: { borderBottomRightRadius: 6 },
    them: { borderBottomLeftRadius: 6 },
    bubbleIn: { paddingHorizontal: 14, paddingTop: 9, paddingBottom: 6 },
    text: { fontSize: 16, lineHeight: 22 },
    foot: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: 3, marginTop: 2 },
    time: { fontSize: 11 },
    assignWrap: { marginTop: 8 },
    assign: { paddingVertical: 14, paddingHorizontal: 14, alignItems: 'center', borderColor: t.green },
    assignOff: { borderColor: t.chipBorder, opacity: 0.7 },
    assignText: { color: t.green, fontWeight: '900', fontSize: 15, textAlign: 'center' },
    timeMe: { color: 'rgba(255,255,255,0.75)' },
  });
