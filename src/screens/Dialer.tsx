import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { friendlyError, listMyLoads, type CallType, type Driver, type MyLoad } from '../api';
import { LinearGradient } from '../components/Gradient';
import { Glass, Screen } from '../components/glass';
import { DriverList } from '../components/Pickers';
import { Header, PressScale } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { placeLabel } from '../lib/loadFormat';
import { router } from '../lib/router';
import { radius, useThemed, type Palette } from '../theme';

/** New call: a broker (about a load, or say the load on the call) or a driver (about a load). */
export default function Dialer() {
  const [t, s] = useThemed(styles);
  const [type, setType] = useState<CallType>('BROKER');
  const [loadId, setLoadId] = useState<string | undefined>();
  const [driver, setDriver] = useState<Driver | undefined>();
  const mine = useAsync(listMyLoads, []);
  const rows = mine.data ?? [];
  const choices = rows; // loads in negotiation or booked
  const ok = !!loadId && (type === 'BROKER' || !!driver); // the server rejects a driver call without a load

  const pickType = (k: CallType) => setType(k);

  const call = () => {
    if (!ok) return;
    // Both calls are real voice calls (microphone and speaker); the backend runs the driver one.
    const q = (o: Record<string, string | undefined>) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&');
    router.replace(type === 'BROKER'
      ? `/voice?${q({ loadId })}`
      : `/voice?${q({ loadId, driverId: driver?.id, truckId: driver?.truckId ?? undefined, driverName: driver?.name })}`);
  };

  return (
    <Screen>
      <Header title="New call" subtitle="Calls to the AI broker or driver, inside this app" />
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Glass radius={radius.pill} lite style={s.seg}>
          {(['BROKER', 'DRIVER'] as const).map((k) => (
            <Pressable key={k} onPress={() => pickType(k)} style={s.segItem}>
              {type === k ? (
                <LinearGradient colors={[t.accentGrad[0], t.accentGrad[1]]} style={s.segOn}>
                  <Text style={[s.segText, { color: t.onAccent }]}>{k === 'BROKER' ? 'Broker' : 'Driver'}</Text>
                </LinearGradient>
              ) : (
                <View style={s.segOn}><Text style={s.segText}>{k === 'BROKER' ? 'Broker' : 'Driver'}</Text></View>
              )}
            </Pressable>
          ))}
        </Glass>

        <Text style={s.label}>{type === 'BROKER' ? 'Broker (pick a load)' : 'Load (negotiating or booked)'}</Text>
        {mine.loading && !mine.data ? (
          <ActivityIndicator color={t.accent} />
        ) : mine.error ? (
          <Text style={s.error}>{friendlyError(mine.error)}</Text>
        ) : choices.length === 0 ? (
          <Text style={s.hint}>{type === 'BROKER' ? 'No loads in negotiation or booked yet. Start a negotiation first.' : 'No loads yet. A driver call needs a load.'}</Text>
        ) : (
          <View style={s.list}>
            {choices.map((r) => <LoadRow key={r.session.id} r={r} on={r.session.loadId === loadId} onPress={() => setLoadId(r.session.loadId)} />)}
          </View>
        )}
        {type === 'DRIVER' && (
          <>
            <Text style={s.label}>Driver (from the roster)</Text>
            <DriverList value={driver?.id} onChange={setDriver} />
          </>
        )}
      </ScrollView>

      <View style={s.footer}>
        <PressScale onPress={call} style={!ok && s.dim}>
          <LinearGradient colors={['#6ee7b7', '#10b981']} style={s.callBtn}>
            <Ionicons name="call" size={26} color="#fff" />
            <Text style={s.callText}>Call</Text>
          </LinearGradient>
        </PressScale>
      </View>
    </Screen>
  );
}

function LoadRow({ r, on, onPress }: { r: MyLoad; on: boolean; onPress: () => void }) {
  const [t, s] = useThemed(styles);
  const l = r.load;
  return (
    <PressScale onPress={onPress} scale={0.98}>
      <Glass radius={16} lite strong={on} style={[s.loadRow, on && { borderColor: t.accent }]}>
        <View style={{ flex: 1 }}>
          <Text style={s.loadName} numberOfLines={1}>{l?.company?.name ?? 'Broker'}</Text>
          <Text style={s.loadSub} numberOfLines={1}>
            {[l?.referenceId ?? r.session.loadId, l ? `${placeLabel(l.trip.origin)} → ${placeLabel(l.trip.destination)}` : null].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Text style={[s.loadTag, { color: r.booked ? t.green : t.amber }]}>{r.booked ? 'Booked' : 'Negotiating'}</Text>
      </Glass>
    </PressScale>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    content: { padding: 16, gap: 14, paddingBottom: 24 },
    seg: { flexDirection: 'row', padding: 4 },
    segItem: { flex: 1 },
    segOn: { paddingVertical: 10, alignItems: 'center', borderRadius: radius.pill },
    segText: { color: t.ink, fontWeight: '800' },
    label: { color: t.dim, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1.2 },
    error: { color: t.rose },
    hint: { color: t.muted, fontSize: 13 },
    list: { gap: 8 },
    loadRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
    loadName: { color: t.ink, fontWeight: '800' },
    loadSub: { color: t.muted, fontSize: 12, marginTop: 1 },
    loadTag: { fontSize: 11, fontWeight: '800' },
    dim: { opacity: 0.35 },
    footer: { padding: 16, paddingBottom: 28 },
    callBtn: { height: 58, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
    callText: { color: '#fff', fontWeight: '900', fontSize: 17 },
  });
