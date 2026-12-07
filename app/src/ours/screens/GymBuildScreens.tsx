import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addRoute, addZone, createGym, editRoute, gymHistory, undoEdit, type Edit } from '../../api/gymEdit';
import type { ClimbType, RouteLite } from '../../api/types';
import { toast } from '../../components/Sheet';
import { Button, Card, Chip, Press, Segmented, Spinner, Swatch, T } from '../../components/ui';
import { useGrades, useRoutes, useVenueDetail, useZones } from '../../data/hooks';
import { relative } from '../../lib/dates';
import { useCached } from '../../store/cache';
import { useFilters, usePrefs } from '../../store/local';
import { colors, fonts, radius, space } from '../../theme';
import type { ScreenProps } from '../nav';

/**
 * Gyms built by climbers (server/gyms.py): making one, adding its routes quickly at the wall,
 * and its history, where any change can be undone. Anyone who climbs there can do all of it.
 */

/** Hold colours, the ones gyms use. */
const HOLDS: { name: string; hex: string }[] = [
  { name: 'Red', hex: '#E53935' },
  { name: 'Orange', hex: '#FB8C00' },
  { name: 'Yellow', hex: '#FDD835' },
  { name: 'Green', hex: '#43A047' },
  { name: 'Blue', hex: '#1E88E5' },
  { name: 'Purple', hex: '#8E24AA' },
  { name: 'Pink', hex: '#EC407A' },
  { name: 'Black', hex: '#212121' },
  { name: 'White', hex: '#FAFAFA' },
  { name: 'Grey', hex: '#9E9E9E' },
  { name: 'Brown', hex: '#6D4C41' },
  { name: 'Teal', hex: '#00ACC1' },
];
const holdName = (hex: string) => HOLDS.find((h) => h.hex.toLowerCase() === hex.toLowerCase())?.name ?? '';

function Header({ title, sub, onBack }: { title: string; sub?: string; onBack: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.header, { paddingTop: insets.top + space.sm }]}>
      <Press onPress={onBack} borderless style={{ padding: 8 }} ripple="rgba(0,0,0,0.08)">
        <Ionicons name="arrow-back" size={24} color={colors.text} />
      </Press>
      <View style={{ marginLeft: space.sm, flex: 1 }}>
        <T v="h2" color={colors.text} numberOfLines={1}>
          {title}
        </T>
        {sub ? (
          <T v="small" color={colors.text2} numberOfLines={1}>
            {sub}
          </T>
        ) : null}
      </View>
    </View>
  );
}

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (s: string) => void; placeholder?: string }) {
  return (
    <View style={{ gap: space.xs }}>
      <T v="smallMed">{label}</T>
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.text3} style={s.input} />
    </View>
  );
}

// ── a new gym ──────────────────────────────────────────────────────────────

