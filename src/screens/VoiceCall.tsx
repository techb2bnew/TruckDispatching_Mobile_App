import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import InCallManager from 'react-native-incall-manager';
import { WebView } from 'react-native-webview';
import { endCall, friendlyError, getLoadCached, startCall, type ApiLoad } from '../api';
import { tokenStore } from '../api/client';
import { VOICE_BASE_URL } from '../api/voice';
import { useAuth } from '../auth/AuthContext';
import { PulseRings } from '../components/Bits';
import { LinearGradient } from '../components/Gradient';
import { Glass, Screen } from '../components/glass';
import { Avatar, LoadChip, PressScale } from '../components/ui';
import { duration, hueOf } from '../lib/format';
import * as Haptics from '../lib/haptics';
import { placeLabel } from '../lib/loadFormat';
import { router, useLocalSearchParams } from '../lib/router';
import { useThemed, type Palette } from '../theme';

type Phase = 'connecting' | 'active' | 'ended' | 'error';
interface Line { id: string; mine: boolean; text: string }

/**
 * A real phone call with the AI broker: you talk, the broker talks back.
 * The microphone and the voice run in a hidden page (the agent's /voice-demo, over a WebView); this screen is the call UI.
 */
export default function VoiceCall() {
  return (
    <Screen dark>
      <Body />
    </Screen>
  );
}

