import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { friendlyError, getDrivers, getTrucks, parseTrucks, type Driver, type TruckView } from '../api';
import { Glass } from '../components/glass';
import { TabScreen } from '../components/TabScreen';
import { Avatar, Empty, PressScale } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { useThemed, type Palette } from '../theme';

type Seg = 'drivers' | 'trucks';
type Item = { kind: 'driver'; d: Driver } | { kind: 'truck'; x: TruckView };

const pretty = (v?: string) => (v ?? '').replace(/[_-]/g, ' ').replace(/^./, (c) => c.toUpperCase());
const hours = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m`;
const driverPlace = (d: Driver) => [d.location?.city, d.location?.state].filter(Boolean).join(', ') || d.locationId;

/** The whole fleet, whether or not a deal is ready for assignment. Cards show facts only, no match labels. */
export default function Roster() {
  const [t, s] = useThemed(styles);
  const [seg, setSeg] = useState<Seg>('drivers');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [equip, setEquip] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const drivers = useAsync(() => getDrivers({ limit: 100 }), []);
  const trucks = useAsync(async () => parseTrucks(await getTrucks()), []);
  const reloadD = drivers.reload;
  const reloadT = trucks.reload;
  useFocusEffect(useCallback(() => { reloadD(); reloadT(); }, [reloadD, reloadT]));

  const cur = seg === 'drivers' ? drivers : trucks;
  const dList = useMemo(() => drivers.data?.items ?? [], [drivers.data]);
  const tList = useMemo(() => trucks.data ?? [], [trucks.data]);

  const statuses = useMemo(
    () => [...new Set((seg === 'drivers' ? dList.map((d) => d.availability) : tList.map((x) => x.availability)).filter(Boolean) as string[])],
    [seg, dList, tList],
  );
  const equipments = useMemo(() => [...new Set(tList.map((x) => x.type).filter(Boolean) as string[])], [tList]);

  const data: Item[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (seg === 'drivers') {
      return dList
        .filter((d) => (!status || d.availability === status) && (!q || `${d.name} ${d.id} ${driverPlace(d)}`.toLowerCase().includes(q)))
        .map((d) => ({ kind: 'driver', d }));
    }
    return tList
      .filter((x) => (!status || x.availability === status) && (!equip || x.type === equip) && (!q || `${x.label} ${x.id} ${x.model ?? ''} ${x.type ?? ''} ${x.location ?? ''}`.toLowerCase().includes(q)))
      .map((x) => ({ kind: 'truck', x }));
  }, [seg, dList, tList, status, equip, query]);

  const switchSeg = (n: Seg) => { setSeg(n); setStatus(null); setEquip(null); setOpen(null); };
  const chip = (label: string, on: boolean, press: () => void) => (
    <Pressable key={label} onPress={press} style={[s.chip, on && s.chipOn]}>
      <Text style={[s.chipText, on && s.chipTextOn]}>{label}</Text>
    </Pressable>
  );

  const header = (
    <View>
      <View style={s.seg}>
        <Pressable onPress={() => switchSeg('drivers')} style={[s.segBtn, seg === 'drivers' && s.segOn]}>
          <Text style={[s.segText, seg === 'drivers' && s.segTextOn]}>Drivers{drivers.data ? ` · ${dList.length}` : ''}</Text>
        </Pressable>
        <Pressable onPress={() => switchSeg('trucks')} style={[s.segBtn, seg === 'trucks' && s.segOn]}>
          <Text style={[s.segText, seg === 'trucks' && s.segTextOn]}>Trucks{trucks.data ? ` · ${tList.length}` : ''}</Text>
        </Pressable>
      </View>
      {statuses.length > 0 || (seg === 'trucks' && equipments.length > 0) ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
          {chip('All', !status && !equip, () => { setStatus(null); setEquip(null); })}
          {statuses.map((x) => chip(pretty(x), status === x, () => setStatus(status === x ? null : x)))}
          {seg === 'trucks' ? equipments.map((x) => chip(x, equip === x, () => setEquip(equip === x ? null : x))) : null}
        </ScrollView>
      ) : null}
    </View>
  );

  const empty = cur.loading && !cur.data ? (
    <ActivityIndicator color={t.accent} style={{ marginTop: 80 }} />
  ) : cur.error ? (
    <View style={{ alignItems: 'center' }}>
      <Empty icon="cloud-offline-outline" text={friendlyError(cur.error)} />
      <PressScale onPress={cur.reload} style={s.retry}><Text style={s.retryText}>Try again</Text></PressScale>
    </View>
  ) : (
    <Empty icon={seg === 'drivers' ? 'people-outline' : 'bus-outline'} text={seg === 'drivers' ? 'No drivers found' : 'No trucks found'} />
  );

  const statusColor = (v?: string) => { const x = (v ?? '').toLowerCase(); return x === 'available' ? t.green : x === 'unavailable' ? t.rose : t.amber; };

  return (
    <TabScreen
      title="Roster"
      subtitle={seg === 'drivers' ? 'All drivers' : 'All trucks'}
      data={data}
      keyExtractor={(i: Item) => (i.kind === 'driver' ? `d${i.d.id}` : `t${i.x.id}`)}
      renderItem={({ item }) => {
        const id = item.kind === 'driver' ? `d${item.d.id}` : `t${item.x.id}`;
        const expanded = open === id;
        const toggle = () => setOpen(expanded ? null : id);
        if (item.kind === 'driver') {
          const d = item.d;
          const c = statusColor(d.availability);
          return (
            <PressScale onPress={toggle} style={s.rowWrap} scale={0.98}>
              <Glass style={s.card}>
                <View style={s.top}>
                  <Avatar name={d.name} h={d.hue} size={40} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.name} numberOfLines={1}>{d.name}</Text>
                    <Text style={s.meta}>{d.id}</Text>
                  </View>
                  <View style={[s.tag, { borderColor: c }]}><Text style={[s.tagText, { color: c }]}>{pretty(d.availability)}</Text></View>
                </View>
                <View style={s.facts}>
                  <Fact icon="location-outline" text={driverPlace(d) || '—'} s={s} color={t.muted} />
                  <Fact icon="time-outline" text={`HOS ${hours(d.remainingHosMinutes)}`} s={s} color={t.muted} />
                </View>
                {expanded ? (
                  <View style={s.more}>
                    <Line k="Duty status" v={pretty(d.dutyStatus)} s={s} />
                    <Line k="Phone" v={d.phone} s={s} />
                    <Line k="Experience" v={`${d.yearsExperience} yrs`} s={s} />
                    <Line k="Default truck" v={d.truckId ?? 'None'} s={s} />
                  </View>
                ) : null}
              </Glass>
            </PressScale>
          );
        }
        const x = item.x;
        const c = statusColor(x.availability);
        return (
          <PressScale onPress={toggle} style={s.rowWrap} scale={0.98}>
            <Glass style={s.card}>
              <View style={s.top}>
                <View style={{ flex: 1 }}>
                  <Text style={s.name} numberOfLines={1}>{x.label}</Text>
                  <Text style={s.meta}>{[x.id !== x.label ? x.id : null, x.model].filter(Boolean).join(' · ')}</Text>
                </View>
                {x.availability ? <View style={[s.tag, { borderColor: c }]}><Text style={[s.tagText, { color: c }]}>{pretty(x.availability)}</Text></View> : null}
              </View>
              <View style={s.facts}>
                {x.type ? <Fact icon="cube-outline" text={x.type} s={s} color={t.muted} /> : null}
                {x.lengthFt ? <Fact icon="swap-horizontal-outline" text={`${x.lengthFt} ft`} s={s} color={t.muted} /> : null}
                {x.capacityLbs ? <Fact icon="barbell-outline" text={`${x.capacityLbs.toLocaleString()} lb`} s={s} color={t.muted} /> : null}
                {x.location ? <Fact icon="location-outline" text={x.location} s={s} color={t.muted} /> : null}
              </View>
              {expanded ? (
                <View style={s.more}>
                  <Line k="Assigned driver" v={x.driverId ?? 'None'} s={s} />
                </View>
              ) : null}
            </Glass>
          </PressScale>
        );
      }}
      empty={empty}
      headerExtra={header}
      search={{ placeholder: seg === 'drivers' ? 'Search drivers' : 'Search trucks', value: query, onChange: setQuery }}
      refreshing={cur.loading && !!cur.data}
      onRefresh={cur.reload}
    />
  );
}

type S = ReturnType<typeof styles>;
function Fact({ icon, text, s, color }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string; s: S; color: string }) {
  return (
    <View style={s.fact}>
      <Ionicons name={icon} size={14} color={color} />
      <Text style={s.factText} numberOfLines={1}>{text}</Text>
    </View>
  );
}
function Line({ k, v, s }: { k: string; v: string; s: S }) {
  return (
    <View style={s.line}>
      <Text style={s.lineK}>{k}</Text>
      <Text style={s.lineV}>{v}</Text>
    </View>
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    seg: { flexDirection: 'row', gap: 8, marginHorizontal: 14, marginTop: 10, marginBottom: 6 },
    segBtn: { flex: 1, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: t.chipBorder, backgroundColor: t.chipBg, alignItems: 'center' },
    segOn: { backgroundColor: t.accent, borderColor: t.accent },
    segText: { color: t.accent, fontWeight: '800', fontSize: 13 },
    segTextOn: { color: t.onAccent },
    chips: { gap: 8, paddingHorizontal: 14, paddingVertical: 4 },
    chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: t.glassBorder, backgroundColor: t.glassFill },
    chipOn: { borderColor: t.accent, backgroundColor: t.chipBg },
    chipText: { color: t.dim, fontWeight: '700', fontSize: 12 },
    chipTextOn: { color: t.accent },
    rowWrap: { marginHorizontal: 14, marginBottom: 10 },
    card: { padding: 14, gap: 10 },
    top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    name: { color: t.ink, fontWeight: '800', fontSize: 16 },
    meta: { color: t.muted, fontSize: 12, marginTop: 1 },
    tag: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
    tagText: { fontSize: 11, fontWeight: '800' },
    facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6 },
    fact: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    factText: { color: t.dim, fontSize: 13, fontWeight: '600' },
    more: { gap: 6, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.divider },
    line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
    lineK: { color: t.muted, fontSize: 13 },
    lineV: { color: t.ink, fontSize: 13, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
    retry: { marginTop: 14, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: t.chipBorder, backgroundColor: t.chipBg },
    retryText: { color: t.accent, fontWeight: '800' },
  });
