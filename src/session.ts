// Oturum, saklanan token ve sunucuya istek. Uygulamanın geri kalanı bunları src/api.ts üzerinden alır.
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import { enErrors } from './enErrors';
import { disk, isShared, read, setShared, write } from './storage';
import { lang, t } from './i18n';

// Web: API sayfanın kendi adresinde /api altında (geliştirmede metro.config.js aktarır).
// Telefon uygulaması: localhost telefonun kendisidir; .env.local içinde EXPO_PUBLIC_API_URL=http://<bilgisayar IP>:5200 verin.
export const BASE = process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === 'web' ? '/api' : 'http://localhost:5200');
const TOKEN = 'ortakhesap.token';
const GROUP = 'ortakhesap.group';
const USER = 'ortakhesap.user';
const DEMO = 'ortakhesap.demo';
const RENEWED = 'ortakhesap.renewed';
export const GROUPS = 'ortakhesap.groups'; // grup listesinin son hâli: internet yokken de grup değiştirilebilsin
export const SEEN = 'ortakhesap.seen'; // sunucudan son veri alınan an
const LEAVING = 'ortakhesap.leaving'; // çıkış yapıldı ama sunucuya söylenemedi (internet yoktu)
const IDLE_MS = 7 * 86_400_000; // oturumun ömrü kadar: oturum ölünce cihazdaki grup verisi de kalmasın
// Web'de token JavaScript'e hiç verilmez: sunucu httpOnly çerez koyar, tarayıcı her API isteğinde kendisi gönderir.
// session.token orada yalnız "giriş yapıldı" işaretidir. Telefonda gerçek token şifreli depoda durur.
export const WEB = Platform.OS === 'web';
const COOKIE = 'cookie';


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

export type Auth = { token: string; userId: string };

// Şifre değişince sunucu eski oturumu hemen kapatır: o sırada yolda olan istek 401 alır ama kullanıcı çıkmış değildir.
let opened = 0; // kaçıncı oturum
let swapping: Promise<unknown> | null = null;
export function swapSession(work: Promise<void>): Promise<void> {
  swapping = work.catch(() => {}).finally(() => { swapping = null; });
  return work;
}

export function setToken(auth: Auth | null, shared = false) {
  setShared(shared);
  opened++;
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
export const idle = () => Date.now() - Number(disk().getItem(SEEN) ?? Date.now()) > IDLE_MS;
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
export async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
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

// Sunucunun hatası: İngilizcede hata koduna göre çevrilir, kodu bilinmiyorsa sunucunun metni gösterilir.
const errorText = (e: { error: string; code?: string | null; args?: unknown[] }) =>
  lang === 'en' && e.code && enErrors[e.code] ? t(enErrors[e.code], ...(e.args ?? [])) : e.error;

async function send<T>(path: string, method: string, body: unknown, signal: AbortSignal): Promise<T> {
  const headers: Record<string, string> = {};
  if (session.token && !WEB) headers.Authorization = `Bearer ${session.token}`;
  if (body !== undefined && !(body instanceof Blob)) headers['Content-Type'] = 'application/json';
  if (body instanceof Blob) headers['Content-Type'] = 'image/jpeg'; // sunucu gerçek türü içerikten belirler
  const before = { opened, user: myUserId() };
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
    throw typeof own?.error === 'string' ? new ApiError(errorText(own), res.status) : new ApiError(t('Sunucuya ulaşılamadı'), 0);
  }
  // Süresi dolmuş veya geçersiz token: girişe dön.
  if (res.status === 401 && path !== '/me/password') await swapping;
  if (res.status === 401 && session.token) {
    if (opened === before.opened) logout({ reason: SIGNED_OUT });
    else if (myUserId() === before.user) return send<T>(path, method, body, signal); // yeni oturumla; reddedilen istek işlenmemişti
  }
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new ApiError(err?.error ? errorText(err) : (res.status === 401 ? SIGNED_OUT : res.status === 403 ? t('Artık bu grubun üyesi değilsin.') : t('Sunucu hatası ({0})', res.status)), res.status);
  }
  return (res.status === 204 ? undefined : path.endsWith('/receipt') ? res.blob() : (res.headers.get('content-type') ?? '').startsWith('text/csv') ? res.text() : res.json()) as T;
}

const SIGNED_OUT = t('Oturumun kapandı. Yeniden giriş yap.');
export const g = () => `/groups/${session.groupId}`;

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

// Sunucu ziyaretçiye özel, 24 saatlik bir demo hesabı açar.
export async function demoLogin() {
  await leaving;
  setToken(await request<Auth>('/auth/demo', 'POST'));
  write(DEMO, '1');
}

