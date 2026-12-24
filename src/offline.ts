// İnternetsiz çalışma: cihazdaki kopya, bekleyen kayıtlar ve eşitleme. Gönderim döngüsü src/domain/sender.ts içinde.
import type { Category, Expense, PaymentMethod, Person } from './domain/settle';
import { queueDelete, queueEdit, queueFix } from './domain/queue';
import { discard, drain } from './domain/sender';
import { keepCurrent, missing, type Hashes, type Month } from './domain/months';
import { ApiError, SEEN, g, idle, logout, myUserId, request, session } from './session';
import { disk, isShared } from './storage';
import { receiptBlob } from './receipt';
import { t } from './i18n';

// active: false = gruptan ayrılmış ya da çıkarılmış üye, "ayrıldı" denmiş hesapsız kişi (eski sürümün sakladığı veride yok).
export type Member = Person & { userId: string | null; active?: boolean; limitCents?: number | null };
export const hasLeft = (p: Member) => p.active === false;
// ownerId: üye çıkarabilen kullanıcı. tag: verinin sürümü, değişmediyse sunucu listeyi yeniden göndermez.
export type Data = { name: string; people: Member[]; expenses: Expense[]; ownerId?: string | null; budgetCents?: number | null; tag?: string; hashes?: Hashes };

type ExpenseDto = Omit<Expense, 'receiptUri'> & { hasReceipt: boolean };

// ---- İnternetsiz çalışma ----
// Son alınan grup verisi cihazda saklanır: internet yokken uygulama onunla açılır.
// İnternetsiz eklenen harcama kuyruğa girer, kimliği ve saati cihazda üretilir; bağlantı gelince gönderilir.
// Sunucu aynı kimliği ikinci kez kaydetmez, bu yüzden yarıda kalan gönderim güvenle tekrarlanır.
// İnternetsiz düzenleme ve silme de kuyruğa girer, sırayla gönderilir. İtiraz bağlantı ister.
// shortcut: web'de seçilen fişin geçici adresi sayfa yenilenince kaybolur; o fiş gönderilemezse kullanıcıya söylenir.
type NewExpense = { title: string; amountCents: number; currency?: string | null; originalCents?: number | null; rateE4?: number | null; payerId: string; participantIds: string[]; kind: Expense['kind']; method: PaymentMethod; category: Category; shares?: number[] | null; date?: string; version?: number; confirmed?: boolean };
// op yoksa 'add' (eski sürümün kuyruğu).
type Queued = { userId: string | null; groupId: string; op?: 'add' | 'edit' | 'delete'; body: NewExpense & { id: string; date: string }; receipt: string | null; error?: string; conflict?: boolean; tries?: number; nextAt?: number; at?: number };
const opOf = (q: Queued) => q.op ?? 'add';
// Sürümle silinir: silen görmeden düzeltilmiş kaydı sunucu silmez (409).
const deletePath = (groupId: string, e: { id: string; version?: number }) => `/groups/${groupId}/expenses/${e.id}${e.version === undefined ? '' : `?version=${e.version}`}`;
const OFFLINE = t('İnternet yok: değişiklik bu cihazda tutuldu, bağlantı gelince kendiliğinden gönderilecek.');
const QUEUE = 'ortakhesap.queue';
export const cacheKey = (groupId: string) => `ortakhesap.cache.${groupId}`;

// Cihazdaki kopya. Depo doluysa yazılmadan devam edilir: gelen veri yine gösterilsin, yalnız internetsiz açılışta eskisi görünür.
export function keep(key: string, value: unknown) {
  try {
    disk().setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('Cihaza kaydedilemedi', e);
  }
}

