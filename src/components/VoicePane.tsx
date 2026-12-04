import Ionicons from '@react-native-vector-icons/ionicons/static';
import { ConversationProvider, useConversationControls, useConversationInput, useConversationMode, useConversationStatus } from '@elevenlabs/react-native';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { PermissionsAndroid, Platform, StyleSheet, Text, View } from 'react-native';
import { AudioSession } from '@livekit/react-native';
import { friendlyError, getMe, getVoiceOpening, getVoiceToken } from '../api';
import { isCallOver } from '../api/voice';
import { tokenStore } from '../api/client';
import { Glass } from './glass';
import { PressScale } from './ui';
import { useThemed, type Palette } from '../theme';

interface Props {
  /** Driver id for a driver call; leave empty for a broker call. */
  driverId?: string;
  loadId?: string;
  /** Broker call by number: the company that answers. Used instead of a load. */
  companyId?: string;
  /** Driver calls only: the id returned by POST /api/calls (or the accepted incoming call). */
  backendCallId?: string;
  /** Driver calls: the driver's first words, from GET /api/calls/:id -> driver.opening. */
  driverOpening?: string;
  onError: (message: string) => void;
}

/**
 * Live two-way voice with the AI (ElevenLabs agent over WebRTC). The microphone streams straight into the call,
 * the app does no speech-to-text or text-to-speech. Transcripts are saved by the servers.
 */
export interface VoicePaneHandle {
  /** Ends the live voice session and resolves once it is disconnected (gives up after 3 s). */
  hangUp: () => Promise<void>;
}

export const VoicePane = forwardRef<VoicePaneHandle, Props>(function VoicePane(props, ref) {
  return (
    <ConversationProvider>
      <Inner {...props} handle={ref} />
    </ConversationProvider>
  );
});

async function micAllowed(): Promise<boolean> {
  if (Platform.OS !== 'android') return true; // iOS asks by itself the first time the mic opens
  return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) === PermissionsAndroid.RESULTS.GRANTED;
}

/** The library starts every call on the loudspeaker; calls here start on the ear speaker and the button switches. */
async function routeAudio(loud: boolean) {
  try {
    if (Platform.OS === 'ios') {
      await AudioSession.setAppleAudioConfiguration({
        audioCategory: 'playAndRecord',
        audioCategoryOptions: loud ? ['allowBluetooth', 'allowBluetoothA2DP', 'allowAirPlay', 'defaultToSpeaker'] : ['allowBluetooth', 'allowBluetoothA2DP', 'allowAirPlay'],
        audioMode: loud ? 'videoChat' : 'voiceChat',
      });
      await AudioSession.selectAudioOutput(loud ? 'force_speaker' : 'default');
    } else {
      await AudioSession.selectAudioOutput(loud ? 'speaker' : 'earpiece');
    }
  } catch (e) {
    console.log('[voice] audio route failed', e);
  }
}

