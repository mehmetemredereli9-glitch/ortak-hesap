import { useState } from 'react';
import { RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { exportCsv, useGroupId, useSignedIn } from '../../src/api';
import { useData } from '../../src/useData';
import { DayTitle, ExpenseRows, byDay } from '../../src/ExpenseList';
import { formatCents } from '../../src/domain/settle';
import { periodLabel, startOf } from '../../src/domain/stats';
import { Screen } from '../../src/Screen';
import { Button, Chip, Empty, Loading, notify, s } from '../../src/ui';
import { t } from '../../src/i18n';

export default function Expenses() {
  const signedIn = useSignedIn();
  const groupId = useGroupId();
  if (!signedIn || !groupId) return <Redirect href={signedIn ? '/groups' : '/login'} />;
  return <History key={groupId} />;
}

const PAGE = 50; // liste parça parça çizilir; toplam ve arama her zaman bütün kayıtlara bakar

function History() {
  const [{ name, people, expenses }, reload] = useData();
  const [query, setQuery] = useState('');
  const [month, setMonth] = useState<number | null>(null); // ayın başı; null: tümü
  const [limit, setLimit] = useState(PAGE);
  if (!name) return <Loading onRetry={reload} />;

  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  const monthOf = (iso: string) => startOf(new Date(iso), 'month').getTime();
  const months = new Map<number, number>();
  for (const e of expenses) months.set(monthOf(e.date), (months.get(monthOf(e.date)) ?? 0) + 1);
  // Açıklama, ödeyen ya da katılan kişi adında geçenler (Türkçe büyük-küçük harf duyarsız).
  const q = query.trim().toLocaleLowerCase('tr');
  const shown = expenses.filter((e) => (month === null || monthOf(e.date) === month)
    && (!q || [e.title, nameOf(e.payerId), ...e.participantIds.map(nameOf)].some((x) => x.toLocaleLowerCase('tr').includes(q))));
  const total = shown.reduce((sum, e) => sum + (e.kind === 'expense' ? e.amountCents : 0), 0);
  const all = byDay(shown);
  // Gün bölünmez: başlıktaki toplam, altındaki satırlarla tutsun.
  const enough = all.findIndex((_, i) => all.slice(0, i + 1).reduce((n, d) => n + d.items.length, 0) >= limit);
  const days = enough < 0 ? all : all.slice(0, enough + 1);
  const drawn = days.reduce((n, d) => n + d.items.length, 0);

  return (
    <Screen refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}>
      {months.size > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginHorizontal: -16 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
          <Chip label={t('Tümü ({0})', expenses.length)} selected={month === null} onPress={() => setMonth(null)} />
          {[...months].map(([m, count]) => <Chip key={m} label={`${periodLabel(new Date(m), 'month')} (${count})`} selected={month === m} onPress={() => setMonth(m)} />)}
        </ScrollView>
      )}
      <View style={[s.card, s.row, { flexWrap: 'wrap' }]}>
        <View style={{ flexGrow: 1 }}>
          <Text style={s.muted}>{month === null ? t('Toplam harcama') : periodLabel(new Date(month), 'month')}</Text>
          <Text style={{ fontSize: 24, fontWeight: '800', color: s.title.color }}>{formatCents(total)}</Text>
          <Text style={s.trSub}>{t('{0} kayıt', shown.length)}</Text>
        </View>
        <Button small icon="plus" title={t('Ekle')} label={t('Yeni harcama ekle')} onPress={() => router.push('/add')} disabled={people.length === 0} />
        <Button small secondary icon="download" title="CSV" label={t('CSV olarak indir')} onPress={() => exportCsv(name).catch((e: Error) => notify(t('Dışa aktarılamadı'), e.message))} />
      </View>
      {expenses.length > 0 && <TextInput style={s.input} placeholder={t('Harcama ya da kişi ara')} value={query} onChangeText={setQuery} accessibilityLabel={t('Harcama ara')} clearButtonMode="while-editing" />}
      {days.map((d) => (
        <View key={d.label} style={{ gap: 6 }}>
          <DayTitle label={d.label} total={d.total} />
          <View style={[s.card, s.table]}><ExpenseRows expenses={d.items} people={people} /></View>
        </View>
      ))}
      {days.length < all.length && <Button secondary title={t('Daha eski harcamalar ({0})', shown.length - drawn)} onPress={() => setLimit(drawn + PAGE)} />}
      {shown.length === 0 && (q
        ? <Empty icon="search" text={t('"{0}" ile eşleşen harcama yok.', query.trim())} />
        : <Empty icon="receipt" title={t('Henüz harcama yok')} text={t('İlk harcamayı ekleyin; kimin ne kadar ödeyeceği kendiliğinden hesaplanır.')} />)}
    </Screen>
  );
}