export function GymNewScreen({ navigation }: ScreenProps<'GymNew'>) {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [grades, setGrades] = useState<'HUECO' | 'FONT'>('HUECO');
  const [types, setTypes] = useState<ClimbType[]>(['BOULDER']);
  const [busy, setBusy] = useState(false);
  const setVenue = usePrefs((st) => st.setVenue);

  const toggle = (t: ClimbType) => setTypes((ts) => (ts.includes(t) ? (ts.length > 1 ? ts.filter((x) => x !== t) : ts) : [...ts, t]));
  const make = async () => {
    setBusy(true);
    try {
      const v = await createGym({ name: name.trim(), city: city.trim() || null, country: country.trim() || null, boulder_grade_system: grades, climb_types: types });
      setVenue(v.uuid, types[0]);
      useFilters.getState().reset();
      navigation.replace('GymRoutes', { venueId: v.uuid });
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Add a gym" onBack={navigation.goBack} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xl }}>
        <T v="small" color={colors.text2}>
          Anyone who climbs at a gym can add it and keep its routes up to date, like a wiki. Every change is kept, and anyone can undo one.
        </T>
        <Card style={{ gap: space.md }}>
          <Field label="Name" value={name} onChange={setName} placeholder="The Climbing Shed" />
          <Field label="Town or city" value={city} onChange={setCity} />
          <Field label="Country" value={country} onChange={setCountry} />
          <View style={{ gap: space.xs }}>
            <T v="smallMed">Climbing</T>
            <View style={s.wrap}>
              <Chip label="Bouldering" active={types.includes('BOULDER')} onPress={() => toggle('BOULDER')} />
              <Chip label="Routes" active={types.includes('SPORT')} onPress={() => toggle('SPORT')} />
            </View>
          </View>
          {types.includes('BOULDER') ? (
            <View style={{ gap: space.xs }}>
              <T v="smallMed">Boulder grades</T>
              <Segmented
                options={[
                  { key: 'HUECO', label: 'V scale (V4)' },
                  { key: 'FONT', label: 'Font (6B)' },
                ]}
                value={grades}
                onChange={setGrades}
              />
            </View>
          ) : null}
        </Card>
        <Button label="Add the gym" icon="add" onPress={() => void make()} loading={busy} disabled={!name.trim()} />
      </ScrollView>
    </View>
  );
}

// ── its routes ─────────────────────────────────────────────────────────────

export function GymRoutesScreen({ navigation, route }: ScreenProps<'GymRoutes'>) {
  const { venueId } = route.params;
  const insets = useSafeAreaInsets();
  const venue = useVenueDetail(venueId).data;
  const kinds = venue?.climb_types?.length ? venue.climb_types : (['BOULDER'] as ClimbType[]);
  const [kind, setKind] = useState<ClimbType>(kinds[0]);
  const routes = useRoutes(venueId, kind);
  const zones = (useZones(venueId).data ?? []).filter((z) => z.climb_type === kind);
  const table = useGrades();
  const system = kind === 'BOULDER' ? (venue?.boulder_grade_system ?? 'HUECO') : (venue?.sport_grade_system ?? 'FRENCH');
  const ladder = table?.systems[system] ?? [];

  // what the next route will be: colour and zone stay put between adds, so a wall goes in fast
  const [color, setColor] = useState(HOLDS[0].hex);
  const [grade, setGrade] = useState<string | null>(null);
  const [zone, setZone] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [newZone, setNewZone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setBusy(true);
    try {
      await addRoute(venueId, { colors: color, grade_value: grade, zone, name: name.trim() || null, climb_type: kind });
      toast(`Added ${[holdName(color), grade].filter(Boolean).join(' ') || 'a route'}`, 'send');
      setName('');
      setGrade(null);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const makeZone = async () => {
    const n = newZone?.trim();
    if (!n) return setNewZone(null);
    try {
      const z = await addZone(venueId, n, kind);
      setZone(z.uuid);
      setNewZone(null);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const takeDown = async (r: RouteLite) => {
    try {
      await editRoute(venueId, r.id, { status: 'STRIPPED' });
      toast(`Took down ${[holdName(r.color), r.grade].filter(Boolean).join(' ')}`, 'info', {
        label: 'Undo',
        onPress: () => void editRoute(venueId, r.id, { status: 'ACTIVE' }).catch((e) => toast((e as Error).message, 'error')),
      });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const zoneName = useMemo(() => new Map(zones.map((z) => [z.uuid, z.name])), [zones]);
  const list = useMemo(
    () => [...(routes.data ?? [])].sort((a, b) => (a.zone ?? '').localeCompare(b.zone ?? '') || a.gi - b.gi),
    [routes.data],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title={venue?.name ?? 'Routes'} sub="Routes up now · anyone who climbs here can change them" onBack={navigation.goBack} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xl }}>
        {kinds.length > 1 ? (
          <Segmented
            options={kinds.map((k) => ({ key: k, label: k === 'BOULDER' ? 'Boulders' : 'Routes' }))}
            value={kind}
            onChange={(k) => {
              setKind(k);
              setZone(null);
              setGrade(null);
            }}
          />
        ) : null}

        <Card style={{ gap: space.md }}>
          <T v="h3">Add a route</T>
          <View style={{ gap: space.xs }}>
            <T v="smallMed">Holds</T>
            <View style={s.wrap}>
              {HOLDS.map((h) => (
                <Press key={h.hex} onPress={() => setColor(h.hex)} style={[s.dot, color === h.hex && s.dotOn]} accessibilityLabel={h.name}>
                  <Swatch color={h.hex} size={26} ring={h.hex === '#FAFAFA' ? colors.line2 : null} />
                </Press>
              ))}
            </View>
          </View>
          <View style={{ gap: space.xs }}>
            <T v="smallMed">Grade</T>
            {ladder.length ? (
              <View style={s.wrap}>
                {ladder.map((g) => (
                  <Chip key={g} label={g} active={grade === g} onPress={() => setGrade(grade === g ? null : g)} />
                ))}
              </View>
            ) : (
              <Spinner />
            )}
          </View>
          <View style={{ gap: space.xs }}>
            <T v="smallMed">Where</T>
            <View style={s.wrap}>
              {zones.map((z) => (
                <Chip key={z.uuid} label={z.name} active={zone === z.uuid} onPress={() => setZone(zone === z.uuid ? null : z.uuid)} />
              ))}
              {newZone === null ? <Chip label="New wall" icon="add" onPress={() => setNewZone('')} /> : null}
            </View>
            {newZone !== null ? (
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <TextInput
                  value={newZone}
                  onChangeText={setNewZone}
                  placeholder="Cave, slab, competition wall…"
                  placeholderTextColor={colors.text3}
                  style={[s.input, { flex: 1 }]}
                  autoFocus
                  onSubmitEditing={() => void makeZone()}
                />
                <Button label="Add" tone="ghost" onPress={() => void makeZone()} />
              </View>
            ) : null}
          </View>
          <Field label="Name (if it has one)" value={name} onChange={setName} />
          <Button
            label={`Add ${[holdName(color), grade, zone ? `· ${zoneName.get(zone)}` : ''].filter(Boolean).join(' ')}`}
            icon="add"
            tone="send"
            onPress={() => void add()}
            loading={busy}
          />
        </Card>

        <T v="caption" color={colors.text3} style={{ marginTop: space.sm }}>
          UP NOW · {list.length}
        </T>
        {!routes.data && routes.loading ? <Spinner /> : null}
        {list.map((r) => (
          <View key={r.id} style={s.routeRow}>
            <Swatch color={r.color} size={22} ring={isWhite(r.color) ? colors.line2 : null} />
            <View style={{ flex: 1, marginLeft: space.md }}>
              <T v="bodyMed" numberOfLines={1}>
                {[r.grade !== '?' ? r.grade : null, r.name].filter(Boolean).join(' · ') || holdName(r.color) || 'Route'}
              </T>
              <T v="small" color={colors.text3} numberOfLines={1}>
                {[holdName(r.color), r.zone, r.circuit].filter(Boolean).join(' · ')}
              </T>
            </View>
            <Press onPress={() => void takeDown(r)} style={s.down} accessibilityLabel="Take down">
              <Ionicons name="arrow-down-circle-outline" size={18} color={colors.text2} />
              <T v="small" color={colors.text2} style={{ marginLeft: 4 }}>
                Take down
              </T>
            </Press>
          </View>
        ))}

        <Button label="History" icon="time-outline" tone="ghost" onPress={() => navigation.navigate('GymHistory', { venueId })} style={{ marginTop: space.md }} />
      </ScrollView>
    </View>
  );
}

const isWhite = (c: string) => /^#f[a-f0-9]f[a-f0-9]f[a-f0-9]$/i.test(c);

// ── its history ────────────────────────────────────────────────────────────

const KIND = { gym: 'the gym’s page', zone: 'a wall', route: 'a route', map: 'a floor plan' } as const;

function describe(e: Edit): string {
  const d = effect(e);
  return e.undoes ? `${d} (undoing a change)` : d;
}

function effect(e: Edit): string {
  const a = e.after;
  const b = e.before;
  const what = e.kind === 'route' ? [holdName(a.colors ?? ''), a.grade_value, a.name].filter(Boolean).join(' ') || 'a route' : a.name || KIND[e.kind];
  if (!b) return e.kind === 'gym' ? `Added the gym` : `Added ${what}`;
  if (e.kind === 'route' && b.status !== a.status) return a.status === 'STRIPPED' ? `Took down ${what}` : `Put ${what} back up`;
  if ((e.kind === 'zone' || e.kind === 'map') && !!b.removed !== !!a.removed) return a.removed ? `Hid ${what}` : `Brought back ${what}`;
  const changed = Object.keys({ ...a, ...b }).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]) && !['grade_internal'].includes(k));
  return `Changed ${what}: ${changed.map((k) => k.replace(/_/g, ' ')).join(', ')}`;
}

export function GymHistoryScreen({ navigation, route }: ScreenProps<'GymHistory'>) {
  const { venueId } = route.params;
  const insets = useSafeAreaInsets();
  const venue = useVenueDetail(venueId).data;
  const q = useCached<Edit[]>(`gymhistory:${venueId}`, () => gymHistory(venueId), { maxAge: 0, persist: false });
  const [busy, setBusy] = useState<number | null>(null);

  const undo = async (e: Edit) => {
    setBusy(e.seq);
    try {
      await undoEdit(venueId, e.seq);
      await q.refresh();
      toast('Undone', 'send');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="History" sub={venue?.name} onBack={navigation.goBack} />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: insets.bottom + space.xl }}>
        <T v="small" color={colors.text2}>
          Every change to this gym, newest first. Anyone can undo any of them; undoing is a change too, so it can be undone in turn.
        </T>
        {!q.data ? q.error ? <T v="small" color={colors.danger}>{q.error.message}</T> : <Spinner /> : null}
        {q.data?.map((e) => (
          <View key={e.seq} style={s.editRow}>
            <View style={{ flex: 1 }}>
              <T v="bodyMed">{describe(e)}</T>
              <T v="small" color={colors.text3}>
                {relative(e.at * 1000)} · {e.mine ? 'you' : e.by === 'gym' ? 'the gym' : 'a climber'}
              </T>
            </View>
            <Button label="Undo" tone="ghost" onPress={() => void undo(e)} loading={busy === e.seq} disabled={busy !== null} style={s.undo} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, paddingBottom: space.md },
  input: {
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line2,
    paddingHorizontal: space.md,
    fontFamily: fonts.regular,
    fontSize: 16, // 16 or more: phones don't zoom in on it
    color: colors.text,
    backgroundColor: colors.card,
  },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  dot: { padding: 4, borderRadius: radius.pill, borderWidth: 2, borderColor: 'transparent' },
  dotOn: { borderColor: colors.ink },
  routeRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: space.md, height: 60 },
  down: { flexDirection: 'row', alignItems: 'center', padding: space.sm, borderRadius: radius.sm },
  editRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.md, padding: space.md, gap: space.md },
  undo: { height: 36, paddingHorizontal: space.md },
});
