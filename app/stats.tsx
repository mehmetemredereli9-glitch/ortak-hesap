import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useData } from '../src/useData';
import { formatCents } from '../src/domain/settle';
import { breakdown, changePercent, periodLabel, periodTotals, type Period } from '../src/domain/stats';
import { CATEGORY, METHOD_LABEL, colors, dayLabel, paidBy, s, timeOf } from '../src/ui';

const COUNT: Record<Period, number> = { week: 8, month: 6 };
const AVATAR = ['#0f766e', '#2563eb', '#7c3aed', '#db2777', '#ea580c', '#ca8a04'];
const CHART_HEIGHT = 140;

// Yüzde, toplam 0 iken bölme hatası vermesin.
const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

function Bar({ ratio, color }: { ratio: number; color: string }) {
  return (
    <View style={st.track}>
      <View style={[st.fill, { width: `${Math.max(ratio * 100, 2)}%`, backgroundColor: color }]} />
    </View>
  );
}

export default function Stats() {
  const [{ people, expenses }] = useData();
  const [period, setPeriod] = useState<Period>('month');
  const totals = periodTotals(expenses, period, COUNT[period]);
  const [selected, setSelected] = useState(totals.length - 1);
  const current = totals[Math.min(selected, totals.length - 1)];
  const previous = totals[selected - 1];
  const b = breakdown(expenses, period, current.start);
  const max = Math.max(...totals.map((t) => t.total), 1);
  const change = previous ? changePercent(current.total, previous.total) : null;
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  const colorOf = (id: string) => AVATAR[Math.max(people.findIndex((p) => p.id === id), 0) % AVATAR.length];
  const unit = period === 'month' ? 'aya' : 'haftaya';

  const switchPeriod = (p: Period) => {
    setPeriod(p);
    setSelected(COUNT[p] - 1);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <View style={st.segment} accessibilityRole="tablist">
        {(['week', 'month'] as Period[]).map((p) => (
          <Pressable key={p} onPress={() => switchPeriod(p)} style={[st.segmentItem, period === p && st.segmentOn]}
            accessibilityRole="tab" accessibilityState={{ selected: period === p }}>
            <Text style={[st.segmentText, period === p && st.segmentTextOn]}>{p === 'week' ? 'Haftalık' : 'Aylık'}</Text>
          </Pressable>
        ))}
      </View>

      <View style={[s.card, st.hero]}>
        <Text style={st.heroLabel}>{periodLabel(current.start, period)}</Text>
        <Text style={st.heroTotal}>{formatCents(current.total)}</Text>
        <View style={s.row}>
          <Text style={s.muted}>{`${b.count} harcama`}</Text>
          {change !== null && (
            <View style={[st.badge, { backgroundColor: change > 0 ? '#fee2e2' : '#dcfce7' }]}>
              <Text style={[st.badgeText, { color: change > 0 ? colors.minus : colors.plus }]}>
                {`${change > 0 ? '▲' : change < 0 ? '▼' : '•'} %${Math.abs(change)} önceki ${unit} göre`}
              </Text>
            </View>
          )}
        </View>
      </View>

      <View style={s.card}>
        <Text style={st.cardTitle}>{period === 'month' ? 'Son 6 ay' : 'Son 8 hafta'}</Text>
        <View style={st.chart}>
          {totals.map((t, i) => {
            const on = i === selected;
            return (
              <Pressable key={t.start.getTime()} style={st.column} onPress={() => setSelected(i)}
                accessibilityRole="button" accessibilityLabel={`${periodLabel(t.start, period)}: ${formatCents(t.total)}`}>
                <View style={[st.bar, { height: Math.max((t.total / max) * CHART_HEIGHT, 3), backgroundColor: on ? colors.primary : '#cbe5e1' }]} />
                <Text style={[st.barLabel, on && { color: colors.primary, fontWeight: '700' }]}>{periodLabel(t.start, period, true)}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {b.count === 0 ? (
        <View style={[s.card, st.empty]}>
          <Text style={st.emptyIcon}>📭</Text>
          <Text style={s.title}>Bu dönemde harcama yok</Text>
          <Text style={[s.muted, { textAlign: 'center' }]}>Grafikte başka bir döneme dokunun ya da yeni harcama ekleyin.</Text>
        </View>
      ) : (
        <>
          <View style={s.card}>
            <Text style={st.cardTitle}>Kategoriler</Text>
            {b.byCategory.map(([c, cents]) => (
              <View key={c} style={st.item}>
                <View style={s.row}>
                  <View style={st.itemLeft}>
                    <View style={[st.icon, { backgroundColor: CATEGORY[c].color + '1a' }]}><Text>{CATEGORY[c].icon}</Text></View>
                    <Text style={st.itemName}>{CATEGORY[c].label}</Text>
                  </View>
                  <Text style={st.itemValue}>{formatCents(cents)}</Text>
                  <Text style={st.itemPct}>{`%${pct(cents, b.total)}`}</Text>
                </View>
                <Bar ratio={cents / b.total} color={CATEGORY[c].color} />
              </View>
            ))}
          </View>

          <View style={s.card}>
            <Text style={st.cardTitle}>Kim ödedi</Text>
            {b.byPayer.map(([id, cents]) => (
              <View key={id} style={st.item}>
                <View style={s.row}>
                  <View style={st.itemLeft}>
                    <View style={[st.avatar, { backgroundColor: colorOf(id) }]}>
                      <Text style={st.avatarText}>{nameOf(id).charAt(0).toLocaleUpperCase('tr')}</Text>
                    </View>
                    <Text style={st.itemName}>{nameOf(id)}</Text>
                  </View>
                  <Text style={st.itemValue}>{formatCents(cents)}</Text>
                  <Text style={st.itemPct}>{`%${pct(cents, b.total)}`}</Text>
                </View>
                <Bar ratio={cents / b.total} color={colorOf(id)} />
              </View>
            ))}
          </View>

          <View style={st.tiles}>
            {b.byMethod.map(([m, cents]) => (
              <View key={m} style={[s.card, st.tile]}>
                <Text style={s.muted}>{METHOD_LABEL[m]}</Text>
                <Text style={s.amount}>{formatCents(cents)}</Text>
              </View>
            ))}
          </View>

          {b.biggest && (
            <Pressable style={s.card} onPress={() => router.push(`/expense/${b.biggest!.id}`)} accessibilityRole="button">
              <Text style={st.cardTitle}>En büyük harcama</Text>
              <View style={s.row}>
                <Text style={s.title}>{`${CATEGORY[b.biggest.category].icon} ${b.biggest.title}`}</Text>
                <Text style={s.amount}>{formatCents(b.biggest.amountCents)}</Text>
              </View>
              <Text style={s.muted}>{`${paidBy(nameOf(b.biggest.payerId), b.biggest.method)} · ${dayLabel(b.biggest.date)} ${timeOf(b.biggest.date)}`}</Text>
            </Pressable>
          )}
        </>
      )}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  segment: { flexDirection: 'row', backgroundColor: colors.border, borderRadius: 10, padding: 3 },
  segmentItem: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  segmentOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentText: { fontSize: 14, fontWeight: '600', color: colors.muted },
  segmentTextOn: { color: '#111827' },
  hero: { gap: 6, paddingVertical: 18 },
  heroLabel: { fontSize: 14, fontWeight: '600', color: colors.muted },
  heroTotal: { fontSize: 34, fontWeight: '800', color: '#111827', letterSpacing: -0.5 },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontSize: 12, fontWeight: '700' },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#111827', marginBottom: 8 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: CHART_HEIGHT + 28, gap: 6 },
  column: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 6, height: '100%' },
  bar: { width: '70%', borderRadius: 6 },
  barLabel: { fontSize: 11, color: colors.muted },
  item: { gap: 6, paddingVertical: 6 },
  itemLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  icon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '700' },
  itemName: { fontSize: 15, fontWeight: '600', color: '#111827' },
  itemValue: { fontSize: 15, fontWeight: '700', color: '#111827' },
  itemPct: { fontSize: 13, color: colors.muted, width: 44, textAlign: 'right' },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  tiles: { flexDirection: 'row', gap: 12 },
  tile: { flex: 1 },
  empty: { alignItems: 'center', paddingVertical: 28, gap: 6 },
  emptyIcon: { fontSize: 32 },
});
