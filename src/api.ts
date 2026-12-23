import { useSyncExternalStore } from 'react';
import { Platform, Share } from 'react-native';
import { router } from 'expo-router';
import type { Slot } from './domain/health';
import type { Category, Expense, PaymentMethod, Person } from './domain/settle';
import { exhausted, failedOnce, isDue, onSendError, queueDelete, queueEdit, queueFix, queueReject } from './domain/queue';
import { keepCurrent, missing, type Hashes, type Month } from './domain/months';
import { disk, isShared, read, setShared, write } from './storage';
import { receiptBlob } from './receipt';
import { t } from './i18n';

// Web: API sayfanın kendi adresinde /api altında (geliştirmede metro.config.js aktarır).
// Telefon uygulaması: localhost telefonun kendisidir; .env.local içinde EXPO_PUBLIC_API_URL=http://<bilgisayar IP>:5200 verin.
export const BASE = process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === 'web' ? '/api' : 'http://localhost:5200');
const TOKEN = 'ortakhesap.token';
const GROUP = 'ortakhesap.group';
const USER = 'ortakhesap.user';
const DEMO = 'ortakhesap.demo';
const RENEWED = 'ortakhesap.renewed';
const INVITE = 'ortakhesap.invite';
const GROUPS = 'ortakhesap.groups'; // grup listesinin son hâli: internet yokken de grup değiştirilebilsin
const SEEN = 'ortakhesap.seen'; // sunucudan son veri alınan an
const LEAVING = 'ortakhesap.leaving'; // çıkış yapıldı ama sunucuya söylenemedi (internet yoktu)
const IDLE_MS = 7 * 86_400_000; // oturumun ömrü kadar: oturum ölünce cihazdaki grup verisi de kalmasın
// Web'de token JavaScript'e hiç verilmez: sunucu httpOnly çerez koyar, tarayıcı her API isteğinde kendisi gönderir.
// session.token orada yalnız "giriş yapıldı" işaretidir. Telefonda gerçek token şifreli depoda durur.
const WEB = Platform.OS === 'web';
const COOKIE = 'cookie';

// active: false = gruptan ayrılmış ya da çıkarılmış üye, "ayrıldı" denmiş hesapsız kişi (eski sürümün sakladığı veride yok).
export type Member = Person & { userId: string | null; active?: boolean; limitCents?: number | null };
export const hasLeft = (p: Member) => p.active === false;
// ownerId: üye çıkarabilen kullanıcı. tag: verinin sürümü, değişmediyse sunucu listeyi yeniden göndermez.
export type Data = { name: string; people: Member[]; expenses: Expense[]; ownerId?: string | null; budgetCents?: number | null; tag?: string; hashes?: Hashes };
export type GroupInfo = { id: string; name: string };

export const session = { token: read(TOKEN), groupId: read(GROUP) };

// Oturum bitince ekran kendiliğinden yeniden çizilir; girişe dönüş yalnız logout'taki yönlendirmeye bağlı kalmaz.
const watchers = new Set<() => void>();
export const onSessionChange = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };
const signedIn = () => session.token !== null;
export const useSignedIn = () => useSyncExternalStore(onSessionChange, signedIn, signedIn);
const currentGroup = () => session.groupId;
export const useGroupId = () => useSyncExternalStore(onSessionChange, currentGroup, currentGroup);

// Giriş ekranının nasıl açılacağı: oturum neden kapandı, kayıt formu mu isteniyor (demodan gelen).
type LoginHint = { reason?: string; register?: boolean };
export let loginHint: LoginHint = {};

// 24 saatlik demo hesabı mı? Yalnız ekran için.
export const isDemo = (): boolean => read(DEMO) !== null;

// Giriş yapan kullanıcının kimliği. Yalnız ekranda "sen" demek için; yetkiyi sunucu kontrol eder.
export const myUserId = (): string | null => read(USER);

export function setGroup(id: string | null) {
  session.groupId = id;
  write(GROUP, id);
  watchers.forEach((f) => f());
}

type Auth = { token: string; userId: string };

function setToken(auth: Auth | null, shared = false) {
  setShared(shared);
  if (auth) localStorage.removeItem(LEAVING);
  session.token = auth && (WEB ? COOKIE : auth.token);
  write(TOKEN, session.token);
  write(USER, auth?.userId ?? null);
  write(DEMO, null);
  write(RENEWED, auth && String(Date.now()));
  disk().setItem(SEEN, String(Date.now()));
  if (!auth) setGroup(null);
  watchers.forEach((f) => f());
}