function Inner({ driverId, loadId, companyId, backendCallId, driverOpening, onError, handle }: Props & { handle: React.ForwardedRef<VoicePaneHandle> }) {
  const [t, s] = useThemed(styles);
  const { startSession, endSession } = useConversationControls();
  const { status } = useConversationStatus();
  const { isSpeaking } = useConversationMode();
  const { isMuted, setMuted } = useConversationInput();
  const [starting, setStarting] = useState(true);
  const [warn, setWarn] = useState('');
  const [loud, setLoud] = useState(false);
  const started = useRef(false);
  const statusRef = useRef(status);
  statusRef.current = status;
  const endRef = useRef(endSession);
  endRef.current = endSession;
  const cid = useRef('');
  const me = useRef<{ id: string; token: string } | null>(null);
  const closing = useRef(false);

  const end = async () => {
    try {
      await endRef.current();
    } catch (e) {
      console.log('[voice] end failed', e);
    }
  };
  const hangUp = async () => {
    await end();
    const until = Date.now() + 3000;
    while (statusRef.current !== 'disconnected' && Date.now() < until) await new Promise<void>((r) => setTimeout(r, 100));
  };
  useImperativeHandle(handle, () => ({ hangUp }));

  // Always end the line when the pane goes away, whatever else happened (its own effect so no early return can skip it).
  useEffect(() => () => { end(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Broker calls: when the agent stops speaking, ask the server whether the deal is done or the load is covered.
  const isBroker = !driverId;
  const checkOver = async () => {
    if (!isBroker || closing.current || !me.current || !cid.current) return;
    if (await isCallOver({ cid: cid.current, uid: me.current.id, companyId, loadId, accessToken: me.current.token })) {
      if (closing.current) return;
      closing.current = true;
      await new Promise<void>((r) => setTimeout(r, 1200)); // let the broker's last line finish
      await hangUp();
      setWarn('The call has ended.');
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        if (!(await micAllowed())) throw new Error('Microphone permission is needed to talk on the call.');
        const tokens = await tokenStore.get();
        if (!tokens) throw new Error('Please sign in again.');
        const [{ token }, user] = await Promise.all([getVoiceToken(driverId), getMe()]);
        me.current = { id: user.id, token: tokens.accessToken };
        cid.current = `${user.id}-${Date.now()}`;
        // Both agents open with {{opening}}: the broker's line comes from /voice-demo/opening, the driver's from the call itself.
        const broker = driverId ? null : await getVoiceOpening(user.id, { loadId, companyId }, tokens.accessToken);
        const opening = driverId ? driverOpening || 'Hey dispatch, what is going on?' : broker?.opening ?? '';
        startSession({
          conversationToken: token,
          connectionType: 'webrtc',
          // The AI server reads these (not dynamicVariables) to save the call against the right student, load and call.
          customLlmExtraBody: {
            user_id: user.id,
            conversation_id: cid.current,
            token: tokens.accessToken,
            ...(companyId ? { company_id: companyId } : {}),
            ...(loadId ? { load_id: loadId } : {}),
            ...(backendCallId ? { backend_call_id: backendCallId } : {}),
          },
          dynamicVariables: opening ? { opening } : {},
          // Each brokerage speaks in its own voice (broker calls only).
          ...(broker?.voiceId ? { overrides: { tts: { voiceId: broker.voiceId } } } : {}),
          onModeChange: ({ mode }: { mode: string }) => { if (mode === 'listening') checkOver(); },
          // A server error message does not always end the call: keep the line open and only react if it really drops.
          onError: (m: string) => { console.log('[voice] error', m); setWarn(String(m)); },
          onDisconnect: (d: { reason: string; message?: string }) => {
            if (d.reason === 'error') onError(d.message || 'The voice call was cut off. Please try again.');
            else if (d.reason === 'agent') setWarn('The call has ended.');
          },
        });
      } catch (e) {
        onError(friendlyError(e));
      } finally {
        setStarting(false);
      }
    })();
  }, [driverId, loadId, companyId, backendCallId, driverOpening, onError, startSession, endSession]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (status === 'connected') routeAudio(loud); }, [status, loud]);

  const label = starting || status === 'connecting' ? 'Connecting…' : status === 'connected' ? (isSpeaking ? 'Speaking…' : 'Listening…') : 'Not connected';

  return (
    <View style={s.root}>
      <Text style={s.label}>{label}</Text>
      {warn ? <Text style={s.warn}>{warn}</Text> : null}
      <View style={s.row}>
        <PressScale onPress={() => setMuted(!isMuted)} style={s.ctrl}>
          <Glass radius={999} strong={isMuted} style={s.btn}>
            <Ionicons name={isMuted ? 'mic-off' : 'mic-outline'} size={26} color={isMuted ? t.rose : t.ink} />
          </Glass>
          <Text style={s.ctrlText}>{isMuted ? 'Muted' : 'Mute'}</Text>
        </PressScale>
        <PressScale onPress={() => setLoud((v) => !v)} style={s.ctrl}>
          <Glass radius={999} strong={loud} style={s.btn}>
            <Ionicons name={loud ? 'volume-high' : 'volume-medium-outline'} size={26} color={loud ? t.accent : t.ink} />
          </Glass>
          <Text style={s.ctrlText}>Speaker</Text>
        </PressScale>
      </View>
    </View>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    root: { alignItems: 'center', gap: 18, paddingVertical: 24 },
    label: { color: t.dim, fontSize: 16, fontWeight: '700' },
    warn: { color: t.rose, fontSize: 13, textAlign: 'center', paddingHorizontal: 24 },
    row: { flexDirection: 'row', gap: 36 },
    ctrl: { alignItems: 'center', gap: 6 },
    btn: { width: 60, height: 60, alignItems: 'center', justifyContent: 'center' },
    ctrlText: { color: t.dim, fontSize: 12, fontWeight: '700' },
  });
