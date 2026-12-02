import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  getBrokerSession, getDrivers, getLoadCached, getTrucks, parseTrucks,
  type ApiLoad, type BrokerSession, type Driver, type TruckView,
} from '../api';
import { LinearGradient } from '../components/Gradient';
import { Glass, Screen } from '../components/glass';
import { Avatar, Header, PressScale } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { money } from '../lib/format';
import { equipmentLabel, placeLabel } from '../lib/loadFormat';
import { router, useLocalSearchParams } from '../lib/router';
import { radius, useThemed, type Palette } from '../theme';

/**
 * Pick one truck, one primary driver and an optional co-driver for a confirmed deal.
 * The backend has no assignment or validation API yet, so the checks below are only hints, done here.
 */
export default function DealAssign() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [t, s] = useThemed(styles);
  const [deal, setDeal] = useState<BrokerSession | null>(null);
  const [load, setLoad] = useState<ApiLoad | null>(null);
  const [truckId, setTruckId] = useState<string | undefined>();
  const [driverId, setDriverId] = useState<string | undefined>();
  const [coId, setCoId] = useState<string | undefined>();
  const trucks = useAsync(async () => parseTrucks(await getTrucks()), []);
  const drivers = useAsync(() => getDrivers({ limit: 50 }), []);

  useEffect(() => {
    getBrokerSession(id).then((d) => { setDeal(d); return getLoadCached(d.loadId); }).then(setLoad).catch(() => {});
  }, [id]);

  const driver = drivers.data?.items.find((d) => d.id === driverId);
  const truck = trucks.data?.find((x) => x.id === truckId);

  const warnings = useMemo(() => {
    const w: string[] = [];
    const need = load?.equipment.truckType ?? load?.equipment.label;
    if (truck?.type && need && !truck.type.toLowerCase().includes(need.toLowerCase()) && !need.toLowerCase().includes(truck.type.toLowerCase())) {
      w.push(`Truck type ${truck.type} may not fit ${need}.`);
    }
    if (truck?.capacityLbs && load?.equipment.weightLbs && truck.capacityLbs < load.equipment.weightLbs) {
      w.push(`Load weighs ${load.equipment.weightLbs.toLocaleString()} lb, truck carries ${truck.capacityLbs.toLocaleString()} lb.`);
    }
    if (driver && load) {
      const need = (load.trip.tripMiles / 50) * 60; // minutes at about 50 mph
      if (driver.remainingHosMinutes < need) w.push(`${driver.name} has ${Math.round(driver.remainingHosMinutes / 60)} h of drive time left, the trip needs about ${Math.round(need / 60)} h.`);
    }
    return w;
  }, [truck, driver, load]);

  const ready = !!truckId && !!driverId;
  const contact = () => {
    if (!deal || !driverId) return;
    router.push(`/chat/open?loadId=${encodeURIComponent(deal.loadId)}&driverId=${encodeURIComponent(driverId)}${truckId ? `&truckId=${encodeURIComponent(truckId)}` : ''}`);
  };

  const driverRow = (d: Driver, chosen: boolean, onPick: () => void, disabled?: boolean) => (
    <PressScale key={d.id} onPress={disabled ? undefined : onPick} scale={0.98} style={disabled && s.dim}>
      <Glass radius={16} lite strong={chosen} style={[s.item, chosen && { borderColor: t.accent }]}>
        <Avatar name={d.name} h={d.hue} size={38} />
        <View style={s.flex}>
          <Text style={s.name}>{d.name}</Text>
          <Text style={s.sub} numberOfLines={1}>
            {[`HOS ${Math.floor(d.remainingHosMinutes / 60)}h ${d.remainingHosMinutes % 60}m`, [d.location?.city, d.location?.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Text style={[s.avail, { color: d.availability === 'available' ? t.green : d.availability === 'on_load' ? t.amber : t.muted }]}>{d.availability.replace('_', ' ')}</Text>
      </Glass>
    </PressScale>
  );

  const truckRow = (x: TruckView) => (
    <PressScale key={x.id} onPress={() => setTruckId(x.id)} scale={0.98}>
      <Glass radius={16} lite strong={x.id === truckId} style={[s.item, x.id === truckId && { borderColor: t.accent }]}>
        <Ionicons name="bus-outline" size={26} color={t.accent} />
        <View style={s.flex}>
          <Text style={s.name}>{x.label}</Text>
          <Text style={s.sub} numberOfLines={1}>
            {[x.type, x.capacityLbs ? `${x.capacityLbs.toLocaleString()} lb` : null, x.location].filter(Boolean).join(' · ')}
          </Text>
        </View>
        {x.availability ? <Text style={s.avail}>{x.availability}</Text> : null}
      </Glass>
    </PressScale>
  );

  return (
    <Screen>
      <Header title="Assign truck & driver" subtitle={load?.referenceId} />
      <ScrollView contentContainerStyle={s.content}>
        {load && (
          <Glass style={s.summary}>
            <Text style={s.sumTitle}>{placeLabel(load.trip.origin)} → {placeLabel(load.trip.destination)}</Text>
            <Text style={s.sub}>
              {[equipmentLabel(load), load.equipment.weightLbs ? `${load.equipment.weightLbs.toLocaleString()} lb` : null, `${load.trip.tripMiles} mi`, deal?.agreedPrice ? money(deal.agreedPrice) : null].filter(Boolean).join(' · ')}
            </Text>
          </Glass>
        )}

        <Text style={s.label}>Truck</Text>
        {trucks.loading && !trucks.data ? <ActivityIndicator color={t.accent} /> : trucks.error ? <Text style={s.err}>{trucks.error.message}</Text> : trucks.data?.map(truckRow)}

        <Text style={s.label}>Primary driver</Text>
        {drivers.loading && !drivers.data ? <ActivityIndicator color={t.accent} /> : drivers.error ? <Text style={s.err}>{drivers.error.message}</Text> : drivers.data?.items.map((d) => driverRow(d, d.id === driverId, () => { setDriverId(d.id); if (coId === d.id) setCoId(undefined); }))}

        <Text style={s.label}>Co-driver (optional)</Text>
        {drivers.data?.items.filter((d) => d.id !== driverId).map((d) => driverRow(d, d.id === coId, () => setCoId(coId === d.id ? undefined : d.id)))}

        {warnings.length > 0 && (
          <Glass style={s.warn}>
            <Text style={s.warnTitle}>Check before you offer the load</Text>
            {warnings.map((w) => <Text key={w} style={s.warnText}>• {w}</Text>)}
          </Glass>
        )}

        <PressScale onPress={ready ? contact : undefined} style={!ready && s.dim}>
          <LinearGradient colors={t.accentGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.btn}>
            <Text style={s.btnText}>{ready ? 'Message driver to offer the load' : 'Choose a truck and a driver'}</Text>
          </LinearGradient>
        </PressScale>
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
    warn: { padding: 14, gap: 4, borderColor: t.amber },
    warnTitle: { color: t.amber, fontWeight: '900' },
    warnText: { color: t.ink, fontSize: 13 },
    btn: { height: 52, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', marginTop: 8 },
    btnText: { color: t.onAccent, fontWeight: '900', fontSize: 15 },
  });
