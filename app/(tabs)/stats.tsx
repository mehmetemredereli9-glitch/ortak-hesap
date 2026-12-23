import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { myUserId, useGroupId, useSignedIn } from '../../src/api';
import { useData } from '../../src/useData';
import { formatCents, type Category } from '../../src/domain/settle';
import { summarize } from '../../src/domain/settle';
import { monthSpending } from '../../src/domain/budget';
import { reportHtml } from '../../src/domain/report';
import { printHtml } from '../../src/print';
import { breakdown, changePercent, periodLabel, periodTotals, running, shift, startOf, type Period } from '../../src/domain/stats';
import { Avatar, Button, CATEGORY, CategoryIcon, Empty, Loading, METHOD_ICON, METHOD_LABEL, Segment, avatarColor, colors, dayLabel, fullDate, notify, paidBy, signed, s, timeOf } from '../../src/ui';
import { Donut, HeroBackground, PeriodCurve, PersonColumns, RunningLine } from '../../src/Decor';
import { ExpenseRows } from '../../src/ExpenseList';
import { Icon } from '../../src/Icon';
import { Screen } from '../../src/Screen';
import { Pop } from '../../src/Dialogs';
import { lang, t } from '../../src/i18n';

const COUNT: Record<Period, number> = { week: 6, month: 6, year: 4 };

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
  const signedIn = useSignedIn();
  const groupId = useGroupId();
  if (!signedIn || !groupId) return <Redirect href={signedIn ? '/groups' : '/login'} />;
  return <StatsScreen key={groupId} />;
}