// Grup verisi cihazda kalmasın. Gönderilmemiş kayıtlar silinmez, aynı kişi girince gönderilir.
const clearCache = () => Object.keys(disk()).filter((k) => k.startsWith('ortakhesap.cache.') || k === GROUPS).forEach((k) => disk().removeItem(k));

// Oturumu sunucuda da kapatır (web'de çerezi de siler). İnternet yoksa uygulama yeniden açılınca bir daha denenir.
async function closeSession(token: string | null) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15_000);
  try {
    const res = await fetch(BASE + '/auth/logout', { method: 'POST', signal: abort.signal, headers: token && !WEB ? { Authorization: `Bearer ${token}` } : {} });
    if (res.ok) localStorage.removeItem(LEAVING);
  } catch {
    // LEAVING durur
  } finally {
    clearTimeout(timer);
  }
}
// Yeni giriş bunu bekler: geç gelen çıkış cevabı yeni oturumun çerezini silmesin.
let leaving: Promise<void> = Promise.resolve();

export function logout(hint: LoginHint = {}) {
  loginHint = hint;
  const token = session.token;
  clearCache();
  setToken(null);
  if (WEB) localStorage.setItem(LEAVING, '1');
  leaving = closeSession(token);
  router.replace('/login');
}

// 7 gündür sunucudan veri alınmadıysa oturum ölmüştür: cihazda unutulan grup verisi silinir, yeniden giriş istenir.
const idle = () => Date.now() - Number(disk().getItem(SEEN) ?? Date.now()) > IDLE_MS;
if (typeof localStorage !== 'undefined') {
  if (!session.token || idle()) clearCache();
  if (!disk().getItem(SEEN)) disk().setItem(SEEN, String(Date.now()));
  if (WEB && !session.token && localStorage.getItem(LEAVING)) leaving = closeSession(null);
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

// Donan bağlantı (zayıf Wi-Fi) "Kaydediliyor…"da bırakmasın: süre dolunca internet yokmuş gibi davranılır, kayıt kuyruğa girer.
// 45 sn: uyuyan sunucunun açılması 30 sn sürebilir. Fiş yüklemesi daha uzun sürebilir.
async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), path.endsWith('/receipt') ? 120_000 : 45_000);
  try {
    return await send<T>(path, method, body, abort.signal);
  } catch (e) {
    throw e instanceof ApiError ? e : new ApiError(t('Sunucuya ulaşılamadı'), 0); // cevabın gövdesi yarıda kesildi
  } finally {
    clearTimeout(timer);
  }
}