const readQueue = (): Queued[] => JSON.parse(disk().getItem(QUEUE) ?? '[]');
// Depo doluysa önce öteki grupların kopyası silinir (sunucudan yeniden iner); gönderilmemiş kayıt ondan değerlidir.
function saveQueue(q: Queued[]) {
  const text = JSON.stringify(q);
  try {
    disk().setItem(QUEUE, text);
  } catch {
    const now = session.groupId && cacheKey(session.groupId);
    Object.keys(disk()).filter((k) => k.startsWith(cacheKey('')) && k !== now).forEach((k) => disk().removeItem(k));
    try {
      disk().setItem(QUEUE, text);
    } catch {
      throw new ApiError(t('Cihazın hafızası dolu, değişiklik saklanamadı. Yer aç ya da internet varken yeniden dene.'), 0);
    }
  }
}
// İnternet yokken değişikliği cihazda tutar. Ortak cihazda tutmaz: sekme kapanınca sessizce kaybolurdu, kullanıcıya söylenir.
function keepForLater(next: () => Queued[]): string {
  if (isShared()) throw new ApiError(t('İnternet yok. Ortak cihazda kayıt saklanmaz; bağlantı gelince yeniden dene.'), 0);
  saveQueue(next());
  return OFFLINE;
}
// Kuyruk kullanıcıya bağlı: aynı cihazda başka biri giriş yaparsa öncekinin kayıtları onun adına gönderilmez.
const mine = (q: Queued) => q.userId === myUserId();
// Gönderim turu depo dolu diye yarıda kesilmesin: yazılamazsa eski kuyruk durur, kayıt sonra yeniden gönderilir.
const queue = { read: readQueue, save: (q: Queued[]) => { try { saveQueue(q); } catch (e) { console.warn('Kuyruk yazılamadı', e); } }, mine };
export const discardMine = () => saveQueue(readQueue().filter((q) => !mine(q)));
export const pendingCount = () => readQueue().filter(mine).length;
// Giriş ekranı: kimse girmemişken cihazda bekleyen kayıtlar unutulmasın; sahibi girer ya da siler.
export const waitingOnDevice = () => (session.token ? 0 : readQueue().length);
export const discardWaiting = () => saveQueue([]);
// Sunucunun kabul etmediği kayıtlar: kullanıcı düzeltene ya da vazgeçene kadar durur.
export const rejected = () => readQueue().filter((q) => mine(q) && q.error);
// Aynı görünen ödeme için kullanıcı "bu ayrı bir ödeme" dedi: onayla yeniden gönderilir.
export const resendPayment = (id: string) => saveQueue(readQueue().map((q) => (mine(q) && q.error && q.body.id === id ? { ...q, error: undefined, body: { ...q.body, confirmed: true } } : q)));
// Sunucu hatası yüzünden bırakılan kayıt olduğu gibi yeniden denenir; ödemede "ayrı ödeme" onayı verilmiş sayılmaz.
export const retryRejected = (id: string) => saveQueue(readQueue().map((q) => (mine(q) && q.error && q.body.id === id ? { ...q, error: undefined, tries: undefined, nextAt: undefined } : q)));
// Çakışmada kullanıcı kendi hâlini seçti: gruptaki sürümü görerek üstüne yazar. O arada yine değiştiyse yeniden sorulur.
export const overwriteWithMine = (id: string, version: number) => saveQueue(readQueue().map((q) => (mine(q) && q.error && q.body.id === id ? { ...q, error: undefined, conflict: undefined, tries: undefined, nextAt: undefined, body: { ...q.body, version } } : q)));
// Eşitleme ekranı: sırada bekleyenler ve onlarla ilgili işler.
export const pendingItems = () => readQueue().filter((q) => mine(q) && !q.error);
export const sendNow = () => saveQueue(readQueue().map((q) => (mine(q) && !q.error ? { ...q, nextAt: undefined } : q))); // sayılan denemeler durur
export const discardPending = (item: Queued) => discard(queue, item);
export const lastSync = () => Number(disk().getItem(SEEN)) || null;
export const discardRejected = (id: string) => saveQueue(readQueue().filter((q) => !(mine(q) && q.error && q.body.id === id)));

// Kuyruktaki değişiklikler sırayla sunucu verisinin üstüne uygulanır: eklenen görünür, düzenlenen güncel hâliyle, silinen gizli.
// Reddedilen uygulanmaz: bakiyeye karışmasın (ör. aynı ödemeyi başkası da girmiş), ana ekranda ayrı durur.
const withPending = (groupId: string, d: Data): Data => {
  let expenses = d.expenses;
  for (const q of readQueue().filter((x) => mine(x) && x.groupId === groupId && !x.error)) {
    const op = opOf(q);
    if (op === 'add' && !expenses.some((e) => e.id === q.body.id)) expenses = [{ ...q.body, receiptUri: null, pending: true }, ...expenses];
    if (op === 'edit') expenses = expenses.map((e) => (e.id === q.body.id ? { ...e, ...q.body, date: q.body.date || e.date, pending: true } : e));
    if (op === 'delete') expenses = expenses.filter((e) => e.id !== q.body.id);
  }
  return { ...d, expenses: [...expenses].sort((a, b) => b.date.localeCompare(a.date)) };
};

// Aynı anda tek gönderim: ekran açılışı ile 15 sn'lik yoklama çakışınca aynı kayıt iki kez gönderilmesin. Sorunları ilk çağıran alır.
let flushing: Promise<string[]> | null = null;
export function flushQueue(): Promise<string[]> {
  if (flushing) return flushing.then(() => []);
  flushing = sendQueue().finally(() => { flushing = null; });
  return flushing;
}

