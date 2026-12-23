import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { session } from '../src/api';
import { useData } from '../src/useData';
import { formatCents, type Category } from '../src/domain/settle';
import { summarize } from '../src/domain/settle';
import { monthSpending } from '../src/domain/budget';
import { reportHtml } from '../src/domain/report';
import { printHtml } from '../src/print';
import { breakdown, changePercent, periodLabel, periodTotals, shift, startOf, type Period } from '../src/domain/stats';
import { Avatar, Button, CATEGORY, CategoryIcon, METHOD_LABEL, avatarColor, colors, dayLabel, fullDate, notify, paidBy, signed, s, timeOf } from '../src/ui';
import { lang, t } from '../src/i18n';

const COUNT: Record<Period, number> = { week: 8, month: 6 };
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

// Oturum yoksa (ör. link doğrudan açıldı) boş grafik yerine girişe gönder.
export default function Stats() {
  if (!session.token || !session.groupId) return <Redirect href={session.token ? '/groups' : '/login'} />;
  return <StatsScreen />;
}

function StatsScreen() {
  const [{ name, people, expenses }] = useData();
  const [period, setPeriod] = useState<Period>('month');
  const totals = periodTotals(expenses, period, COUNT[period]);
  const [selected, setSelected] = useState(totals.length - 1);
  const current = totals[Math.min(selected, totals.length - 1)];
  const previous = totals[selected - 1];
  const b = breakdown(expenses, period, current.start);
  const max = Math.max(...totals.map((t) => t.total), 1);
  const change = previous ? changePercent(current.total, previous.total) : null;
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  const indexOf = (id: string) => people.findIndex((p) => p.id === id);
  const avg = b.count > 0 ? Math.round(b.total / b.count) : 0;
  const perHead = people.length > 0 ? Math.round(b.total / people.length) : 0;
  const unit = period === 'month' ? t('aya') : t('haftaya');

  // Önceki dönemle kategori karşılaştırması: hangi kalem arttı, hangisi azaldı.
  const before = new Map(previous ? breakdown(expenses, period, previous.start).byCategory : []);
  const diff = (c: Category, cents: number) => cents - (before.get(c) ?? 0);

  const onReport = () => {
    const shares = monthSpending(expenses, current.start).shares;
    const paid = new Map(b.byPayer);
    // Grafikte yeri olmayan ay da sayılır; geçen ay olup bu ay hiç olmayan kategori de görünür.
    const last = breakdown(expenses, 'month', shift(current.start, 'month', -1));
    const [was, now] = [new Map(last.byCategory), new Map(b.byCategory)];
    const categories = [...new Set([...now.keys(), ...was.keys()])];
    const balances = summarize(people, expenses);
    const list = expenses.filter((e) => e.kind === 'expense' && startOf(new Date(e.date), 'month').getTime() === current.start.getTime());
    printHtml(reportHtml(`${name} · ${periodLabel(current.start, 'month')}`, t('Ortak Hesap raporu, {0}', fullDate(new Date().toISOString())),
      [[t('Toplam'), formatCents(b.total)], [t('Harcama'), t('{0} adet', b.count)], [t('Önceki ay'), formatCents(last.total)]],
      [
        { title: t('Kategoriler'), head: [t('Kategori'), t('Önceki ay'), t('Fark'), t('Tutar')], rows: categories.map((c) => [CATEGORY[c].label, formatCents(was.get(c) ?? 0), signed((now.get(c) ?? 0) - (was.get(c) ?? 0)), formatCents(now.get(c) ?? 0)]) },
        { title: t('Kişiler'), head: [t('Kişi'), t('Bu ay ödedi'), t('Bu ayki payı'), t('Güncel bakiye')], rows: people.map((p) => [p.name, formatCents(paid.get(p.id) ?? 0), formatCents(shares.get(p.id) ?? 0), signed(balances.get(p.id)!.balance)]) },
        { title: t('Harcamalar'), head: [t('Tarih'), t('Açıklama'), t('Ödeyen'), t('Tutar')], rows: list.map((e) => [fullDate(e.date), e.title, nameOf(e.payerId), formatCents(e.amountCents)]) },
      ], lang)).catch((e: Error) => notify(t('Rapor açılamadı'), e.message));
  };

  const switchPeriod = (p: Period) => {
    setPeriod(p);
    setSelected(COUNT[p] - 1);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content}>
      <View style={st.segment} accessibilityRole="tablist">
        {(['week', 'month'] as Period[]).map((p) => (
          <Pressable key={p} onPress={() => switchPeriod(p)} style={[st.segmentItem, period === p && st.segmentOn]}
            accessibilityRole="tab" aria-selected={period === p}>
            <Text style={[st.segmentText, period === p && st.segmentTextOn]}>{p === 'week' ? t('Haftalık') : t('Aylık')}</Text>
          </Pressable>
        ))}
      </View>

      <View style={s.hero}>
        <View style={s.row}>
          <Text style={s.heroLabel}>{periodLabel(current.start, period)}</Text>
          {change !== null && (
            <View style={[st.badge, { backgroundColor: change > 0 ? '#fee2e2' : '#dcfce7' }]}>
              <Text style={[st.badgeText, { color: change > 0 ? colors.minus : colors.plus }]}>
                {`${change > 0 ? '▲' : change < 0 ? '▼' : '•'} %${Math.abs(change)}`}
              </Text>
            </View>
          )}
        </View>
        <Text style={s.heroValue}>{formatCents(current.total)}</Text>
        <Text style={[s.heroStatLabel, { fontSize: 13 }]}>{change === null ? t('Toplam harcama') : t('Önceki {0} göre {1}', unit, change > 0 ? t('fazla') : change < 0 ? t('az') : t('aynı'))}</Text>
        <View style={s.heroStats}>
          <View style={s.heroStat}>
            <Text style={s.heroStatLabel}>{t('Harcama')}</Text>
            <Text style={s.heroStatValue}>{t('{0} adet', b.count)}</Text>
          </View>
          <View style={s.heroDivider} />
          <View style={s.heroStat}>
            <Text style={s.heroStatLabel}>{t('Ortalama')}</Text>
            <Text style={s.heroStatValue}>{formatCents(avg)}</Text>
          </View>
          <View style={s.heroDivider} />
          <View style={s.heroStat}>
            <Text style={s.heroStatLabel}>{t('Kişi başı')}</Text>
            <Text style={s.heroStatValue}>{formatCents(perHead)}</Text>
          </View>
        </View>
      </View>

      <View style={s.card}>
        <View style={[s.row, { marginBottom: 8 }]}>
          <Text style={st.cardTitle}>{period === 'month' ? t('Son 6 ay') : t('Son 8 hafta')}</Text>
          <Text style={s.trSub}>{t('Bir döneme dokun')}</Text>
        </View>
        <View style={st.chart}>
          {totals.map((t, i) => {
            const on = i === selected;
            return (
              <Pressable key={t.start.getTime()} style={st.column} onPress={() => setSelected(i)}
                accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${formatCents(t.total).replace(/,\d+/, '')} ${periodLabel(t.start, period, true)}, ${periodLabel(t.start, period)}`}>
                <Text style={[st.barValue, !on && { opacity: 0 }]} numberOfLines={1}>{formatCents(t.total).replace(/,\d+/, '')}</Text>
                <View style={[st.bar, { height: Math.max((t.total / max) * CHART_HEIGHT, 4), backgroundColor: on ? colors.primary : '#d5ebe8' }]} />
                <Text style={[st.barLabel, on && { color: colors.primary, fontWeight: '700' }]}>{periodLabel(t.start, period, true)}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {b.count === 0 ? (
        <View style={[s.card, st.empty]}>
          <Text style={st.emptyIcon}>📭</Text>
          <Text style={s.title}>{t('Bu dönemde harcama yok')}</Text>
          <Text style={[s.muted, { textAlign: 'center' }]}>{t('Grafikte başka bir döneme dokunun ya da yeni harcama ekleyin.')}</Text>
        </View>
      ) : (
        <>
          <Text style={s.section} accessibilityRole="header">{t('Kategoriler')}</Text>
          <View style={[s.card, s.table]}>
            {b.byCategory.map(([c, cents], i) => (
              <View key={c} style={[s.tr, i > 0 && s.trBorder]}>
                <CategoryIcon category={c} />
                <View style={{ flex: 1, gap: 6 }}>
                  <View style={s.row}>
                    <Text style={s.trTitle}>{CATEGORY[c].label}</Text>
                    <Text style={s.trAmount}>{formatCents(cents)}</Text>
                  </View>
                  <View style={s.row}>
                    <View style={{ flex: 1 }}><Bar ratio={cents / b.total} color={CATEGORY[c].color} /></View>
                    <Text style={st.itemPct}>{`%${pct(cents, b.total)}`}</Text>
                  </View>
                  {previous && diff(c, cents) !== 0 && <Text style={s.trSub}>{t('Önceki {0} göre {1} {2}', unit, formatCents(Math.abs(diff(c, cents))), diff(c, cents) > 0 ? t('fazla') : t('az'))}</Text>}
                </View>
              </View>
            ))}
          </View>

          {period === 'month' && <Button secondary title={t('📄 Aylık rapor (PDF)')} onPress={onReport} />}

          <Text style={s.section} accessibilityRole="header">{t('Kim ödedi')}</Text>
          <View style={[s.card, s.table]}>
            {b.byPayer.map(([id, cents], i) => (
              <View key={id} style={[s.tr, i > 0 && s.trBorder]}>
                <Avatar name={nameOf(id)} index={indexOf(id)} />
                <View style={{ flex: 1, gap: 6 }}>
                  <View style={s.row}>
                    <Text style={s.trTitle}>{nameOf(id)}</Text>
                    <Text style={s.trAmount}>{formatCents(cents)}</Text>
                  </View>
                  <View style={s.row}>
                    <View style={{ flex: 1 }}><Bar ratio={cents / b.total} color={avatarColor(indexOf(id))} /></View>
                    <Text style={st.itemPct}>{`%${pct(cents, b.total)}`}</Text>
                  </View>
                </View>
              </View>
            ))}
          </View>

          <Text style={s.section} accessibilityRole="header">{t('Ödeme yöntemi')}</Text>
          <View style={st.tiles}>
            {b.byMethod.map(([m, cents]) => (
              <View key={m} style={[s.card, st.tile]}>
                <Text style={st.tileIcon}>{METHOD_LABEL[m].split(' ')[0]}</Text>
                <Text style={s.trSub}>{METHOD_LABEL[m].split(' ')[1]}</Text>
                <Text style={s.trAmount}>{formatCents(cents)}</Text>
                <Text style={[s.trSub, { color: colors.primary, fontWeight: '700' }]}>{`%${pct(cents, b.total)}`}</Text>
              </View>
            ))}
          </View>

          {b.biggest && (
            <>
              <Text style={s.section} accessibilityRole="header">{t('En büyük harcama')}</Text>
              <Pressable style={({ pressed }) => [s.card, s.table, pressed && s.pressed]} onPress={() => router.push(`/expense/${b.biggest!.id}`)} accessibilityRole="button">
                <View style={s.tr}>
                  <CategoryIcon category={b.biggest.category} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.trTitle} numberOfLines={1}>{b.biggest.title}</Text>
                    <Text style={s.trSub} numberOfLines={2}>{paidBy(nameOf(b.biggest.payerId), b.biggest.method)}</Text>
                    <Text style={s.trSub}>{`🕒 ${dayLabel(b.biggest.date)} ${timeOf(b.biggest.date)}`}</Text>
                  </View>
                  <Text style={s.trAmount}>{formatCents(b.biggest.amountCents)}</Text>
                </View>
              </Pressable>
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  segment: { flexDirection: 'row', backgroundColor: colors.border, borderRadius: 12, padding: 3 },
  segmentItem: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  segmentOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentText: { fontSize: 14, fontWeight: '600', color: '#4b5563' },
  segmentTextOn: { color: '#111827' },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontSize: 12, fontWeight: '700' },
  cardTitle: { fontSize: 15, fontWeight: '700', color: '#111827' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: CHART_HEIGHT + 46, gap: 6 },
  column: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 6, height: '100%' },
  bar: { width: '72%', borderRadius: 8 },
  barValue: { fontSize: 10.5, fontWeight: '700', color: colors.primary },
  barLabel: { fontSize: 11, color: colors.muted },
  itemPct: { fontSize: 12, color: colors.muted, minWidth: 38, textAlign: 'right' },
  track: { height: 6, borderRadius: 3, backgroundColor: '#f1f5f9', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 14 },
  tileIcon: { fontSize: 22 },
  empty: { alignItems: 'center', paddingVertical: 28, gap: 6 },
  emptyIcon: { fontSize: 32 },
});