async function send<T>(path: string, method: string, body: unknown, signal: AbortSignal): Promise<T> {
  const headers: Record<string, string> = {};
  if (session.token && !WEB) headers.Authorization = `Bearer ${session.token}`;
  if (body !== undefined && !(body instanceof Blob)) headers['Content-Type'] = 'application/json';
  if (body instanceof Blob) headers['Content-Type'] = 'image/jpeg'; // sunucu gerçek türü içerikten belirler
  let res: Response;
  try {
    res = await fetch(BASE + path, { method, headers, signal, body: body instanceof Blob ? body : body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(t('Sunucuya ulaşılamadı'), 0);
  }
  // Ara sunucu (proxy) API'ye ulaşamadı: internet yokmuş gibi davran, kayıt kuyruğa girsin.
  // Kopuk ngrok tüneli 404 döner; bu başlık olmazsa bekleyen silme "zaten silinmiş" sanılıp kaybolur.
  // Gövdesinde kendi mesajımız varsa cevap veren API'dir (ör. "Demo şu an çok yoğun"): mesaj gösterilir.
  if ([502, 503, 504].includes(res.status) || res.headers.get('ngrok-error-code')) {
    const own = await res.json().catch(() => null);
    throw typeof own?.error === 'string' ? new ApiError(t(own.error), res.status) : new ApiError(t('Sunucuya ulaşılamadı'), 0);
  }
  // Süresi dolmuş veya geçersiz token: girişe dön.
  if (res.status === 401 && session.token) logout({ reason: SIGNED_OUT });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new ApiError(err?.error ? t(err.error) : (res.status === 401 ? SIGNED_OUT : res.status === 403 ? t('Artık bu grubun üyesi değilsin.') : t('Sunucu hatası ({0})', res.status)), res.status);
  }
  return (res.status === 204 ? undefined : path.endsWith('/receipt') ? res.blob() : (res.headers.get('content-type') ?? '').startsWith('text/csv') ? res.text() : res.json()) as T;
}

const SIGNED_OUT = t('Oturumun kapandı. Yeniden giriş yap.');
const g = () => `/groups/${session.groupId}`;

// shared: ortak cihaz (yalnız web). Oturum tarayıcı kapanınca, en geç 12 saatte biter; cihaza grup verisi yazılmaz.
export async function register(email: string, password: string, name: string, shared = false) {
  await leaving;
  setToken(await request<Auth>('/auth/register', 'POST', { email, password, name, shared }), shared);
}

export async function login(email: string, password: string, shared = false) {
  await leaving;
  setToken(await request<Auth>('/auth/login', 'POST', { email, password, shared }), shared);
}

// Günde bir yeni token: uygulamayı kullanan kişi 7 günde bir yeniden giriş yapmasın. Olmazsa ertesi gün yine denenir.
export async function renewSession() {
  if (!session.token || isDemo() || isShared() || Date.now() - Number(read(RENEWED) ?? 0) < 86_400_000) return;
  write(RENEWED, String(Date.now()));
  const user = myUserId();
  const auth = await request<Auth>('/auth/renew', 'POST').catch(() => null);
  if (!auth) return;
  // Cevap beklenirken çıkış yapıldıysa sunucunun koyduğu yeni çerez cihazda kalmasın.
  if (!session.token || myUserId() !== user) return WEB ? logout() : undefined;
  if (!WEB) write(TOKEN, (session.token = auth.token));
}

// Şifre sıfırlama: e-postaya bağlantı gider; bağlantıdaki token ile yeni şifre konur.
export const forgotPassword = (email: string) => request<void>('/auth/forgot', 'POST', { email });
export const verifyEmail = (token: string) => request<void>('/auth/verify', 'POST', { token });
export const resendVerification = () => request<void>('/me/verify', 'POST');
export const resetPassword = (token: string, password: string) => request<void>('/auth/reset', 'POST', { token, password });

// Sunucu ziyaretçiye özel, 24 saatlik bir demo hesabı açar.
export async function demoLogin() {
  await leaving;
  setToken(await request<Auth>('/auth/demo', 'POST'));
  write(DEMO, '1');
}

export const me = () => request<{ email: string; name: string; verifyEmail?: boolean }>('/me');
export async function groups(): Promise<GroupInfo[]> {
  try {
    const list = await request<GroupInfo[]>('/groups');
    if (session.token) keep(GROUPS, list);
    return list;
  } catch (err) {
    const saved = disk().getItem(GROUPS);
    if ((err as ApiError).status !== 0 || !saved) throw err;
    return JSON.parse(saved);
  }
}
export const createGroup = (name: string) => request<GroupInfo>('/groups', 'POST', { name });
// Katılmadan önce: grupta adı yazılı, hesabı olmayan kişiler. personId verilirse katılan o kişi olur (eski kayıtları onundur).
export const joinPeople = (code: string) => request<Person[]>('/groups/join/people', 'POST', { code });
export const joinGroup = (code: string, personId?: string) => request<GroupInfo>('/groups/join', 'POST', { code, personId });
// Davet bağlantısı siteyi kodla açar. Giriş yapılmamışsa kod saklanır, girişten sonra dolu gelir.
export const inviteLink = (code: string) => `${WEB ? globalThis.location.origin : BASE.replace(/\/api$/, '')}/groups?code=${code}`;
export const savedInvite = () => read(INVITE);
export const saveInvite = (code: string | null) => write(INVITE, code);
export const inviteCode = (renew = false) => request<{ code: string; expiresAt: string }>(`${g()}/invite${renew ? '?renew=true' : ''}`, 'POST');

export type Activity = { id: string; kind: string; at: string; userId: string; actor: string; title: string | null; amountCents: number | null; detail: string | null };
export const ACTIVITY_PAGE = 100; // sunucudaki sayfa boyutuyla aynı
export type ActivityFilter = { type?: 'added' | 'edited' | 'deleted' | 'other'; userId?: string };
// last: eldeki en eski kayıt; ondan öncekiler gelir.
export const activity = (f: ActivityFilter = {}, last?: Activity) => request<Activity[]>(`${g()}/activity?${new URLSearchParams({ ...f, ...(last && { before: last.at, beforeId: last.id }) })}`);

type ExpenseDto = Omit<Expense, 'receiptUri'> & { hasReceipt: boolean };

// ---- İnternetsiz çalışma ----
// Son alınan grup verisi cihazda saklanır: internet yokken uygulama onunla açılır.
// İnternetsiz eklenen harcama kuyruğa girer, kimliği ve saati cihazda üretilir; bağlantı gelince gönderilir.
// Sunucu aynı kimliği ikinci kez kaydetmez, bu yüzden yarıda kalan gönderim güvenle tekrarlanır.
// İnternetsiz düzenleme ve silme de kuyruğa girer, sırayla gönderilir. İtiraz bağlantı ister.
// shortcut: web'de seçilen fişin geçici adresi sayfa yenilenince kaybolur; o fiş gönderilemezse kullanıcıya söylenir.
type NewExpense = { title: string; amountCents: number; payerId: string; participantIds: string[]; kind: Expense['kind']; method: PaymentMethod; category: Category; shares?: number[] | null; date?: string; version?: number; confirmed?: boolean };
// op yoksa 'add' (eski sürümün kuyruğu).
type Queued = { userId: string | null; groupId: string; op?: 'add' | 'edit' | 'delete'; body: NewExpense & { id: string; date: string }; receipt: string | null; error?: string; conflict?: boolean; tries?: number; nextAt?: number; at?: number };
const opOf = (q: Queued) => q.op ?? 'add';
// Sürümle silinir: silen görmeden düzeltilmiş kaydı sunucu silmez (409).
const deletePath = (groupId: string, e: { id: string; version?: number }) => `/groups/${groupId}/expenses/${e.id}${e.version === undefined ? '' : `?version=${e.version}`}`;
const OFFLINE = t('İnternet yok: değişiklik bu cihazda tutuldu, bağlantı gelince kendiliğinden gönderilecek.');
const QUEUE = 'ortakhesap.queue';
const cacheKey = (groupId: string) => `ortakhesap.cache.${groupId}`;

// Cihazdaki kopya. Depo doluysa yazılmadan devam edilir: gelen veri yine gösterilsin, yalnız internetsiz açılışta eskisi görünür.
function keep(key: string, value: unknown) {
  try {
    disk().setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('Cihaza kaydedilemedi', e);
  }
}

const readQueue = (): Queued[] => JSON.parse(disk().getItem(QUEUE) ?? '[]');
const saveQueue = (q: Queued[]) => disk().setItem(QUEUE, JSON.stringify(q));
// İnternet yokken değişikliği cihazda tutar. Ortak cihazda tutmaz: sekme kapanınca sessizce kaybolurdu, kullanıcıya söylenir.
function keepForLater(next: () => Queued[]): string {
  if (isShared()) throw new ApiError(t('İnternet yok. Ortak cihazda kayıt saklanmaz; bağlantı gelince yeniden dene.'), 0);
  saveQueue(next());
  return OFFLINE;
}
// Kuyruk kullanıcıya bağlı: aynı cihazda başka biri giriş yaparsa öncekinin kayıtları onun adına gönderilmez.
const mine = (q: Queued) => q.userId === myUserId();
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
export const discardPending = (id: string) => saveQueue(readQueue().filter((q) => !(mine(q) && !q.error && q.body.id === id)));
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

// Kuyruğu sırayla gönderir. Geçici sorunda (internet yok, oturum bitti, sunucu hatası) kayıt kuyrukta kalır, sonra yine
// denenir; sunucu reddederse (ör. kişi silinmiş) kayıt düzeltilmek üzere ayrılır ve mesajı döner.
// Aynı anda tek gönderim: ekran açılışı ile 15 sn'lik yoklama çakışınca aynı kayıt iki kez gönderilmesin. Sorunları ilk çağıran alır.
let flushing: Promise<string[]> | null = null;
export function flushQueue(): Promise<string[]> {
  if (flushing) return flushing.then(() => []);
  flushing = sendQueue().finally(() => { flushing = null; });
  return flushing;
}

async function sendQueue(): Promise<string[]> {
  const problems: string[] = [];
  const bad = new Set<string>(); // önceki işi gitmeyen kaydın sonraki işi de bu turda gönderilmez: düzenleme eklemeden önce varmasın
  for (const q of readQueue().filter((x) => mine(x) && !x.error)) {
    if (!mine(q)) break; // tur sürerken hesap değişti: kayıt başkasının oturumuyla gitmesin
    if (bad.has(q.body.id)) continue;
    if (!isDue(q, Date.now())) {
      bad.add(q.body.id);
      continue;
    }
    let key = JSON.stringify(q);
    if (!readQueue().some((x) => JSON.stringify(x) === key)) continue; // tur sürerken silinmiş ya da yerine yenisi yazılmış
    const op = opOf(q);
    const path = `/groups/${q.groupId}/expenses`;
    try {
      if (op === 'add') await request(path, 'POST', q.body);
      if (op === 'edit') await request(`${path}/${q.body.id}`, 'PUT', { ...q.body, date: q.body.date || undefined }); // boş: tarih değişmedi
      if (op === 'delete') await request(deletePath(q.groupId, q.body), 'DELETE');
    } catch (err) {
      const status = (err as ApiError).status;
      const next = onSendError(status);
      if (next === 'stop') break;
      const failed = next === 'skip' ? failedOnce(q, Date.now()) : q;
      if (next === 'skip') {
        const before = key;
        key = JSON.stringify(failed);
        saveQueue(readQueue().map((x) => (JSON.stringify(x) === before ? failed : x)));
        bad.add(q.body.id);
        if (!exhausted(failed)) continue;
      }
      const reason = (err as Error).message;
      if (op !== 'delete') {
        const queue = readQueue();
        const item = queue.find((x) => JSON.stringify(x) === key); // bu arada silinmiş ya da değişmiş olabilir
        if (item) saveQueue(queueReject(queue, item, reason).map((x) => (x.body.id === q.body.id && x.error ? { ...x, conflict: status === 409 } : x)));
        bad.add(q.body.id);
        problems.push(t('"{0}" {1}gönderilemedi: {2} Kayıt silinmedi; ana ekrandaki "Gönderilemeyenler"den düzeltebilirsin.', q.body.title, op === 'add' ? '' : t('düzenlemesi '), reason));
        continue;
      }
      // Silinecek kayıt zaten yoksa iş olmuş demektir.
      if (status !== 404) problems.push(t('"{0}" silinemedi: {1}', q.body.title, reason));
    }
    saveQueue(readQueue().filter((x) => JSON.stringify(x) !== key));
    if (q.receipt) {
      try {
        await request(`/groups/${q.groupId}/expenses/${q.body.id}/receipt`, 'PUT', await receiptBlob(q.receipt));
      } catch {
        problems.push(t('"{0}" kaydedildi ama fişi yüklenemedi; fişi yeniden ekleyin.', q.body.title));
      }
    }
  }
  return problems;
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

export const addPerson = (name: string) => request(`${g()}/people`, 'POST', { name: name.trim() });
export const renamePerson = (id: string, name: string) => request(`${g()}/people/${id}`, 'PUT', { name: name.trim() });
export const deletePerson = (id: string) => request(`${g()}/people/${id}`, 'DELETE');
export const removeMember = (id: string) => request(`${g()}/people/${id}/remove`, 'POST');
export const unlinkPerson = (id: string) => request(`${g()}/people/${id}/unlink`, 'POST');
export const setLeft = (id: string, left: boolean) => request(`${g()}/people/${id}/left`, 'POST', { left });
export const claimPerson = (id: string) => request(`${g()}/people/${id}/claim`, 'POST');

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

// Sonradan fiş ekle ya da değiştir (bağlantı ister).
export const uploadReceipt = async (id: string, uri: string) => request<void>(`${g()}/expenses/${id}/receipt`, 'PUT', await receiptBlob(uri));

export const disputeExpense = (e: Expense, note: string) => request(`${g()}/expenses/${e.id}/dispute`, 'POST', { note: note.trim() });
export const resolveDispute = (e: Expense) => request(`${g()}/expenses/${e.id}/dispute`, 'DELETE');

// <Image> Authorization başlığı gönderemez (web'de hiç); fiş token'la çekilip data URL'e çevrilir.
export async function receiptDataUrl(path: string): Promise<string> {
  const blob = await request<Blob>(path);
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });
}

