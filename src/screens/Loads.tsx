import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { friendlyError, listMyLoads, listTracking, parseShipments, type MyLoad, type Shipment } from '../api';
import { Glass } from '../components/glass';
import { TabScreen } from '../components/TabScreen';
import { Empty, PressScale } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import { money } from '../lib/format';
import { equipmentLabel, pickupLabel, placeLabel } from '../lib/loadFormat';
import { router } from '../lib/router';
import { useThemed, type Palette } from '../theme';

type Filter = 'all' | 'negotiating' | 'booked';
type Row = MyLoad;

export default function Loads() {
  const [t, s] = useThemed(styles);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const rows = useAsync(listMyLoads, []);
  // Shipments are optional: if tracking fails, loads still render, just without a Track link.
  const ships = useAsync<Shipment[]>(() => listTracking().then(parseShipments).catch(() => []), []);
  const reloadRows = rows.reload;
  const reloadShips = ships.reload;
  const reload = useCallback(() => { reloadRows(); reloadShips(); }, [reloadRows, reloadShips]);
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  const slugByLoad = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of ships.data ?? []) if (x.loadId) m.set(x.loadId, x.slug);
    return m;
  }, [ships.data]);

  const all = useMemo(() => rows.data ?? [], [rows.data]);
  const booked = all.filter((r) => r.booked).length;
  const negotiating = all.length - booked;

  const data = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((r) => {
      if (filter === 'booked' && !r.booked) return false;
      if (filter === 'negotiating' && r.booked) return false;
      if (!q) return true;
      const text = `${r.load?.id ?? ''} ${r.load?.company?.name ?? ''} ${r.session.subject} ${r.load ? `${placeLabel(r.load.trip.origin)} ${placeLabel(r.load.trip.destination)}` : ''}`;
      return text.toLowerCase().includes(q);
    });
  }, [all, filter, query]);

  const tabs: { key: Filter; label: string }[] = [
    { key: 'all', label: `All · ${all.length}` },
    { key: 'negotiating', label: `In negotiation · ${negotiating}` },
    { key: 'booked', label: `Booked · ${booked}` },
  ];

  const header = (
    <View style={s.seg}>
      {tabs.map((x) => (
        <Pressable key={x.key} onPress={() => setFilter(x.key)} style={[s.segBtn, filter === x.key && s.segOn]}>
          <Text style={[s.segText, filter === x.key && s.segTextOn]} numberOfLines={1}>{x.label}</Text>
        </Pressable>
      ))}
    </View>
  );

  const render = ({ item: r }: { item: Row }) => {
    const l = r.load;
    const color = r.booked ? t.green : t.amber;
    const slug = r.booked ? slugByLoad.get(r.session.loadId) : undefined;
    return (
      <PressScale
        onPress={() => router.push(r.booked ? `/deal/${encodeURIComponent(r.session.id)}` : `/mail/${encodeURIComponent(r.session.id)}`)}
        style={{ marginHorizontal: 14, marginBottom: 10 }}
        scale={0.98}
      >
        <Glass style={s.card}>
          <View style={s.top}>
            <Text style={s.id}>{l?.id ?? r.session.loadId}</Text>
            <View style={[s.tag, { borderColor: color }]}>
              <Text style={[s.tagText, { color }]}>{r.booked ? 'Booked' : 'In negotiation'}</Text>
            </View>
          </View>
          <View style={s.route}>
            <Text style={s.city}>{l ? placeLabel(l.trip.origin) : '…'}</Text>
            <Ionicons name="arrow-forward" size={14} color={t.muted} />
            <Text style={s.city}>{l ? placeLabel(l.trip.destination) : '…'}</Text>
          </View>
          {l ? <Text style={s.meta}>Pickup {pickupLabel(l.trip.origin)} · {l.trip.tripMiles} mi · {equipmentLabel(l)}</Text> : null}
          <View style={s.bottom}>
            <Text style={s.meta} numberOfLines={1}>{l?.company?.name ?? r.session.subject}</Text>
            <Text style={s.rate}>
              {r.session.agreedPrice
                ? money(r.session.agreedPrice)
                : r.session.listedRate
                  ? `${money(r.session.listedRate)} posted`
                  : r.session.brokerFirstQuote
                    ? `${money(r.session.brokerFirstQuote)} quoted`
                    : 'Call for rate'}
            </Text>
          </View>
          {slug ? (
            <PressScale onPress={() => router.push(`/track/${encodeURIComponent(slug)}`)} style={s.track}>
              <Ionicons name="navigate-outline" size={14} color={t.accent} />
              <Text style={s.trackText}>Track shipment</Text>
            </PressScale>
          ) : null}
        </Glass>
      </PressScale>
    );
  };

  const empty = rows.loading && !rows.data ? (
    <ActivityIndicator color={t.accent} style={{ marginTop: 80 }} />
  ) : rows.error ? (
    <View style={{ alignItems: 'center' }}>
      <Empty icon="cloud-offline-outline" text={friendlyError(rows.error)} />
      <PressScale onPress={reload} style={s.retry}><Text style={s.retryText}>Try again</Text></PressScale>
    </View>
  ) : (
    <Empty
      icon="cube-outline"
      text={query ? 'No loads match your search' : filter === 'booked' ? 'No booked loads yet' : filter === 'negotiating' ? 'No loads in negotiation' : 'No loads yet. Pick a load on the web and start negotiating.'}
    />
  );

  return (
    <TabScreen
      title="Loads"
      subtitle="Booked and in negotiation"
      data={data}
      keyExtractor={(r: Row) => r.session.id}
      renderItem={render}
      empty={empty}
      headerExtra={header}
      search={{ placeholder: 'Search your loads', value: query, onChange: setQuery }}
      refreshing={rows.loading && !!rows.data}
      onRefresh={reload}
    />
  );
}

const styles = (t: Palette) =>
  StyleSheet.create({
    seg: { flexDirection: 'row', gap: 8, marginHorizontal: 14, marginTop: 10, marginBottom: 6 },
    segBtn: { flex: 1, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 999, borderWidth: 1, borderColor: t.chipBorder, backgroundColor: t.chipBg, alignItems: 'center' },
    segOn: { backgroundColor: t.accent, borderColor: t.accent },
    segText: { color: t.accent, fontWeight: '800', fontSize: 12 },
    segTextOn: { color: t.onAccent },
    card: { padding: 16, gap: 8 },
    top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
    id: { color: t.accent, fontWeight: '900', fontSize: 15 },
    tag: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
    tagText: { fontSize: 11, fontWeight: '800' },
    route: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    city: { color: t.ink, fontSize: 16, fontWeight: '700' },
    bottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
    meta: { color: t.muted, fontSize: 12, flexShrink: 1 },
    rate: { color: t.green, fontWeight: '900', fontSize: 17 },
    track: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: t.chipBorder, backgroundColor: t.chipBg },
    trackText: { color: t.accent, fontWeight: '800', fontSize: 12 },
    retry: { marginTop: 14, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: t.chipBorder, backgroundColor: t.chipBg },
    retryText: { color: t.accent, fontWeight: '800' },
  });
