// Aylık bütçe ve kişi limiti. Yalnız harcamalar sayılır; "Ödendi" kayıtları harcama değildir.
import { sharesOf, type Expense } from './settle.ts';

// Ayın toplamı ve kişi başı payı (yerel saatle).
export function monthSpending(expenses: Expense[], month = new Date()) {
  const shares = new Map<string, number>();
  let total = 0;
  for (const e of expenses) {
    const d = new Date(e.date);
    if (e.kind !== 'expense' || d.getMonth() !== month.getMonth() || d.getFullYear() !== month.getFullYear()) continue;
    total += e.amountCents;
    for (const [id, cents] of sharesOf(e)) shares.set(id, (shares.get(id) ?? 0) + cents);
  }
  return { total, shares };
}

// Bütçenin durumu: %80'de uyarı, aşınca kırmızı. Bütçe yoksa null.
export function budgetState(spent: number, budget: number | null | undefined) {
  if (!budget) return null;
  return { percent: Math.round((spent / budget) * 100), left: budget - spent, level: spent > budget ? 'over' as const : spent >= budget * 0.8 ? 'near' as const : 'ok' as const };
}