async function sendOne(q: Queued) {
  const path = `/groups/${q.groupId}/expenses`;
  if (opOf(q) === 'add') return request(path, 'POST', q.body);
  if (opOf(q) === 'delete') return request(deletePath(q.groupId, q.body), 'DELETE');
  return request(`${path}/${q.body.id}`, 'PUT', { ...q.body, date: q.body.date || undefined }) // boş: tarih değişmedi
    .catch((e: ApiError) => { throw e.status === 404 ? new ApiError(t('Bu harcama gruptan silinmiş.'), 404) : e; });
}

async function sendQueue(): Promise<string[]> {
  const problems = await drain({ ...queue, send: sendOne, sendReceipt: async (q) => request(`/groups/${q.groupId}/expenses/${q.body.id}/receipt`, 'PUT', await receiptBlob(q.receipt!)) });
  return problems.map(({ kind, item: q, reason }) =>
    kind === 'receipt' ? t('"{0}" kaydedildi ama fişi yüklenemedi; fişi yeniden ekleyin.', q.body.title)
      : kind === 'delete' ? t('"{0}" silinemedi: {1}', q.body.title, reason)
        : t('"{0}" {1}gönderilemedi: {2} Kayıt silinmedi; ana ekrandaki "Gönderilemeyenler"den düzeltebilirsin.', q.body.title, opOf(q) === 'add' ? '' : t('düzenlemesi '), reason));
}

type Summary = Omit<Data, 'expenses' | 'hashes'> & { tag: string; months?: Month[]; expenses?: ExpenseDto[] };

// Cihazdaki veriyi sunucununkiyle eşitler: yalnız değişen ayların harcamaları iner. null: hiç değişiklik yok.
async function sync(groupId: string, saved: Data | null): Promise<Data | null> {
  // receiptUri: fişin API yolu; görüntü receiptDataUrl ile token'lı çekilir.
  const fromDto = (list: ExpenseDto[]): Expense[] => list.map(({ hasReceipt, ...e }) => ({ ...e, receiptUri: hasReceipt ? `/groups/${groupId}/expenses/${e.id}/receipt` : null }));
  let expenses = saved?.hashes ? saved.expenses : []; // özetsiz veri eski sürümden kalmıştır
  let hashes: Hashes = saved?.hashes ?? {};
  for (let round = 1; ; round++) {
    const since = round === 1 && saved?.hashes && saved.tag ? `&since=${encodeURIComponent(saved.tag)}` : '';
    const d = await request<Summary | undefined>(`/groups/${groupId}?byMonth=true${since}`);
    if (!d) return null;
    // Sunucu uygulamadan eski olabilir (yayın sürerken ya da eski sürüme dönülünce): o bütün listeyi verir.
    if (!d.months) return { name: d.name, people: d.people, expenses: fromDto(d.expenses ?? []), ownerId: d.ownerId, budgetCents: d.budgetCents };
    expenses = keepCurrent(d.months, hashes, expenses);
    let steady = true;
    for (const part of missing(d.months, hashes)) {
      const r = await request<{ tag: string; expenses: ExpenseDto[] }>(`/groups/${groupId}/expenses?months=${part.join(',')}`);
      expenses = [...expenses, ...fromDto(r.expenses)];
      steady = steady && r.tag === d.tag;
    }
    hashes = Object.fromEntries(d.months.map((m) => [m.month, m.hash]));
    // Parçalar inerken biri değişiklik yaptıysa liste iki ana ait olabilir: özetler yeniden sorulur. Çok yoğun grupta
    // 3 turdan sonra eldeki gösterilir, tag saklanmaz; 15 saniye sonraki yoklama tamamlar.
    if (steady || round === 3) return { name: d.name, people: d.people, expenses, ownerId: d.ownerId, budgetCents: d.budgetCents, tag: steady ? d.tag : undefined, hashes };
  }
}

// offline: sunucuya ulaşılamadı, cihazdaki son veri gösteriliyor.
export async function load(groupId: string): Promise<Data & { offline: boolean }> {
  if (idle()) {
    const reason = t('Uzun süredir kullanılmadı. Yeniden giriş yap.');
    logout({ reason });
    throw new ApiError(reason, 401);
  }
  const saved: Data | null = JSON.parse(disk().getItem(cacheKey(groupId)) ?? 'null');
  try {
    const data = await sync(groupId, saved);
    if (session.token) disk().setItem(SEEN, String(Date.now()));
    if (!data) return { ...withPending(groupId, saved!), offline: false }; // son alınandan beri değişiklik yok
    if (session.token) keep(cacheKey(groupId), data); // cevap beklenirken çıkış yapıldıysa yazma
    return { ...withPending(groupId, data), offline: false };
  } catch (err) {
    if ((err as ApiError).status !== 0 || !saved) throw err;
    return { ...withPending(groupId, saved), offline: true };
  }
}