function StatsScreen() {
  const [{ name, people, expenses }, reload] = useData();
  const [period, setPeriod] = useState<Period>('month');
  const [back, setBack] = useState(0); // kaç dönem geride; 0: içinde bulunulan
  const [picked, setPicked] = useState<Category>();
  if (!name) return <Loading onRetry={reload} />;

  // Grafikte son dönemler durur; daha eskiye gidilince seçili dönem en sağda kalır.
  const count = COUNT[period];
  const totals = periodTotals(expenses, period, count, shift(startOf(new Date(), period), period, back < count ? 0 : -back));
  const selected = back < count ? count - 1 - back : count - 1;
  const current = totals[selected];
  const previous = { start: shift(current.start, period, -1), total: breakdown(expenses, period, shift(current.start, period, -1)).total };
  const b = breakdown(expenses, period, current.start);
  const spentPeriods = totals.filter((x) => x.total > 0);
  const average = spentPeriods.length > 1 ? Math.round(spentPeriods.reduce((sum, x) => sum + x.total, 0) / spentPeriods.length) : 0;
  const change = changePercent(current.total, previous.total);
  const older = expenses.some((e) => new Date(e.date) < current.start);
  const go = (n: number) => { setBack(back + n); setPicked(undefined); };
  const me = people.find((p) => p.userId === myUserId())?.id ?? '';
  const mineOf = (start: Date) => new Map(breakdown(expenses, period, start).byShare).get(me) ?? 0;
  const inPeriod = expenses.filter((e) => e.kind === 'expense' && startOf(new Date(e.date), period).getTime() === current.start.getTime());
  const steps = period === 'week' ? 7 : period === 'year' ? 12 : 31;
  const slices = (Object.keys(CATEGORY) as Category[]).flatMap((c) => b.byCategory.filter(([k]) => k === c).map(([k, value]) => ({ key: k, value, color: CATEGORY[k].color })));
  const pickedCents = b.byCategory.find(([c]) => c === picked)?.[1];
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  const indexOf = (id: string) => people.findIndex((p) => p.id === id);
  const avg = b.count > 0 ? Math.round(b.total / b.count) : 0;
  const perHead = b.byShare.length > 0 ? Math.round(b.total / b.byShare.length) : 0;
  const unit = period === 'month' ? t('aya') : period === 'week' ? t('haftaya') : t('yıla');

  // Önceki dönemle kategori karşılaştırması: hangi kalem arttı, hangisi azaldı.
  const before = new Map(breakdown(expenses, period, previous.start).byCategory);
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

  const diffText = (cents: number) => t('Önceki {0} göre {1} {2}', unit, formatCents(Math.abs(cents)), cents > 0 ? t('fazla') : t('az'));

  return (
    <Screen>
      <Segment items={[['week', t('Haftalık')], ['month', t('Aylık')], ['year', t('Yıllık')]]} value={period} onChange={(p) => { setPeriod(p); setBack(0); setPicked(undefined); }} />

      <View style={s.row}>
        <Button small secondary icon="left" label={t('Önceki dönem')} onPress={() => go(1)} disabled={!older} />
        <Text style={st.period} accessibilityRole="header">{periodLabel(current.start, period)}</Text>
        <Button small secondary icon="right" label={t('Sonraki dönem')} onPress={() => go(-1)} disabled={back === 0} />
      </View>

      <View style={s.hero}>
        <HeroBackground />
        <Text style={s.heroLabel} accessibilityRole="header">{period === 'month' ? t('Aylık gidişat') : period === 'week' ? t('Haftalık gidişat') : t('Yıllık gidişat')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 6 }}>
          <Text style={s.heroValue} numberOfLines={1} adjustsFontSizeToFit>{formatCents(current.total)}</Text>
          {change !== null && (
            <View style={st.pill}>
              <Icon name={change > 0 ? 'trendUp' : change < 0 ? 'trendDown' : 'minus'} size={16} color="#fff" />
              <Text style={st.pillText}>{`${change > 0 ? '+' : change < 0 ? '−' : ''}%${Math.abs(change)} · ${t('Önceki {0} göre', unit)}`}</Text>
            </View>
          )}
        </View>
        <View style={{ marginTop: 10 }}>
          <PeriodCurve selected={selected} onSelect={(i) => go(selected - i)} average={average} averageLabel={t('Ortalama {0}', formatCents(average))} totalLabel={t('Grubun toplamı')} mineLabel={t('Senin payın')}
            points={totals.map((x) => ({ key: x.start.getTime(), value: x.total, mine: mineOf(x.start), short: periodLabel(x.start, period, true), long: periodLabel(x.start, period) }))} />
        </View>
        <View style={s.heroStats}>
          <View style={s.heroStat}><Text style={s.heroStatLabel}>{t('Ödediğin')}</Text><Text style={s.heroStatValue}>{formatCents(new Map(b.byPayer).get(me) ?? 0)}</Text></View>
          <View style={s.heroDivider} />
          <View style={s.heroStat}><Text style={s.heroStatLabel}>{t('Payına düşen')}</Text><Text style={s.heroStatValue}>{formatCents(mineOf(current.start))}</Text></View>
        </View>
      </View>

      {b.count > 0 && <Text style={s.section} accessibilityRole="header">{t('En yüksek harcama kategorileri')}</Text>}
      {b.count === 0 ? <Empty icon="chart" title={t('Bu dönemde harcama yok')} text={t('Grafikte başka bir döneme dokunun ya da yeni harcama ekleyin.')} /> : (
        <View style={[s.card, s.table]}>
          <Pop key={period + back}>
            <Donut picked={pickedCents === undefined ? undefined : picked} slices={slices}
              label={picked && pickedCents !== undefined ? `${CATEGORY[picked].label} · %${pct(pickedCents, b.total)}` : t('Toplam harcama')} value={formatCents(pickedCents ?? b.total)} />
          </Pop>
          {b.byCategory.map(([c, cents]) => (
            <Pressable key={c} onPress={() => setPicked(picked === c ? undefined : c)} accessibilityRole="button" accessibilityState={{ selected: picked === c }} {...{ 'aria-pressed': picked === c }}
              style={({ pressed }) => [s.tr, s.trBorder, (pressed || picked === c) && s.pressed]}>
              <CategoryIcon category={c} />
              <View style={{ flex: 1, gap: 6 }}>
                <View style={s.row}>
                  <Text style={[s.trTitle, { flexShrink: 1 }]}>{CATEGORY[c].label}</Text>
                  <Text style={s.trAmount}>{formatCents(cents)}</Text>
                </View>
                <View style={s.row}>
                  <View style={{ flex: 1 }}><Bar ratio={cents / b.total} color={CATEGORY[c].color} /></View>
                  <Text style={st.itemPct}>{`%${pct(cents, b.total)}`}</Text>
                </View>
                {previous.total > 0 && diff(c, cents) !== 0 && <Text style={s.trSub}>{diffText(diff(c, cents))}</Text>}
              </View>
            </Pressable>
          ))}
        </View>
      )}

      {b.count > 0 && (
        <View style={st.tiles}>
          {[[t('Harcama'), t('{0} adet', b.count)], [t('Ortalama'), formatCents(avg)], [t('Kişi başı'), formatCents(perHead)]].map(([k, v]) => (
            <View key={k} style={[s.card, st.tile]}><Text style={s.trSub}>{k}</Text><Text style={st.tileValue}>{v}</Text></View>
          ))}
        </View>
      )}

      {b.count > 0 && (
        <>
          <Text style={s.section} accessibilityRole="header">{t('Kişi başına düşen')}</Text>
          <View style={s.card}>
            <PersonColumns items={b.byShare.map(([id, cents]) => ({ id, name: nameOf(id), index: indexOf(id), cents, percent: pct(cents, b.total) }))} />
          </View>
        </>
      )}

      {current.total + previous.total > 0 && (
        <View style={[s.card, { gap: 10 }]}>
          <Text style={st.cardTitle} accessibilityRole="header">{t('Zaman içinde')}</Text>
          <RunningLine key={period + back} steps={steps} now={running(expenses, period, current.start)} before={previous.total > 0 ? running(expenses, period, previous.start) : []}
            nowLabel={periodLabel(current.start, period, true)} beforeLabel={periodLabel(previous.start, period, true)} />
        </View>
      )}

      {b.count > 0 && (
        <>
          {period === 'month' && <Button secondary icon="file" title={t('Aylık rapor (PDF)')} onPress={onReport} />}

          <View style={s.row}>
            <Text style={s.section} accessibilityRole="header">{t('Son harcamalar')}</Text>
            <Button small secondary title={t('Tümünü gör')} onPress={() => router.push('/expenses')} />
          </View>
          <View style={[s.card, s.table]}><ExpenseRows expenses={inPeriod.slice(0, 4)} people={people} withDay /></View>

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
                <Icon name={METHOD_ICON[m]} size={24} color={colors.accent} />
                <Text style={s.trSub}>{METHOD_LABEL[m]}</Text>
                <Text style={st.tileValue}>{formatCents(cents)}</Text>
                <Text style={[s.trSub, { color: colors.accent, fontWeight: '700' }]}>{`%${pct(cents, b.total)}`}</Text>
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
                    <Text style={s.trSub}>{`${dayLabel(b.biggest.date)} ${timeOf(b.biggest.date)}`}</Text>
                  </View>
                  <Text style={s.trAmount}>{formatCents(b.biggest.amountCents)}</Text>
                </View>
              </Pressable>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  period: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: colors.text },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  pillText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  itemPct: { fontSize: 12.5, fontWeight: '600', color: colors.text2, minWidth: 38, textAlign: 'right' },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 14, paddingHorizontal: 6 },
  tileValue: { fontSize: 14, fontWeight: '700', color: colors.text, textAlign: 'center' },
});
