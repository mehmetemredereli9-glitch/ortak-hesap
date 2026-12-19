import 'expo-sqlite/localStorage/install'; // telefonda da localStorage (SQLite üstünde); web'de tarayıcınınki
import { useSyncExternalStore } from 'react';
import { Platform, Share } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import type { Category, Expense, PaymentMethod, Person } from './domain/settle';
import { onSendError, queueDelete, queueEdit } from './domain/queue';
import { read, write } from './storage';
import { receiptBlob } from './receipt';

// Web: API sayfanın kendi adresinde /api altında (geliştirmede metro.config.js aktarır).
// Telefon uygulaması: localhost telefonun kendisidir; .env.local içinde EXPO_PUBLIC_API_URL=http://<bilgisayar IP>:5200 verin.
const BASE = process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === 'web' ? '/api' : 'http://localhost:5200');
const TOKEN = 'ortakhesap.token';
const GROUP = 'ortakhesap.group';
const USER = 'ortakhesap.user';
const DEMO = 'ortakhesap.demo';
// Web'de token JavaScript'e hiç verilmez: sunucu httpOnly çerez koyar, tarayıcı her API isteğinde kendisi gönderir.
// session.token orada yalnız "giriş yapıldı" işaretidir. Telefonda gerçek token şifreli depoda durur.
const WEB = Platform.OS === 'web';
const COOKIE = 'cookie';

export type Member = Person & { userId: string | null };
export type Data = { name: string; people: Member[]; expenses: Expense[] };
export type GroupInfo = { id: string; name: string };

export const session = { token: read(TOKEN), groupId: read(GROUP) };

// Oturum bitince ekran kendiliğinden yeniden çizilir; girişe dönüş yalnız logout'taki yönlendirmeye bağlı kalmaz.
const watchers = new Set<() => void>();
const subscribe = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };
const signedIn = () => session.token !== null;
export const useSignedIn = () => useSyncExternalStore(subscribe, signedIn, signedIn);

// 24 saatlik demo hesabı mı? Yalnız ekran için.
export const isDemo = (): boolean => read(DEMO) !== null;

// Giriş yapan kullanıcının kimliği. Yalnız ekranda "sen" demek için; yetkiyi sunucu kontrol eder.
export const myUserId = (): string | null => read(USER);

export function setGroup(id: string | null) {
  session.groupId = id;
  write(GROUP, id);
}

function setToken(auth: { token: string; userId: string } | null) {
  session.token = auth && (WEB ? COOKIE : auth.token);
  write(TOKEN, session.token);
  write(USER, auth?.userId ?? null);
  write(DEMO, null);
  if (!auth) setGroup(null);
  watchers.forEach((f) => f());
}