function Body() {
  const [t, s] = useThemed(styles);
  const { top, bottom } = useSafeAreaInsets();
  const { user } = useAuth();
  const { loadId, driverId, truckId, driverName } = useLocalSearchParams<{ loadId?: string; driverId?: string; truckId?: string; driverName?: string }>();
  const web = useRef<WebView>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  const [allowed, setAllowed] = useState<boolean | null>(Platform.OS === 'android' ? null : true);
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>('connecting');
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false); // like a phone call: the earpiece first, the loudspeaker only when asked
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [load, setLoad] = useState<ApiLoad | undefined>();
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [endedAfter, setEndedAfter] = useState(0);
  const [attempt, setAttempt] = useState(0);
  // A driver call is a call record first (the backend runs it: briefing, assignment, transcript); the voice page then speaks for it.
  const [callId, setCallId] = useState<string | null | undefined>(driverId ? undefined : null);
  useEffect(() => {
    if (!driverId) return;
    let live = true;
    setCallId(undefined);
    startCall({ type: 'DRIVER', loadId, driverId, truckId })
      .then((c) => { if (live) setCallId(c.id); })
      .catch((e) => { if (live) { setError(friendlyError(e)); setPhase('error'); } });
    return () => { live = false; };
  }, [driverId, loadId, truckId, attempt]);
  const finishDriverCall = useCallback(() => { if (callId) endCall(callId).catch(() => {}); }, [callId]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
      title: 'Microphone',
      message: 'The app needs the microphone so you can talk on the call.',
      buttonPositive: 'Allow',
    }).then((r) => setAllowed(r === PermissionsAndroid.RESULTS.GRANTED)).catch(() => setAllowed(false));
  }, []);
  // Call audio mode: the earpiece by default (and the screen goes dark near the ear); the Speaker button switches to the loudspeaker.
  useEffect(() => {
    try {
      InCallManager.start({ media: 'audio', auto: false });
      InCallManager.setForceSpeakerphoneOn(false);
    } catch { /* audio routing is best effort */ }
    return () => { try { InCallManager.setForceSpeakerphoneOn(false); InCallManager.stop(); } catch { /* already stopped */ } };
  }, []);
  // The student's own token goes to the voice page (this phone's localhost only) so the agent can read the load they name.
  useEffect(() => { tokenStore.get().then((x) => setToken(x?.accessToken ?? null)).catch(() => setToken(null)); }, []);
  const [loadTried, setLoadTried] = useState(!loadId);
  useEffect(() => {
    if (!loadId) return;
    getLoadCached(loadId).then(setLoad).catch(() => {}).finally(() => setLoadTried(true));
  }, [loadId]);

  useEffect(() => {
    if (phase !== 'active') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [phase]);
  useEffect(() => { setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60); }, [lines.length]);

  const send = useCallback((cmd: object) => { web.current?.injectJavaScript(`window.__cmd(${JSON.stringify(cmd)});true;`); }, []);

  const onMessage = (raw: string) => {
    let m: { t?: string; v?: string; who?: string; text?: string; message?: string };
    try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'status') {
      if (m.v === 'connected') { setPhase('active'); setStartedAt(Date.now()); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); }
      else if (m.v === 'ended') { finishDriverCall(); setEndedAfter(startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0); setSpeaking(false); setPhase((p) => (p === 'error' ? p : 'ended')); }
      else if (m.v === 'error') { setError(m.message ?? 'Could not connect'); setPhase('error'); }
    } else if (m.t === 'mode') setSpeaking(m.v === 'speaking');
    else if (m.t === 'msg' && m.text) setLines((x) => [...x, { id: `${Date.now()}${x.length}`, mine: m.who === 'you', text: m.text! }]);
  };

  const hangUp = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (phase === 'active' || phase === 'connecting') send({ t: 'hangup' });
    finishDriverCall();
    router.back();
  };
  const toggleMute = () => { const v = !muted; setMuted(v); send({ t: 'mute', v }); };
  const toggleSpeaker = () => {
    const v = !speaker;
    setSpeaker(v);
    try { InCallManager.setForceSpeakerphoneOn(v); } catch { /* no audio routing on this device */ }
  };
  const retry = () => { setError(null); setPhase('connecting'); setLines([]); setAttempt((a) => a + 1); };

  const name = driverId ? (driverName ?? 'Driver') : (load?.company?.name ?? 'Broker');
  const hue = hueOf(driverId ?? load?.companyId ?? 'broker');
  const secs = phase === 'ended' ? endedAfter : startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  const status = phase === 'connecting' ? 'Calling…'
    : phase === 'error' ? 'Could not connect'
    : phase === 'ended' ? `Call ended · ${duration(secs)}`
    : `${duration(secs)}  ·  ${speaking ? 'Speaking…' : 'Listening…'}`;

  const uid = encodeURIComponent(user?.id ?? 'student');
  // The call is about the load picked in the dialer: the agent reads it from the backend, and the broker opens on it.
  const first = driverId ? `Yeah, ${driverName ?? 'this is the driver'} here. Go ahead.` : load
    ? `Hey, thanks for calling. You're looking at ${load.id}, ${placeLabel(load.trip.origin)} to ${placeLabel(load.trip.destination)}. What do you need on it?`
    : '';
  const uri = `${VOICE_BASE_URL}/voice-demo?embed=1&autostart=1&uid=${uid}`
    + `${token ? `&token=${encodeURIComponent(token)}` : ''}`
    + `${loadId ? `&load=${encodeURIComponent(loadId)}` : ''}${driverId && callId ? `&driver=${encodeURIComponent(driverId)}&callid=${encodeURIComponent(callId)}` : ''}${first ? `&first=${encodeURIComponent(first)}` : ''}`;

  return (
    <View style={[s.root, { paddingTop: top + 24, paddingBottom: bottom + 48 }]}>
      <Animated.View entering={FadeInDown.duration(400)} style={s.head}>
        <PulseRings size={phase === 'active' || phase === 'connecting' ? 104 : 88} color={phase === 'active' ? t.green : t.accent}>
          <Avatar name={name} h={hue} size={phase === 'active' || phase === 'connecting' ? 96 : 80} />
        </PulseRings>
        <Text style={s.name}>{name}</Text>
        <Text style={[s.status, phase === 'active' && { color: t.green }, phase === 'error' && { color: t.rose }]}>{status}</Text>
        {load ? <LoadChip id={load.id} label={load.referenceId ?? 'View load'} center /> : null}
        {load ? <Text style={s.ctx}>{placeLabel(load.trip.origin)} → {placeLabel(load.trip.destination)}</Text> : null}
      </Animated.View>

      <ScrollView ref={scroll} style={s.fill} contentContainerStyle={s.scroll}>
        {allowed === false && <Text style={s.hint}>Microphone permission is needed. Turn it on in the phone's app settings.</Text>}
        {phase === 'error' && (
          <View style={s.errorBox}>
            <Ionicons name="alert-circle-outline" size={40} color={t.rose} />
            <Text style={s.errorText}>{error}</Text>
            <PressScale onPress={retry} style={s.pill}><Text style={s.pillText}>Try again</Text></PressScale>
          </View>
        )}
        {phase === 'active' && lines.length === 0 && <Text style={s.hint}>The line is open. Just talk, say the load number to start.</Text>}
        {lines.map((m) => (
          <Animated.View key={m.id} entering={FadeInDown.duration(200).easing(Easing.out(Easing.quad))} style={m.mine ? s.meWrap : s.themWrap}>
            {m.mine ? (
              <LinearGradient colors={t.meGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.bubble, s.me]}>
                <Text style={[s.text, { color: t.onMe }]}>{m.text}</Text>
              </LinearGradient>
            ) : (
              <Glass radius={20} strong style={s.them}><Text style={[s.text, s.themText]}>{m.text}</Text></Glass>
            )}
          </Animated.View>
        ))}
      </ScrollView>

      {phase === 'active' && (
        <View style={s.ctrls}>
          <PressScale onPress={toggleMute} style={s.ctrl}>
            <Glass radius={999} strong={muted} style={s.ctrlBtn}><Ionicons name={muted ? 'mic-off' : 'mic-outline'} size={22} color={muted ? t.rose : t.ink} /></Glass>
            <Text style={s.ctrlText}>{muted ? 'Muted' : 'Mute'}</Text>
          </PressScale>
          <PressScale onPress={toggleSpeaker} style={s.ctrl}>
            <Glass radius={999} strong={speaker} style={s.ctrlBtn}><Ionicons name={speaker ? 'volume-high' : 'volume-medium-outline'} size={22} color={speaker ? t.accent : t.ink} /></Glass>
            <Text style={s.ctrlText}>Speaker</Text>
          </PressScale>
        </View>
      )}

      <PressScale onPress={hangUp} style={[s.endWrap, { marginBottom: bottom + 36 }]}>
        {phase === 'active' || phase === 'connecting' ? (
          <LinearGradient colors={['#fda4af', '#f43f5e']} style={s.end}>
            <Ionicons name="call" size={30} color="#fff" style={s.hangIcon} />
          </LinearGradient>
        ) : (
          <Glass radius={999} strong style={s.close}><Text style={s.closeText}>Close</Text></Glass>
        )}
      </PressScale>

      {/* The voice runs here, out of sight. Kept mounted for the whole call. */}
      {allowed && token !== undefined && loadTried && callId !== undefined && (
        <WebView
          key={attempt}
          ref={web as never}
          source={{ uri }}
          style={s.hidden}
          javaScriptEnabled
          domStorageEnabled
          mediaPlaybackRequiresUserAction={false}
          allowsInlineMediaPlayback
          mediaCapturePermissionGrantType="grant"
          originWhitelist={['http://*', 'https://*']}
          onMessage={(e) => onMessage(e.nativeEvent.data)}
          onError={(e) => { setError(`Could not open the voice page (${e.nativeEvent.description}). Is the agent running?`); setPhase('error'); }}
          onHttpError={(e) => { setError(`Voice page error ${e.nativeEvent.statusCode}`); setPhase('error'); }}
        />
      )}
    </View>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    root: { flex: 1, alignItems: 'center' },
    head: { alignItems: 'center', gap: 6, paddingHorizontal: 16 },
    name: { color: t.ink, fontSize: 24, fontWeight: '800', marginTop: 6 },
    status: { color: t.dim, fontSize: 16, fontVariant: ['tabular-nums'] },
    ctx: { color: t.muted, fontSize: 12 },
    fill: { flex: 1, alignSelf: 'stretch' },
    scroll: { padding: 14, gap: 8 },
    hint: { color: t.muted, textAlign: 'center', marginTop: 14, paddingHorizontal: 24 },
    meWrap: { alignSelf: 'flex-end', maxWidth: '82%' },
    themWrap: { alignSelf: 'flex-start', maxWidth: '82%' },
    bubble: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
    me: { borderBottomRightRadius: 6 },
    them: { borderBottomLeftRadius: 6, paddingHorizontal: 14, paddingVertical: 9 },
    text: { fontSize: 15, lineHeight: 21 },
    themText: { color: t.ink },
    errorBox: { alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 32, marginTop: 20 },
    errorText: { color: t.ink, textAlign: 'center' },
    pill: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: t.chipBorder, backgroundColor: t.chipBg },
    pillText: { color: t.accent, fontWeight: '800' },
    ctrls: { flexDirection: 'row', justifyContent: 'center', gap: 36, marginBottom: 14 },
    ctrl: { alignItems: 'center', gap: 6 },
    ctrlBtn: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center' },
    ctrlText: { color: t.dim, fontSize: 12, fontWeight: '700' },
    endWrap: { marginTop: 4 },
    end: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
    hangIcon: { transform: [{ rotate: '135deg' }] },
    close: { paddingHorizontal: 36, paddingVertical: 16 },
    closeText: { color: t.ink, fontWeight: '900', fontSize: 16 },
    hidden: { position: 'absolute', width: 1, height: 1, opacity: 0.01 },
  });