// Formun önceki denemesi. Sunucu aynı kimliği ikinci kez kaydetmez; ilk deneme aslında ulaşmışsa sonradan değiştirilen alanlar kaybolurdu.
let lastTry: { id: string; form: string; changed: boolean } | null = null;

// Uyarı metni döner (ör. internetsiz kaydedildi); hata ise fırlatır. id formundur: yeniden denemede aynısı gelir.
export async function addExpense(e: NewExpense, receiptTempUri: string | null, id: string): Promise<string | null> {
  const groupId = session.groupId!;
  const body = { ...e, title: e.title.trim(), id, date: e.date ?? new Date().toISOString(), ...(e.kind === 'settlement' && { confirmed: e.confirmed ?? false }) };
  const form = JSON.stringify({ ...e, confirmed: undefined });
  const changed = lastTry?.id === id && (lastTry.changed || lastTry.form !== form);
  lastTry = { id, form, changed };
  // version 0: arada başkası düzelttiyse ezilmez, 409 gelir.
  const fix = { ...e, title: body.title, version: 0 };
  try {
    await request(`/groups/${groupId}/expenses`, 'POST', body);
    if (changed) await request(`/groups/${groupId}/expenses/${id}`, 'PUT', fix);
  } catch (err) {
    if ((err as ApiError).status !== 0) throw err;
    const queued = { userId: myUserId(), groupId, at: Date.now() };
    return keepForLater(() => [...readQueue(), { ...queued, op: 'add', body, receipt: receiptTempUri }, ...(changed ? [{ ...queued, op: 'edit' as const, body: { ...fix, id, date: e.date ?? '' }, receipt: null }] : [])]);
  }
  if (receiptTempUri) {
    try {
      await request(`/groups/${groupId}/expenses/${body.id}/receipt`, 'PUT', await receiptBlob(receiptTempUri));
    } catch (err) {
      // Harcama zaten kaydedildi; hata fırlatılırsa kullanıcı tekrar kaydedip çift kayıt açar.
      return t('Harcama kaydedildi ama fiş yüklenemedi: {0}', (err as Error).message);
    }
  }
  return null;
}

const waitingEdit = (id: string) => (q: Queued) => mine(q) && q.body.id === id && opOf(q) === 'edit';
const dropEdits = (id: string) => saveQueue(readQueue().filter((q) => !waitingEdit(id)(q)));
const queuedAdd = (id: string) => readQueue().some((q) => mine(q) && q.body.id === id && opOf(q) === 'add');

// Uyarı metni döner (internetsiz kuyruğa alındıysa); hata ise fırlatır.
export async function deleteExpense(e: Expense): Promise<string | null> {
  const { receiptUri: _r, pending: _p, dispute: _d, ...body } = e;
  const queued: Queued = { userId: myUserId(), groupId: session.groupId!, op: 'delete', body, receipt: null, at: Date.now() };
  if (queuedAdd(e.id)) {
    // Ekleme sunucuya ulaşmış, cevabı kaybolmuş olabilir: o arada başkası düzelttiyse silinmesin.
    saveQueue(queueDelete(readQueue(), { ...queued, body: { ...body, version: 0 } }));
    return null;
  }
  try {
    await request(deletePath(session.groupId!, e), 'DELETE');
    dropEdits(e.id);
    return null;
  } catch (err) {
    if ((err as ApiError).status !== 0) throw err;
    return keepForLater(() => queueDelete(readQueue(), queued));
  }
}

export async function updateExpense(id: string, e: NewExpense): Promise<string | null> {
  // Bekleyen düzenleme tarihi değiştirdiyse o tarih de gider; form onu zaten değişmiş gösterir.
  const next = { ...e, title: e.title.trim(), date: e.date ?? (readQueue().find((q) => waitingEdit(id)(q) && !q.error)?.body.date || undefined) };
  // Boş date: tarih değişmedi.
  const queued: Queued = { userId: myUserId(), groupId: session.groupId!, op: 'edit', body: { ...next, id, date: next.date ?? '' }, receipt: null, at: Date.now() };
  if (rejected().some((q) => q.body.id === id && opOf(q) === 'add')) {
    saveQueue(queueFix(readQueue(), queued.body));
    return null; // ana ekran açılınca gönderilir
  }
  if (queuedAdd(id)) {
    saveQueue(queueEdit(readQueue(), { ...queued, body: { ...queued.body, version: 0 } })); // silmedeki gibi: başkasının düzeltmesi ezilmesin
    return OFFLINE;
  }
  try {
    await request(`${g()}/expenses/${id}`, 'PUT', next);
    dropEdits(id); // bekleyen ya da reddedilmiş eskisi artık geçersiz
    return null;
  } catch (err) {
    if ((err as ApiError).status !== 0) throw err;
    return keepForLater(() => queueEdit(readQueue(), queued));
  }
}