// ---- Hesap güvenliği ----

// Diğer cihazlardaki oturumlar kapanır; bu cihaz yeni token (web'de yeni çerez) alır.
export async function changePassword(current: string, next: string) {
  setToken(await request<Auth>('/me/password', 'POST', { current, new: next }), isShared());
}

export const changeEmail = (email: string, password: string) => request<void>('/me/email', 'POST', { email, password });

// Açık oturumlar: istenen cihaz uzaktan kapatılır. id verilmezse bu cihaz dışındakilerin hepsi.
export type DeviceSession = { id: string; device: string; shared: boolean; current: boolean; lastSeenAt: string; createdAt: string };
export const sessions = () => request<DeviceSession[]>('/me/sessions');
export const endSession = (id?: string) => request<void>(`/me/sessions${id ? `/${id}` : ''}`, 'DELETE');

// Hesap kalıcı olarak silinir; bu kullanıcının gönderilmemiş kayıtları da cihazdan atılır. removeName: gruplardaki adı da gider.
export async function deleteAccount(password: string, removeName: boolean) {
  await request('/me/delete', 'POST', { password, removeName });
  saveQueue(readQueue().filter((q) => !mine(q)));
  logout();
}

// ---- Grup ayarları ----
// null: bütçe ya da limit kalkar.
export const setBudget = (amountCents: number | null) => request(`${g()}/budget`, 'PUT', { amountCents });
export const setLimit = (id: string, amountCents: number | null) => request(`${g()}/people/${id}/limit`, 'PUT', { amountCents });
export const pushKey = () => request<{ key: string }>('/push/key');
export const savedPush = () => request<{ endpoint: string | null }>('/me/push');
export const savePush = (endpoint: string | null) => request<void>('/me/push', endpoint ? 'POST' : 'DELETE', endpoint ? { endpoint } : undefined);
export const renameGroup = (name: string) => request(g(), 'PUT', { name: name.trim() });
// deleteGroup: son üye ayrılıyor, grup kayıtlarıyla silinsin. Verilmezse sunucu son üyenin ayrılmasını reddeder.
export async function leaveGroup(deleteGroup: boolean) {
  await request(`${g()}/leave${deleteGroup ? '?deleteGroup=true' : ''}`, 'POST');
  forgetGroup(session.groupId!);
}
// Artık üyesi olunmayan grubun verisi cihazda kalmasın.
export function forgetGroup(groupId: string) {
  disk().removeItem(cacheKey(groupId));
  disk().removeItem(GROUPS);
  if (session.groupId === groupId) setGroup(null);
}

