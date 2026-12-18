import { Platform } from 'react-native';
import { router } from 'expo-router';
import type { Category, Expense, PaymentMethod, Person } from './domain/settle';
import { read, write } from './storage';
import { receiptBlob } from './receipt';

// Web: API sayfanın kendi adresinde /api altında (geliştirmede metro.config.js aktarır).
// Telefon uygulaması: localhost telefonun kendisidir; .env.local içinde EXPO_PUBLIC_API_URL=http://<bilgisayar IP>:5200 verin.
const BASE = process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === 'web' ? '/api' : 'http://localhost:5200');
const TOKEN = 'ortakhesap.token';
const GROUP = 'ortakhesap.group';
const USER = 'ortakhesap.user';
// Web'de token JavaScript'e hiç verilmez: sunucu httpOnly çerez koyar, tarayıcı her API isteğinde kendisi gönderir.
// session.token orada yalnız "giriş yapıldı" işaretidir. Telefonda gerçek token şifreli depoda durur.
const WEB = Platform.OS === 'web';
const COOKIE = 'cookie';

export type Member = Person & { userId: string | null };
export type Data = { name: string; people: Member[]; expenses: Expense[] };
export type GroupInfo = { id: string; name: string };

export const session = { token: read(TOKEN), groupId: read(GROUP) };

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
  if (!auth) setGroup(null);
}

export function logout() {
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
  if (body instanceof Blob) headers['Content-Type'] = 'image/jpeg';
  let res: Response;
  try {
    res = await fetch(BASE + path, { method, headers, body: body instanceof Blob ? body : body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError('Sunucuya ulaşılamadı', 0);
  }
  // Süresi dolmuş veya geçersiz token: girişe dön.
  if (res.status === 401 && session.token) logout();
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new ApiError(err?.error ?? `Sunucu hatası (${res.status})`, res.status);
  }
  return (res.status === 204 ? undefined : path.endsWith('/receipt') ? res.blob() : res.json()) as T;
}

const g = () => `/groups/${session.groupId}`;

export async function register(email: string, password: string, name: string) {
  setToken(await request<{ token: string; userId: string }>('/auth/register', 'POST', { email, password, name }));
}

export async function login(email: string, password: string) {
  setToken(await request<{ token: string; userId: string }>('/auth/login', 'POST', { email, password }));
}

// Yalnız geliştirmede: sunucu ortak demo hesabının token'ını verir.
export async function demoLogin() {
  setToken(await request<{ token: string; userId: string }>('/auth/demo', 'POST'));
}

export const me = () => request<{ email: string; name: string }>('/me');
export const groups = () => request<GroupInfo[]>('/groups');
export const createGroup = (name: string) => request<GroupInfo>('/groups', 'POST', { name });
export const joinGroup = (code: string) => request<GroupInfo>('/groups/join', 'POST', { code });
export const inviteCode = (renew = false) => request<{ code: string; expiresAt: string }>(`${g()}/invite${renew ? '?renew=true' : ''}`, 'POST');

export type Activity = { id: string; kind: string; at: string; userId: string; actor: string; title: string | null; amountCents: number | null };
export const activity = () => request<Activity[]>(`${g()}/activity`);

type ExpenseDto = Omit<Expense, 'receiptUri'> & { hasReceipt: boolean };

export async function load(groupId: string): Promise<Data> {
  const d = await request<{ name: string; people: Member[]; expenses: ExpenseDto[] }>(`/groups/${groupId}`);
  // receiptUri: fişin API yolu; görüntü receiptDataUrl ile token'lı çekilir.
  const expenses = d.expenses.map(({ hasReceipt, ...e }) => ({ ...e, receiptUri: hasReceipt ? `/groups/${groupId}/expenses/${e.id}/receipt` : null }));
  return { name: d.name, people: d.people, expenses };
}

export const addPerson = (name: string) => request(`${g()}/people`, 'POST', { name: name.trim() });
export const deletePerson = (id: string) => request(`${g()}/people/${id}`, 'DELETE');

export async function addExpense(
  e: { title: string; amountCents: number; payerId: string; participantIds: string[]; kind: Expense['kind']; method: PaymentMethod; category: Category },
  receiptTempUri: string | null,
): Promise<string | null> {
  const { id } = await request<{ id: string }>(`${g()}/expenses`, 'POST', { ...e, title: e.title.trim() });
  if (receiptTempUri) {
    try {
      await request(`${g()}/expenses/${id}/receipt`, 'PUT', await receiptBlob(receiptTempUri));
    } catch (err) {
      // Harcama zaten kaydedildi; hata fırlatılırsa kullanıcı tekrar kaydedip çift kayıt açar.
      return `Harcama kaydedildi ama fiş yüklenemedi: ${(err as Error).message}`;
    }
  }
  return null;
}

export const deleteExpense = (e: Expense) => request(`${g()}/expenses/${e.id}`, 'DELETE');
export const updateExpense = (id: string, e: { title: string; amountCents: number; payerId: string; participantIds: string[]; kind: Expense['kind']; method: PaymentMethod; category: Category }) =>
  request(`${g()}/expenses/${id}`, 'PUT', { ...e, title: e.title.trim() });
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