export function logout() {
  // Grup verisi cihazda kalmasın (ortak cihaz). Gönderilmemiş kayıtlar silinmez, aynı kişi girince gönderilir.
  Object.keys(localStorage).filter((k) => k.startsWith('ortakhesap.cache.')).forEach((k) => localStorage.removeItem(k));
  if (WEB) void fetch(BASE + '/auth/logout', { method: 'POST' }).catch(() => {}); // çerezi sunucu siler
  setToken(null);
  router.replace('/login');
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (session.token && !WEB) headers.Authorization = `Bearer ${session.token}`;
  if (body !== undefined && !(body instanceof Blob)) headers['Content-Type'] = 'application/json';
  if (body instanceof Blob) headers['Content-Type'] = 'image/jpeg'; // sunucu gerçek türü içerikten belirler
  let res: Response;
  try {
    res = await fetch(BASE + path, { method, headers, body: body instanceof Blob ? body : body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError('Sunucuya ulaşılamadı', 0);
  }
  // Ara sunucu (proxy) API'ye ulaşamadı: internet yokmuş gibi davran, kayıt kuyruğa girsin.
  // Kopuk ngrok tüneli 404 döner; bu başlık olmazsa bekleyen silme "zaten silinmiş" sanılıp kaybolur.
  // Gövdesinde kendi mesajımız varsa cevap veren API'dir (ör. "Demo şu an çok yoğun"): mesaj gösterilir.
  if ([502, 503, 504].includes(res.status) || res.headers.get('ngrok-error-code')) {
    const own = await res.json().catch(() => null);
    throw typeof own?.error === 'string' ? new ApiError(own.error, res.status) : new ApiError('Sunucuya ulaşılamadı', 0);
  }
  // Süresi dolmuş veya geçersiz token: girişe dön.
  if (res.status === 401 && session.token) logout();
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new ApiError(err?.error ?? `Sunucu hatası (${res.status})`, res.status);
  }
  return (res.status === 204 ? undefined : path.endsWith('/receipt') ? res.blob() : (res.headers.get('content-type') ?? '').startsWith('text/csv') ? res.text() : res.json()) as T;
}

const g = () => `/groups/${session.groupId}`;

export async function register(email: string, password: string, name: string) {
  setToken(await request<{ token: string; userId: string }>('/auth/register', 'POST', { email, password, name }));
}

export async function login(email: string, password: string) {
  setToken(await request<{ token: string; userId: string }>('/auth/login', 'POST', { email, password }));
}

// Şifre sıfırlama: e-postaya bağlantı gider; bağlantıdaki token ile yeni şifre konur.
export const forgotPassword = (email: string) => request<void>('/auth/forgot', 'POST', { email });
export const resetPassword = (token: string, password: string) => request<void>('/auth/reset', 'POST', { token, password });

// Sunucu ziyaretçiye özel, 24 saatlik bir demo hesabı açar.
export async function demoLogin() {
  setToken(await request<{ token: string; userId: string }>('/auth/demo', 'POST'));
  write(DEMO, '1');
}

export const me = () => request<{ email: string; name: string }>('/me');
export const groups = () => request<GroupInfo[]>('/groups');
export const createGroup = (name: string) => request<GroupInfo>('/groups', 'POST', { name });
export const joinGroup = (code: string) => request<GroupInfo>('/groups/join', 'POST', { code });
export const inviteCode = (renew = false) => request<{ code: string; expiresAt: string }>(`${g()}/invite${renew ? '?renew=true' : ''}`, 'POST');

export type Activity = { id: string; kind: string; at: string; userId: string; actor: string; title: string | null; amountCents: number | null; detail: string | null };
export const ACTIVITY_PAGE = 100; // sunucudaki sayfa boyutuyla aynı
export const activity = (before?: string) => request<Activity[]>(`${g()}/activity${before ? `?before=${encodeURIComponent(before)}` : ''}`);

type ExpenseDto = Omit<Expense, 'receiptUri'> & { hasReceipt: boolean };

// ---- İnternetsiz çalışma ----
// Son alınan grup verisi cihazda saklanır: internet yokken uygulama onunla açılır.
// İnternetsiz eklenen harcama kuyruğa girer, kimliği ve saati cihazda üretilir; bağlantı gelince gönderilir.
// Sunucu aynı kimliği ikinci kez kaydetmez, bu yüzden yarıda kalan gönderim güvenle tekrarlanır.
// İnternetsiz düzenleme ve silme de kuyruğa girer, sırayla gönderilir. İtiraz bağlantı ister.
// shortcut: web'de seçilen fişin geçici adresi sayfa yenilenince kaybolur; o fiş gönderilemezse kullanıcıya söylenir.
type NewExpense = { title: string; amountCents: number; payerId: string; participantIds: string[]; kind: Expense['kind']; method: PaymentMethod; category: Category; shares?: number[] | null; date?: string; version?: number };
// op yoksa 'add' (eski sürümün kuyruğu).
type Queued = { userId: string | null; groupId: string; op?: 'add' | 'edit' | 'delete'; body: NewExpense & { id: string; date: string }; receipt: string | null };
const opOf = (q: Queued) => q.op ?? 'add';
const OFFLINE = 'İnternet yok: değişiklik bu cihazda tutuldu, bağlantı gelince kendiliğinden gönderilecek.';
const QUEUE = 'ortakhesap.queue';
const cacheKey = (groupId: string) => `ortakhesap.cache.${groupId}`;

const readQueue = (): Queued[] => JSON.parse(localStorage.getItem(QUEUE) ?? '[]');
const saveQueue = (q: Queued[]) => localStorage.setItem(QUEUE, JSON.stringify(q));
// Kuyruk kullanıcıya bağlı: aynı cihazda başka biri giriş yaparsa öncekinin kayıtları onun adına gönderilmez.
const mine = (q: Queued) => q.userId === myUserId();
export const pendingCount = () => readQueue().filter(mine).length;

// Kuyruktaki değişiklikler sırayla sunucu verisinin üstüne uygulanır: eklenen görünür, düzenlenen güncel hâliyle, silinen gizli.
const withPending = (groupId: string, d: Data): Data => {
  let expenses = d.expenses;
  for (const q of readQueue().filter((x) => mine(x) && x.groupId === groupId)) {
    const op = opOf(q);
    if (op === 'add' && !expenses.some((e) => e.id === q.body.id)) expenses = [{ ...q.body, receiptUri: null, pending: true }, ...expenses];
    if (op === 'edit') expenses = expenses.map((e) => (e.id === q.body.id ? { ...e, ...q.body, date: q.body.date || e.date, pending: true } : e));
    if (op === 'delete') expenses = expenses.filter((e) => e.id !== q.body.id);
  }
  return { ...d, expenses: [...expenses].sort((a, b) => b.date.localeCompare(a.date)) };
};

// Kuyruğu sırayla gönderir. Geçici sorunda (internet yok, oturum bitti, sunucu hatası) kayıt kuyrukta kalır, sonra yine
// denenir; sunucu reddederse (ör. kişi silinmiş) kayıt atılır ve mesajı döner.
// Aynı anda tek gönderim: ekran açılışı ile 15 sn'lik yoklama çakışınca aynı kayıt iki kez gönderilmesin. Sorunları ilk çağıran alır.
let flushing: Promise<string[]> | null = null;
export function flushQueue(): Promise<string[]> {
  if (flushing) return flushing.then(() => []);
  flushing = sendQueue().finally(() => { flushing = null; });
  return flushing;
}

async function sendQueue(): Promise<string[]> {
  const problems: string[] = [];
  for (const q of readQueue().filter(mine)) {
    const op = opOf(q);
    const path = `/groups/${q.groupId}/expenses`;
    try {
      if (op === 'add') await request(path, 'POST', q.body);
      if (op === 'edit') await request(`${path}/${q.body.id}`, 'PUT', { ...q.body, date: q.body.date || undefined }); // boş: tarih değişmedi
      if (op === 'delete') await request(`${path}/${q.body.id}`, 'DELETE');
    } catch (err) {
      const status = (err as ApiError).status;
      const next = onSendError(status);
      if (next === 'stop') break;
      if (next === 'skip') continue;
      // Silinecek kayıt zaten yoksa iş olmuş demektir.
      if (!(op === 'delete' && status === 404))
        problems.push(`"${q.body.title}" ${op === 'add' ? 'gönderilemedi' : op === 'edit' ? 'düzenlemesi gönderilemedi' : 'silinemedi'}: ${(err as Error).message}`);
    }
    const done = JSON.stringify(q);
    saveQueue(readQueue().filter((x) => JSON.stringify(x) !== done));
    if (q.receipt) {
      try {
        await request(`/groups/${q.groupId}/expenses/${q.body.id}/receipt`, 'PUT', await receiptBlob(q.receipt));
      } catch {
        problems.push(`"${q.body.title}" kaydedildi ama fişi yüklenemedi; fişi yeniden ekleyin.`);
      }
    }
  }
  return problems;
}

// offline: sunucuya ulaşılamadı, cihazdaki son veri gösteriliyor.
export async function load(groupId: string): Promise<Data & { offline: boolean }> {
  try {
    const d = await request<{ name: string; people: Member[]; expenses: ExpenseDto[] }>(`/groups/${groupId}`);
    // receiptUri: fişin API yolu; görüntü receiptDataUrl ile token'lı çekilir.
    const expenses = d.expenses.map(({ hasReceipt, ...e }) => ({ ...e, receiptUri: hasReceipt ? `/groups/${groupId}/expenses/${e.id}/receipt` : null }));
    const data = { name: d.name, people: d.people, expenses };
    localStorage.setItem(cacheKey(groupId), JSON.stringify(data));
    return { ...withPending(groupId, data), offline: false };
  } catch (err) {
    const saved = localStorage.getItem(cacheKey(groupId));
    if ((err as ApiError).status !== 0 || !saved) throw err;
    return { ...withPending(groupId, JSON.parse(saved)), offline: true };
  }
}

export const addPerson = (name: string) => request(`${g()}/people`, 'POST', { name: name.trim() });
export const deletePerson = (id: string) => request(`${g()}/people/${id}`, 'DELETE');

// Uyarı metni döner (ör. internetsiz kaydedildi); hata ise fırlatır.
export async function addExpense(e: NewExpense, receiptTempUri: string | null): Promise<string | null> {
  const groupId = session.groupId!;
  const body = { ...e, title: e.title.trim(), id: randomUUID(), date: e.date ?? new Date().toISOString() };
  try {
    await request(`/groups/${groupId}/expenses`, 'POST', body);
  } catch (err) {
    if ((err as ApiError).status !== 0) throw err;
    saveQueue([...readQueue(), { userId: myUserId(), groupId, op: 'add', body, receipt: receiptTempUri }]);
    return OFFLINE;
  }
  if (receiptTempUri) {
    try {
      await request(`/groups/${groupId}/expenses/${body.id}/receipt`, 'PUT', await receiptBlob(receiptTempUri));
    } catch (err) {
      // Harcama zaten kaydedildi; hata fırlatılırsa kullanıcı tekrar kaydedip çift kayıt açar.
      return `Harcama kaydedildi ama fiş yüklenemedi: ${(err as Error).message}`;
    }
  }
  return null;
}

const queuedAdd = (id: string) => readQueue().some((q) => mine(q) && q.body.id === id && opOf(q) === 'add');

// Uyarı metni döner (internetsiz kuyruğa alındıysa); hata ise fırlatır.
export async function deleteExpense(e: Expense): Promise<string | null> {
  const { receiptUri: _r, pending: _p, dispute: _d, ...body } = e;
  const queued: Queued = { userId: myUserId(), groupId: session.groupId!, op: 'delete', body, receipt: null };
  if (queuedAdd(e.id)) {
    saveQueue(queueDelete(readQueue(), queued));
    return null;
  }
  saveQueue(readQueue().filter((q) => !(q.body.id === e.id && opOf(q) === 'edit'))); // silinecekse bekleyen düzenleme anlamsız
  try {
    await request(`${g()}/expenses/${e.id}`, 'DELETE');
    return null;
  } catch (err) {
    if ((err as ApiError).status !== 0) throw err;
    saveQueue(queueDelete(readQueue(), queued));
    return OFFLINE;
  }
}

export async function updateExpense(id: string, e: NewExpense): Promise<string | null> {
  const next = { ...e, title: e.title.trim() };
  // Boş date: tarih değişmedi.
  const queued: Queued = { userId: myUserId(), groupId: session.groupId!, op: 'edit', body: { ...next, id, date: next.date ?? '' }, receipt: null };
  if (queuedAdd(id)) {
    saveQueue(queueEdit(readQueue(), queued));
    return OFFLINE;
  }
  try {
    await request(`${g()}/expenses/${id}`, 'PUT', next);
    return null;
  } catch (err) {
    if ((err as ApiError).status !== 0) throw err;
    saveQueue(queueEdit(readQueue(), queued));
    return OFFLINE;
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
  setToken(await request<{ token: string; userId: string }>('/me/password', 'POST', { current, new: next }));
}

// Hesap kalıcı olarak silinir; bu kullanıcının gönderilmemiş kayıtları da cihazdan atılır.
export async function deleteAccount(password: string) {
  await request('/me/delete', 'POST', { password });
  saveQueue(readQueue().filter((q) => !mine(q)));
  logout();
}

// ---- Grup ayarları ----
export const renameGroup = (name: string) => request(g(), 'PUT', { name: name.trim() });
export async function leaveGroup() {
  await request(`${g()}/leave`, 'POST');
  localStorage.removeItem(cacheKey(session.groupId!));
  setGroup(null);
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
