import { AndroidAudioTypePresets, AudioSession } from '@livekit/react-native';
import { MediaStream, RTCPeerConnection, mediaDevices } from '@livekit/react-native-webrtc';
import { useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Glass, Screen } from '../components/glass';
import { Header, PressScale } from '../components/ui';
import { useThemed, type Palette } from '../theme';

/**
 * TEMPORARY debug screen (remove after the microphone problem is found).
 * Sets up the audio session like a real voice call, opens the mic with WebRTC getUserMedia, sends it through a local
 * loopback (two RTCPeerConnections in the app) and shows the capture level every 500 ms for 10 s. No ElevenLabs involved.
 */
const SECONDS = 10;

export default function MicTest() {
  const [t, s] = useThemed(styles);
  const [lines, setLines] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const stop = useRef<null | (() => Promise<void>)>(null);

  useEffect(() => () => { stop.current?.(); }, []);

  const log = (l: string) => { console.log('[mictest]', l); setLines((p) => [...p.slice(-40), l]); };

  const run = async (earpiece: boolean) => {
    if (running) return;
    setRunning(true);
    setLines([]);
    const mode = earpiece ? 'WITH earpiece routing' : 'WITHOUT earpiece routing';
    log(`--- ${mode} (${Platform.OS}) ---`);
    let pc1: RTCPeerConnection | null = null;
    let pc2: RTCPeerConnection | null = null;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    const cleanup = async () => {
      if (timer) clearInterval(timer);
      timer = null;
      try { stream?.getTracks().forEach((x) => x.stop()); } catch { /* ignore */ }
      try { pc1?.close(); pc2?.close(); } catch { /* ignore */ }
      try { await AudioSession.stopAudioSession(); } catch { /* ignore */ }
      stop.current = null;
    };
    stop.current = cleanup;
    try {
      if (Platform.OS === 'android') {
        const ok = (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) === PermissionsAndroid.RESULTS.GRANTED;
        log(`mic permission: ${ok ? 'granted' : 'DENIED'}`);
        if (!ok) throw new Error('no mic permission');
      }
      // Same setup as the ElevenLabs React Native session.
      await AudioSession.configureAudio({
        android: { preferredOutputList: ['bluetooth', 'headset', 'speaker', 'earpiece'], audioTypeOptions: AndroidAudioTypePresets.communication },
        ios: { defaultOutput: 'speaker' },
      });
      await AudioSession.startAudioSession();
      log('audio session started');
      if (earpiece) {
        if (Platform.OS === 'ios') {
          await AudioSession.setAppleAudioConfiguration({ audioCategory: 'playAndRecord', audioCategoryOptions: ['allowBluetooth', 'allowBluetoothA2DP', 'allowAirPlay'], audioMode: 'voiceChat' });
          await AudioSession.selectAudioOutput('default');
        } else {
          await AudioSession.selectAudioOutput('earpiece');
        }
        log('earpiece routing applied');
      }

      stream = (await mediaDevices.getUserMedia({ audio: true })) as MediaStream;
      const track = stream.getAudioTracks()[0];
      log(`getUserMedia ok: enabled=${track?.enabled} muted=${(track as unknown as { muted?: boolean })?.muted} state=${track?.readyState}`);

      pc1 = new RTCPeerConnection({ iceServers: [] });
      pc2 = new RTCPeerConnection({ iceServers: [] });
      pc1.addEventListener('icecandidate', (e: { candidate: unknown }) => { if (e.candidate) pc2?.addIceCandidate(e.candidate as never).catch(() => {}); });
      pc2.addEventListener('icecandidate', (e: { candidate: unknown }) => { if (e.candidate) pc1?.addIceCandidate(e.candidate as never).catch(() => {}); });
      pc1.addTrack(track, stream);
      const offer = await pc1.createOffer({});
      await pc1.setLocalDescription(offer);
      await pc2.setRemoteDescription(offer);
      const answer = await pc2.createAnswer();
      await pc2.setLocalDescription(answer);
      await pc1.setRemoteDescription(answer);
      log(`speak now for ${SECONDS} s…`);

      let n = 0;
      let peak = 0;
      timer = setInterval(async () => {
        n++;
        try {
          const report = await pc1!.getStats();
          let level: number | string = 'n/a';
          let energy: number | string = 'n/a';
          let bytes: number | string = 'n/a';
          report.forEach((r: Record<string, unknown>) => {
            if (r.type === 'media-source' && r.kind === 'audio') {
              if (typeof r.audioLevel === 'number') level = Number(r.audioLevel.toFixed(4));
              if (typeof r.totalAudioEnergy === 'number') energy = Number(r.totalAudioEnergy.toFixed(5));
            }
            if (r.type === 'outbound-rtp' && (r.kind === 'audio' || r.mediaType === 'audio')) {
              if (typeof r.bytesSent === 'number') bytes = r.bytesSent;
            }
          });
          if (typeof level === 'number') peak = Math.max(peak, level);
          log(`${(n * 0.5).toFixed(1)}s  audioLevel=${level}  totalAudioEnergy=${energy}  bytesSent=${bytes}`);
        } catch (e) {
          log(`stats error: ${String(e)}`);
        }
        if (n >= SECONDS * 2) {
          log(`done. peak audioLevel=${peak} → ${peak > 0.01 ? 'MIC CAPTURES AUDIO' : 'MIC IS SILENT (level stayed ~0)'}`);
          await cleanup();
          setRunning(false);
        }
      }, 500);
    } catch (e) {
      log(`error: ${String(e)}`);
      await cleanup();
      setRunning(false);
    }
  };

  return (
    <Screen>
      <Header title="Microphone test" subtitle="Temporary debug screen" />
      <View style={s.body}>
        <Text style={s.hint}>Tap a button, then talk loudly into the phone for {SECONDS} seconds.</Text>
        <View style={s.row}>
          <PressScale onPress={() => run(true)} style={s.flex}>
            <Glass radius={24} strong style={[s.btn, running && s.dim]}><Text style={s.btnText}>With earpiece routing</Text></Glass>
          </PressScale>
          <PressScale onPress={() => run(false)} style={s.flex}>
            <Glass radius={24} strong style={[s.btn, running && s.dim]}><Text style={s.btnText}>Without routing</Text></Glass>
          </PressScale>
        </View>
        <ScrollView style={s.log} contentContainerStyle={{ padding: 12, gap: 4 }}>
          {lines.map((l, i) => <Text key={i} style={s.line}>{l}</Text>)}
        </ScrollView>
      </View>
    </Screen>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    body: { flex: 1, padding: 14, gap: 12 },
    hint: { color: t.dim, fontSize: 14 },
    row: { flexDirection: 'row', gap: 10, height: 60 },
    flex: { flex: 1 },
    btn: { height: 60, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
    btnText: { color: t.ink, fontWeight: '800', textAlign: 'center' },
    dim: { opacity: 0.5 },
    log: { flex: 1, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 16 },
    line: { color: t.ink, fontSize: 12, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  });