// Web'de dosya olarak iner; telefonda paylaşım penceresiyle (mesaj, e-posta, Drive) gönderilir.
// shortcut: telefonda dosya değil metin paylaşılır; dosya eki gerekirse expo-sharing + expo-file-system.
export async function exportCsv(groupName: string) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const text = await request<string>(`${g()}/export.csv?tz=${encodeURIComponent(tz)}`);
  const file = `${groupName || 'ortak-hesap'}-${new Date().toISOString().slice(0, 10)}.csv`;
  if (WEB) {
    const a = document.createElement('a');
    // BOM: res.text() onu siler; olmadan Excel Türkçe karakterleri bozuk gösterir.
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }));
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000); // hemen silinirse bazı tarayıcılar indirmeyi iptal eder
  } else {
    await Share.share({ title: file, message: text });
  }
}

export type ServerStatus = { version: string | null; metrics: { uptimeMinutes: number; p50Ms: number; p95Ms: number; history: Slot[]; recentServerErrors: number; recentClientErrors: number;
  // Eski sunucuda yoktur (yayın sürerken ya da eski sürüme dönülünce).
  spread?: { underMs: number | null; count: number }[];
  routes?: { route: string; count: number; errors: number; avgMs: number; maxMs: number }[];
  database?: { queries: number; errors: number; p50Ms: number; p95Ms: number; maxMs: number; slow: number; slowMs: number };
  process?: { memoryMb: number; cpuPercent: number } } };
export async function serverStatus(): Promise<ServerStatus> {
  const [health, metrics] = await Promise.all([request<{ version: string | null }>('/health'), request<ServerStatus['metrics']>('/health/metrics')]);
  return { version: health.version, metrics };
}
