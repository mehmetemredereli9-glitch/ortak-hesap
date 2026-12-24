// Sunucu uçları. Ekranlar oturumu ve internetsiz işleri de buradan alır.
import { Share } from 'react-native';
import { randomUUID } from 'expo-crypto';
import type { Slot } from './domain/health';
import type { Expense, Person } from './domain/settle';
import { cacheKey, discardMine, keep } from './offline';
import { BASE, GROUPS, WEB, g, logout, request, session, setGroup, setToken, swapSession, type ApiError, type Auth } from './session';
import { disk, isShared, read, write } from './storage';
import { receiptBlob } from './receipt';

export { BASE, ApiError, demoLogin, isDemo, login, loginHint, logout, myUserId, onSessionChange, register, renewSession, session, setGroup, useGroupId, useSignedIn } from './session';
export {
  addExpense, deleteExpense, discardPending, discardRejected, discardWaiting, flushQueue, hasLeft, lastSync, load, overwriteWithMine, pendingCount, pendingItems,
  rejected, resendPayment, retryRejected, sendNow, updateExpense, waitingOnDevice, type Data, type Member,
} from './offline';

const INVITE = 'ortakhesap.invite';
// Şifre sıfırlama: e-postaya bağlantı gider; bağlantıdaki token ile yeni şifre konur.
export const forgotPassword = (email: string) => request<void>('/auth/forgot', 'POST', { email });
export const verifyEmail = (token: string) => request<void>('/auth/verify', 'POST', { token });
export const resendVerification = () => request<void>('/me/verify', 'POST');
export const resetPassword = (token: string, password: string) => request<void>('/auth/reset', 'POST', { token, password });

export const me = () => request<{ email: string; name: string; verifyEmail?: boolean }>('/me');
export type GroupInfo = { id: string; name: string };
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
// Cevabı kaybolan istek aynı kimlikle yinelenir: ikinci grup açılmaz.
let newGroup: { id: string; name: string } | null = null;
export async function createGroup(name: string) {
  if (newGroup?.name !== name) newGroup = { id: randomUUID(), name };
  const group = await request<GroupInfo>('/groups', 'POST', newGroup);
  newGroup = null;
  return group;
}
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

export const addPerson = (name: string) => request(`${g()}/people`, 'POST', { name: name.trim() });
export const renamePerson = (id: string, name: string) => request(`${g()}/people/${id}`, 'PUT', { name: name.trim() });
export const deletePerson = (id: string) => request(`${g()}/people/${id}`, 'DELETE');
export const removeMember = (id: string) => request(`${g()}/people/${id}/remove`, 'POST');
export const unlinkPerson = (id: string) => request(`${g()}/people/${id}/unlink`, 'POST');
export const setLeft = (id: string, left: boolean) => request(`${g()}/people/${id}/left`, 'POST', { left });
export const claimPerson = (id: string) => request(`${g()}/people/${id}/claim`, 'POST');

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
export const changePassword = (current: string, next: string) =>
  swapSession(request<Auth>('/me/password', 'POST', { current, new: next }).then((auth) => setToken(auth, isShared())));

export const changeEmail = (email: string, password: string) => request<void>('/me/email', 'POST', { email, password });

// Açık oturumlar: istenen cihaz uzaktan kapatılır. id verilmezse bu cihaz dışındakilerin hepsi.
export type DeviceSession = { id: string; device: string; shared: boolean; current: boolean; lastSeenAt: string; createdAt: string };
export const sessions = () => request<DeviceSession[]>('/me/sessions');
export const endSession = (id?: string) => request<void>(`/me/sessions${id ? `/${id}` : ''}`, 'DELETE');

// Hesap kalıcı olarak silinir; bu kullanıcının gönderilmemiş kayıtları da cihazdan atılır. removeName: gruplardaki adı da gider.
export async function deleteAccount(password: string, removeName: boolean) {
  await request('/me/delete', 'POST', { password, removeName });
  discardMine();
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
