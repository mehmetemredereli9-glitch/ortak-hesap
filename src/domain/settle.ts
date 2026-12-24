// Saf hesap mantığı: UI ve veritabanından bağımsız. Tutarlar her yerde kuruş (tam sayı).

export type Person = { id: string; name: string };
export type PaymentMethod = 'card' | 'cash' | 'transfer';
export type Category = 'market' | 'food' | 'bills' | 'rent' | 'transport' | 'fun' | 'other';
export type Expense = {
  category: Category;
  id: string;
  title: string;
  amountCents: number; // her zaman ₺ (kuruş)
  currency?: string | null; // dövizle ödendiyse: para birimi, o paradaki tutar ve kur (src/domain/currency.ts)
  originalCents?: number | null;
  rateE4?: number | null;
  payerId: string;
  participantIds: string[];
  kind: 'expense' | 'settlement'; // settlement: borçlu (payer) alacaklıya (participant) ödedi
  method: PaymentMethod;
  date: string; // ISO
  receiptUri: string | null;
  dispute?: { userId: string; name: string; note: string; at: string } | null; // bir üye "bu kayıt yanlış" dedi
  pending?: boolean; // internetsiz eklendi, henüz sunucuya gönderilmedi
  version?: number; // sunucuda her düzenlemede artar; eski form yenisini ezmesin diye geri gönderilir
  shares?: number[] | null; // tutarla bölmede kişi başı kuruş, participantIds ile aynı sırada; yoksa eşit
};
export type Summary = { paid: number; share: number; balance: number };
export type Transfer = { from: string; to: string; amount: number };

// Kalan kuruşlar ilk kişilerden başlayarak birer birer dağıtılır: 10000 / 3 = 3334 + 3333 + 3333.
export function splitCents(total: number, ids: string[]): Map<string, number> {
  const base = Math.floor(total / ids.length);
  const rest = total - base * ids.length;
  return new Map(ids.map((id, i) => [id, base + (i < rest ? 1 : 0)]));
}

// Bir kişinin payını değiştirir, kalanı diğerlerine payları oranında dağıtır. Sonucun toplamı kuruşu kuruşuna total olur
// (elle yazılan paylar total'i tutmuyorsa da). Payı sıfır olan, başka payı olan varken sıfır kalır.
export function moveShare(shares: number[], index: number, cents: number, total = shares.reduce((t, x) => t + x, 0)): number[] {
  if (shares.length < 2) return shares;
  const next = Math.min(total, Math.max(0, cents));
  const rest = total - next;
  const others = shares.reduce((t, x, i) => (i === index ? t : t + x), 0);
  const out = shares.map((x, i) => (i === index ? next : Math.floor(others > 0 ? (x / others) * rest : rest / (shares.length - 1))));
  // Yuvarlamadan artan kuruşlar baştan sırayla, payı olanlara verilir; eksiye düşen olmaz.
  let left = total - out.reduce((t, x) => t + x, 0);
  for (let i = 0; left > 0; i = (i + 1) % out.length) if (i !== index && (others === 0 || shares[i] > 0)) { out[i]++; left--; }
  return out;
}

// Harcamanın kişi başı payı: tutar verilmişse o, yoksa eşit bölüşüm.
export function sharesOf(e: Pick<Expense, 'amountCents' | 'participantIds' | 'shares'>): Map<string, number> {
  if (e.shares && e.shares.length === e.participantIds.length) return new Map(e.participantIds.map((id, i) => [id, e.shares![i]]));
  return splitCents(e.amountCents, e.participantIds);
}

export function summarize(people: Person[], expenses: Expense[]): Map<string, Summary> {
  const out = new Map(people.map((p) => [p.id, { paid: 0, share: 0, balance: 0 }]));
  for (const e of expenses) {
    const payer = out.get(e.payerId);
    if (payer) {
      payer.balance += e.amountCents;
      if (e.kind === 'expense') payer.paid += e.amountCents;
    }
    for (const [id, cents] of sharesOf(e)) {
      const s = out.get(id);
      if (!s) continue;
      s.balance -= cents;
      if (e.kind === 'expense') s.share += cents;
    }
  }
  return out;
}

// Açgözlü eşleştirme: en çok borçlu en çok alacaklıya öder. En fazla n-1 transfer üretir.
export function settle(summary: Map<string, Summary>): Transfer[] {
  const debtors = [...summary].filter(([, s]) => s.balance < 0).map(([id, s]) => ({ id, left: -s.balance }));
  const creditors = [...summary].filter(([, s]) => s.balance > 0).map(([id, s]) => ({ id, left: s.balance }));
  debtors.sort((a, b) => b.left - a.left);
  creditors.sort((a, b) => b.left - a.left);
  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].left, creditors[j].left);
    transfers.push({ from: debtors[i].id, to: creditors[j].id, amount });
    debtors[i].left -= amount;
    creditors[j].left -= amount;
    if (debtors[i].left === 0) i++;
    if (creditors[j].left === 0) j++;
  }
  return transfers;
}

export type LedgerRow = { expense: Expense; paid: number; share: number; delta: number };

// Kişi detay ekranı: her harcamanın bu kişinin bakiyesini ne kadar değiştirdiği.
export function ledger(personId: string, expenses: Expense[]): LedgerRow[] {
  return expenses
    .map((e) => {
      const paid = e.payerId === personId ? e.amountCents : 0;
      const share = e.participantIds.includes(personId) ? sharesOf(e).get(personId)! : 0;
      return { expense: e, paid, share, delta: paid - share };
    })
    .filter((r) => r.paid !== 0 || r.share !== 0);
}

// "300", "300,5", "1.250,75" ve "12.50" kabul eder; geçersiz veya 0 ise null.
// Nokta yalnız üçlü gruplarda binlik ayırıcıdır ("1.250"); bazı telefon klavyeleri virgül yerine nokta verir.
export function parseAmount(text: string): number | null {
  const raw = text.trim();
  const t = /^[1-9]\d{0,2}(\.\d{3})+(,\d{1,2})?$/.test(raw) ? raw.replace(/\./g, '') : raw;
  if (!/^\d+([.,]\d{1,2})?$/.test(t)) return null;
  const cents = Math.round(Number(t.replace(',', '.')) * 100);
  return cents > 0 ? cents : null;
}

// Tutarla bölmede kişi payı: boş ya da sıfır geçerlidir (o kişiye pay düşmez), geçersiz metin null.
export const parseShare = (text = ''): number | null => (/^0*([.,]0{1,2})?$/.test(text.trim()) ? 0 : parseAmount(text));

// Tutar ile ₺ arasında bölünmez boşluk: dar ekranda ₺ tek başına alt satıra düşmesin.
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '−' : '';
  const abs = Math.abs(cents);
  const lira = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${lira},${String(abs % 100).padStart(2, '0')}\u00a0₺`;
}
