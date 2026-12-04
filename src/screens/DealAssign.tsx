import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  friendlyError, getBrokerSession, getDeal, getDealOptions, getDriverMap, getRecommendation, getTrucks, parseTrucks, getLoadCached, listTracking, parseShipments, setDealTeam,
  type ApiLoad, type BrokerSession, type DealTeam, type OptionItem,
} from '../api';
import { LinearGradient } from '../components/Gradient';
import { Glass, Screen } from '../components/glass';
import { Header, PressScale } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { money } from '../lib/format';
import { equipmentLabel, placeLabel } from '../lib/loadFormat';
import { router, useLocalSearchParams } from '../lib/router';
import { radius, useThemed, type Palette } from '../theme';

/**
 * Pick one truck, one primary driver and an optional co-driver for a confirmed deal.
 * The server owns validation: every pick is saved with PUT /api/deals/:id/team and the
 * checks, blockers and which units are selectable come back from GET /api/deals/:id[/options].
 */
export default function DealAssign() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [t, s] = useThemed(styles);
  const [session, setSession] = useState<BrokerSession | null>(null);
  const [load, setLoad] = useState<ApiLoad | null>(null);
  const [saving, setSaving] = useState(false);
  const deal = useAsync(() => getDeal(id), [id]);
  const [slug, setSlug] = useState<string | undefined>();
  // The options list only carries ids and checks, so names and details come from the fleet lists.
  const [names, setNames] = useState<Record<string, { name: string; sub: string }>>({});
  useEffect(() => {
    Promise.all([getDriverMap().catch(() => new Map()), getTrucks().then(parseTrucks).catch(() => [])]).then(([drivers, trucks]) => {
      const m: Record<string, { name: string; sub: string }> = {};
      drivers.forEach((d, k) => {
        m[k] = { name: d.name, sub: [`HOS ${Math.floor(d.remainingHosMinutes / 60)}h ${d.remainingHosMinutes % 60}m`, [d.location?.city, d.location?.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ') };
      });
      trucks.forEach((x) => { m[x.id] = { name: x.label, sub: [x.type, x.capacityLbs ? `${x.capacityLbs.toLocaleString()} lb` : null, x.location].filter(Boolean).join(' · ') }; });
      setNames(m);
    });
  }, []);
  const options = useAsync(() => getDealOptions(id), [id]);

  useEffect(() => {
    getBrokerSession(id).then((d) => { setSession(d); return getLoadCached(d.loadId); }).then(setLoad).catch(() => {});
  }, [id]);

  // GET /api/deals/:id has no dispatch slug, so find the shipment by load id once the deal is committed.
  const loadIdOfDeal = session?.loadId;
  const committedNow = !!deal.data?.committed;
  useEffect(() => {
    if (!committedNow || !loadIdOfDeal) return;
    listTracking().then(parseShipments).then((l) => setSlug(l.find((x) => x.loadId === loadIdOfDeal)?.slug)).catch(() => {});
  }, [committedNow, loadIdOfDeal]);

  const { reload: reloadDeal } = deal;
  const { reload: reloadOptions } = options;
  const team = deal.data?.team ?? {};
  const validation = deal.data?.validation;

  const pick = useCallback(async (change: DealTeam) => {
    setSaving(true);
    try {
      await setDealTeam(id, change);
    } catch (e) {
      Alert.alert('Could not update the team', friendlyError(e));
    } finally {
      reloadDeal();
      reloadOptions();
      setSaving(false);
    }
  }, [id, reloadDeal, reloadOptions]);

  const autoPick = async () => {
    setSaving(true);
    try {
      const r = await getRecommendation(id, true);
      if (!r.found) Alert.alert('No valid team', r.reason ?? 'No truck and driver pass all checks for this load.');
    } catch (e) {
      Alert.alert('Could not auto-select', friendlyError(e));
    } finally {
      reloadDeal();
      reloadOptions();
      setSaving(false);
    }
  };

  const ready = !!team.truckId && !!team.driverId;
  const committed = !!deal.data?.committed;
  const contact = () => {
    if (!session || !team.driverId) return;
    router.push(`/chat/open?loadId=${encodeURIComponent(session.loadId)}&driverId=${encodeURIComponent(team.driverId)}${team.truckId ? `&truckId=${encodeURIComponent(team.truckId)}` : ''}&dealId=${encodeURIComponent(id)}`);
  };

  const row = (icon: 'bus-outline' | 'person-outline', o: OptionItem, chosen: boolean, onPick: () => void) => {
    const failed = o.checks.filter((c) => c.status === 'fail' || c.status === 'warn');
    const blocked = !o.selectable && !chosen;
    return (
      <PressScale key={o.id} onPress={blocked || saving ? undefined : onPick} scale={0.98} style={blocked && s.dim}>
        <Glass radius={16} lite strong={chosen} style={[s.item, chosen && { borderColor: t.accent }]}>
          <Ionicons name={icon} size={24} color={t.accent} />
          <View style={s.flex}>
            <Text style={s.name}>{names[o.id]?.name ?? o.name}</Text>
            {names[o.id]?.sub || o.sub ? <Text style={s.sub} numberOfLines={1}>{names[o.id]?.sub ?? o.sub}</Text> : null}
            {o.heldBy ? <Text style={s.sub}>Held by {o.heldBy}</Text> : o.tag ? <Text style={s.sub}>{o.tag}</Text> : null}
            {failed.map((c) => <Text key={c.key} style={[s.fail, c.status === 'warn' && { color: t.amber }]} numberOfLines={2}>{c.status === 'warn' ? '!' : '✗'} {c.detail ?? c.label}</Text>)}
          </View>
          {chosen ? <Ionicons name="checkmark-circle" size={22} color={t.green} /> : null}
        </Glass>
      </PressScale>
    );
  };

  const list = (items: OptionItem[] | undefined, icon: 'bus-outline' | 'person-outline', isChosen: (o: OptionItem) => boolean, onPick: (o: OptionItem) => void) =>
    options.loading && !options.data ? <ActivityIndicator color={t.accent} />
      : options.error ? <Text style={s.err}>{friendlyError(options.error)}</Text>
      : items?.map((o) => row(icon, o, isChosen(o), () => onPick(o)));

  return (
    <Screen>
      <Header title="Assign truck & driver" subtitle={load?.referenceId} />
      <ScrollView contentContainerStyle={s.content}>
        {load && (
          <Glass style={s.summary}>
            <Text style={s.sumTitle}>{placeLabel(load.trip.origin)} → {placeLabel(load.trip.destination)}</Text>
            <Text style={s.sub}>
              {[equipmentLabel(load), load.equipment.weightLbs ? `${load.equipment.weightLbs.toLocaleString()} lb` : null, `${load.trip.tripMiles} mi`, session?.agreedPrice ? money(session.agreedPrice) : null].filter(Boolean).join(' · ')}
            </Text>
          </Glass>
        )}

        <PressScale onPress={saving ? undefined : autoPick} style={s.auto}>
          <Ionicons name="sparkles-outline" size={16} color={t.accent} />
          <Text style={s.autoText}>Auto-select best truck & driver</Text>
        </PressScale>

        <Text style={s.label}>Truck</Text>
        {list(options.data?.trucks, 'bus-outline', (o) => o.id === team.truckId, (o) => pick({ truckId: o.id === team.truckId ? null : o.id }))}

        <Text style={s.label}>Primary driver</Text>
        {list(options.data?.drivers, 'person-outline', (o) => o.id === team.driverId, (o) => pick({ driverId: o.id === team.driverId ? null : o.id }))}

        <Text style={s.label}>Co-driver (optional)</Text>
        {list(options.data?.drivers.filter((o) => o.id !== team.driverId), 'person-outline', (o) => o.id === team.coDriverId, (o) => pick({ coDriverId: o.id === team.coDriverId ? null : o.id }))}

        {validation && validation.rows.length > 0 && (
          <Glass style={[s.warn, validation.canConfirm && { borderColor: t.green }]}>
            <Text style={[s.warnTitle, validation.canConfirm && { color: t.green }]}>Team checks · {validation.passed}/{validation.total}</Text>
            {validation.rows.map((r) => (
              <Text key={r.key} style={s.warnText}>{r.status === 'pass' ? '✓' : r.status === 'warn' ? '!' : r.status === 'pending' ? '…' : '✗'} {r.label}{r.detail && r.detail !== r.label ? ` · ${r.detail}` : ''}</Text>
            ))}
            {validation.blockers.map((b) => <Text key={b} style={[s.warnText, { color: t.rose }]}>• {b}</Text>)}
          </Glass>
        )}

        {committed && slug ? (
          <PressScale onPress={() => router.push(`/track/${encodeURIComponent(slug)}`)}>
            <LinearGradient colors={t.accentGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.btn}>
              <Text style={s.btnText}>Driver confirmed · Track shipment</Text>
            </LinearGradient>
          </PressScale>
        ) : (
          <PressScale onPress={ready ? contact : undefined} style={!ready && s.dim}>
            <LinearGradient colors={t.accentGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.btn}>
              <Text style={s.btnText}>{ready ? 'Message driver to offer the load' : 'Choose a truck and a driver'}</Text>
            </LinearGradient>
          </PressScale>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    flex: { flex: 1 },
    content: { padding: 16, gap: 10, paddingBottom: 50 },
    dim: { opacity: 0.45 },
    label: { color: t.dim, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1.2, marginTop: 8 },
    summary: { padding: 14, gap: 4 },
    sumTitle: { color: t.ink, fontWeight: '900', fontSize: 18 },
    item: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
    name: { color: t.ink, fontWeight: '800' },
    sub: { color: t.muted, fontSize: 12 },
    avail: { color: t.muted, fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
    err: { color: t.rose },
    auto: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: t.chipBorder, backgroundColor: t.chipBg },
    autoText: { color: t.accent, fontWeight: '800', fontSize: 13 },
    fail: { color: t.rose, fontSize: 11, marginTop: 2 },
    warn: { padding: 14, gap: 4, borderColor: t.amber },
    warnTitle: { color: t.amber, fontWeight: '900' },
    warnText: { color: t.ink, fontSize: 13 },
    btn: { height: 52, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', marginTop: 8 },
    btnText: { color: t.onAccent, fontWeight: '900', fontSize: 15 },
  });
