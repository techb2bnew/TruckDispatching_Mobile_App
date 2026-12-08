import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { friendlyError, getDriverMap, listMyLoads, lookupNumber, type CallType, type Driver, type DriverNumber, type MyLoad } from '../api';
import { LinearGradient } from '../components/Gradient';
import { Glass, Screen } from '../components/glass';
import { DriverList } from '../components/Pickers';
import { Header, PressScale } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import * as Haptics from '../lib/haptics';
import { placeLabel } from '../lib/loadFormat';
import { callHref } from '../lib/callHref';
import { router, useLocalSearchParams } from '../lib/router';
import { radius, useThemed, type Palette } from '../theme';

/** New call: a broker (about a load, or say the load on the call) or a driver (about a load). */
export default function Dialer() {
  const [t, s] = useThemed(styles);
  const params = useLocalSearchParams<{ number?: string }>();
  const [mode, setMode] = useState<'keypad' | 'contacts'>('keypad');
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
    router.replace(type === 'BROKER'
      ? callHref({ type, loadId })
      : callHref({ type, loadId, driverId: driver?.id, truckId: driver?.truckId }));
  };

  const modeSwitch = (
    <Glass radius={radius.pill} lite style={s.seg}>
      {(['keypad', 'contacts'] as const).map((k) => (
        <Pressable key={k} onPress={() => setMode(k)} style={s.segItem}>
          {mode === k ? (
            <LinearGradient colors={[t.accentGrad[0], t.accentGrad[1]]} style={s.segOn}>
              <Text style={[s.segText, { color: t.onAccent }]}>{k === 'keypad' ? 'Keypad' : 'Contacts'}</Text>
            </LinearGradient>
          ) : (
            <View style={s.segOn}><Text style={s.segText}>{k === 'keypad' ? 'Keypad' : 'Contacts'}</Text></View>
          )}
        </Pressable>
      ))}
    </Glass>
  );

  if (mode === 'keypad') {
    return (
      <Screen>
        <Header title="New call" subtitle="Dial a broker or driver number" />
        <View style={s.modeWrap}>{modeSwitch}</View>
        <Keypad rows={rows} initialNumber={params.number} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title="New call" subtitle="Calls to the AI broker or driver, inside this app" />
      <View style={s.modeWrap}>{modeSwitch}</View>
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

const KEYS = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['*', ''], ['0', '+'], ['#', '']] as const;
const digitsOf = (v?: string | null) => (v ?? '').replace(/\D/g, '');
const prettyNumber = (d: string) => (d.length > 6 ? `${d.slice(0, d.length - 7)}${d.length > 7 ? ' ' : ''}${d.slice(-7, -4)}-${d.slice(-4)}` : d).trim();

interface Match { key: string; type: CallType; name: string; sub: string; phone: string }

/** A full number is at least a 7-digit local number; the server decides whether anyone answers it. */
const MIN_DIGITS = 7;

/**
 * Phone-style dial pad. Any broker or driver number works: pressing Call asks the server who owns the digits.
 * The list under the number is only a helper (loads in progress and the roster); it is never required.
 */
function Keypad({ rows, initialNumber }: { rows: MyLoad[]; initialNumber?: string }) {
  const [t, s] = useThemed(styles);
  const [num, setNum] = useState(digitsOf(initialNumber));
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [rosterError, setRosterError] = useState<string | undefined>();
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<DriverNumber | undefined>();
  const [driverLoad, setDriverLoad] = useState<string | undefined>();
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | undefined>();

  useEffect(() => {
    getDriverMap().then((m) => setDrivers([...m.values()])).catch((e) => setRosterError(friendlyError(e)));
  }, []);

  const contacts = useMemo<Match[]>(() => {
    const out: Match[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      const l = r.load;
      const phone = l?.contact?.phone;
      if (!l || !phone || seen.has(r.session.loadId)) continue;
      seen.add(r.session.loadId);
      out.push({ key: `b-${r.session.loadId}`, type: 'BROKER', name: l.company?.name ?? 'Broker', sub: `${l.id} · ${r.booked ? 'Booked' : 'Negotiating'}`, phone });
    }
    for (const d of drivers) if (d.phone) out.push({ key: `d-${d.id}`, type: 'DRIVER', name: d.name, sub: d.id, phone: d.phone });
    return out;
  }, [rows, drivers]);

  const matches = useMemo(() => (num.length < 2 ? [] : contacts.filter((c) => digitsOf(c.phone).includes(num)).slice(0, 6)), [contacts, num]);
  const ok = num.length >= MIN_DIGITS && !looking;

  const reset = () => { setFound(undefined); setNotice(undefined); };
  const press = (k: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (/\d/.test(k)) { setNum((n) => (n.length < 15 ? n + k : n)); reset(); }
  };
  const back = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setNum((n) => n.slice(0, -1)); reset(); };
  const fillFrom = (m: Match) => { setNum(digitsOf(m.phone)); reset(); };

  const call = async () => {
    if (!ok) return;
    setLooking(true);
    setNotice(undefined);
    try {
      const hit = await lookupNumber(num);
      if (!hit) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setFound(undefined);
        setNotice({ text: 'The number you have dialed is not in service.', error: true });
        return;
      }
      if (hit.type === 'BROKER') {
        router.replace(callHref({ type: 'BROKER', companyId: hit.companyId, dialed: num, companyName: hit.name, contactName: hit.contactName }));
        return;
      }
      // Driver: the server needs to know which load the call is about.
      setFound(hit);
      if (!driverLoad) {
        setNotice({ text: rows.length ? 'Which load is this driver call about? Pick one, then press Call.' : 'A driver call needs a load. Start a negotiation first.' });
        return;
      }
      router.replace(callHref({ type: 'DRIVER', loadId: driverLoad, driverId: hit.driverId, truckId: hit.truckId }));
    } catch (e) {
      setNotice({ text: friendlyError(e), error: true });
    } finally {
      setLooking(false);
    }
  };

  return (
    <View style={s.padRoot}>
      <View style={s.display}>
        <Text style={s.number} numberOfLines={1} adjustsFontSizeToFit>{num ? prettyNumber(num) : ' '}</Text>
        {num ? (
          <Pressable onPress={back} onLongPress={() => { setNum(''); reset(); }} hitSlop={12} style={s.backBtn}>
            <Ionicons name="backspace-outline" size={26} color={t.muted} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView style={s.matchBox} contentContainerStyle={s.matchContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {notice ? <Text style={[s.hint, notice.error && { color: t.rose }]}>{notice.text}</Text> : null}
        {found ? (
          <>
            <View style={[s.matchRow, { borderColor: t.accent }]}>
              <Ionicons name="person-outline" size={18} color={t.accent} />
              <View style={{ flex: 1 }}>
                <Text style={s.loadName} numberOfLines={1}>{found.name}</Text>
                <Text style={s.loadSub} numberOfLines={1}>Driver · {found.driverId} · {found.phone}</Text>
              </View>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.loadChips}>
              {rows.map((r) => (
                <Pressable key={r.session.id} onPress={() => setDriverLoad(r.session.loadId)} style={[s.chip, driverLoad === r.session.loadId && { backgroundColor: t.accent, borderColor: t.accent }]}>
                  <Text style={[s.chipText, driverLoad === r.session.loadId && { color: t.onAccent }]}>{r.load?.id ?? r.session.loadId}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </>
        ) : (
          <>
            {rosterError ? <Text style={[s.hint, { color: t.rose }]}>{rosterError}</Text> : null}
            {matches.map((m) => (
              <Pressable key={m.key} onPress={() => fillFrom(m)} style={s.matchRow}>
                <Ionicons name={m.type === 'BROKER' ? 'briefcase-outline' : 'person-outline'} size={18} color={t.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={s.loadName} numberOfLines={1}>{m.name}</Text>
                  <Text style={s.loadSub} numberOfLines={1}>{m.type === 'BROKER' ? 'Broker' : 'Driver'} · {m.sub} · {m.phone}</Text>
                </View>
              </Pressable>
            ))}
          </>
        )}
      </ScrollView>

      <View style={s.grid}>
        {KEYS.map(([k, sub]) => (
          <Pressable key={k} onPress={() => press(k)} style={({ pressed }) => [s.key, pressed && { backgroundColor: t.press }]}>
            <Text style={s.keyNum}>{k}</Text>
            {sub ? <Text style={s.keySub}>{sub}</Text> : null}
          </Pressable>
        ))}
      </View>

      <PressScale onPress={call} style={[s.padCall, !ok && s.dim]}>
        <LinearGradient colors={['#6ee7b7', '#10b981']} style={s.callBtn}>
          {looking ? <ActivityIndicator color="#fff" /> : <Ionicons name="call" size={26} color="#fff" />}
          <Text style={s.callText}>{looking ? 'Calling…' : 'Call'}</Text>
        </LinearGradient>
      </PressScale>
    </View>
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
            {[l?.id ?? r.session.loadId, l ? `${placeLabel(l.trip.origin)} → ${placeLabel(l.trip.destination)}` : null].filter(Boolean).join(' · ')}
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
    modeWrap: { paddingHorizontal: 16, paddingTop: 6 },
    padRoot: { flex: 1, paddingHorizontal: 20, paddingBottom: 28 },
    display: { flexDirection: 'row', alignItems: 'center', height: 64, marginTop: 8 },
    number: { flex: 1, color: t.ink, fontSize: 36, fontWeight: '300', textAlign: 'center', letterSpacing: 1 },
    backBtn: { position: 'absolute', right: 0 },
    matchBox: { height: 210, flexGrow: 0 },
    matchContent: { gap: 8, paddingVertical: 4 },
    matchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: t.chipBorder, backgroundColor: t.chipBg },
    loadPick: { gap: 6 },
    loadChips: { gap: 8 },
    chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: t.chipBorder, backgroundColor: t.chipBg },
    chipText: { color: t.accent, fontWeight: '800', fontSize: 12 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 8 },
    key: { width: '33.33%', height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: 34 },
    keyNum: { color: t.ink, fontSize: 30, fontWeight: '400' },
    keySub: { color: t.muted, fontSize: 10, fontWeight: '700', letterSpacing: 2 },
    padCall: { alignSelf: 'center', width: 180, marginTop: 8 },
    footer: { padding: 16, paddingBottom: 28 },
    callBtn: { height: 58, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
    callText: { color: '#fff', fontWeight: '900', fontSize: 17 },
  });
