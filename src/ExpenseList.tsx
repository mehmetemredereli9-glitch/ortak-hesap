import { foreignText } from './domain/currency';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { myUserId, type Data } from './api';
import { formatCents, ledger, type Expense } from './domain/settle';
import { CategoryIcon, balanceColor, colors, dayLabel, paidBy, s, timeOf } from './ui';
import { t } from './i18n';

// Harcamalar gün gün gruplanır (sunucudan yeniden eskiye gelir); başlıkta o günün harcama toplamı durur.
export function byDay(expenses: Expense[]) {
  const days: { label: string; total: number; items: Expense[] }[] = [];
  for (const e of expenses) {
    const label = dayLabel(e.date);
    if (days.at(-1)?.label !== label) days.push({ label, total: 0, items: [] });
    days.at(-1)!.items.push(e);
    if (e.kind === 'expense') days.at(-1)!.total += e.amountCents;
  }
  return days;
}

export function ExpenseRows({ expenses, people, withDay }: { expenses: Expense[]; people: Data['people']; withDay?: boolean }) {
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? '?';
  // Her harcamanın bana etkisi (ödediğim − payım): "Alacağın / Borcun".
  const me = people.find((p) => p.userId === myUserId());
  const mine = new Map(me ? ledger(me.id, expenses).map((r) => [r.expense.id, r.delta]) : []);
  return expenses.map((e, i) => {
    const delta = mine.get(e.id);
    const settlement = e.kind === 'settlement';
    return (
      <Pressable key={e.id} style={({ pressed }) => [s.tr, i > 0 && s.trBorder, pressed && s.pressed]}
        onPress={() => router.push(`/expense/${e.id}`)} accessibilityRole="button">
        <CategoryIcon category={e.category} settlement={settlement} />
        <View style={{ flex: 1 }}>
          <Text style={s.trTitle} numberOfLines={2}>{settlement ? t('{0} → {1} ödeme', nameOf(e.payerId), nameOf(e.participantIds[0])) : e.title}</Text>
          <Text style={s.trSub} numberOfLines={2}>{paidBy(nameOf(e.payerId), e.method)}</Text>
          <Text style={s.trSub}>{`${withDay ? `${dayLabel(e.date)} ` : ''}${timeOf(e.date)}${e.receiptUri ? t(' · fiş var') : ''}`}{e.dispute && <Text style={st.flag}>{t(' · itiraz var')}</Text>}{e.pending && <Text style={st.flag}>{t(' · gönderilmedi')}</Text>}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={s.trAmount}>{formatCents(e.amountCents)}</Text>
          {foreignText(e) && <Text style={s.trSub}>{foreignText(e)}</Text>}
          {me && !settlement && (
            <Text style={[s.trSub, { color: delta === undefined ? colors.muted : balanceColor(delta), fontWeight: '600' }]}>
              {delta === undefined ? t('Dahil değilsin') : delta > 0 ? t('Alacağın {0}', formatCents(delta)) : delta < 0 ? t('Borcun {0}', formatCents(-delta)) : t('Ödeşik')}
            </Text>
          )}
        </View>
      </Pressable>
    );
  });
}

export const DayTitle = ({ label, total }: { label: string; total: number }) => (
  <View style={s.row}>
    <Text style={st.day}>{label}</Text>
    {total > 0 && <Text style={[st.day, { color: colors.muted }]}>{formatCents(total)}</Text>}
  </View>
);

const st = StyleSheet.create({
  flag: { color: colors.warn, fontWeight: '700' },
  day: { fontSize: 13, fontWeight: '700', color: colors.text2, marginTop: 4 },
});
