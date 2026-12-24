import { AppState, Platform } from 'react-native';
import type { HubConnection } from '@microsoft/signalr';
import { BASE, onSessionChange, session } from './api';

// Anlık haber: başka biri grubu değiştirince sunucu grubun kimliğini yollar, ekran değişen ayları ister (useData).
// Bağlantı kurulamazsa hiçbir şey bozulmaz: 15 saniyelik yoklama sürer, bağlantı her yoklamada yeniden denenir.
const watchers = new Set<(groupId: string | null) => void>();
const tell = (groupId: string | null) => watchers.forEach((f) => f(groupId));
let hub: HubConnection | null = null;
let live = false;
export const isLive = () => live;

// Telefonda oturum anahtarı adrese yazılmaz (sunucu günlüklerine düşerdi), başlıkla gider. Web'de çerez kendiliğinden gider.
function NativeSocket(url: string) {
  return new (WebSocket as unknown as new (url: string, protocols: undefined, options: object) => WebSocket)(url, undefined, { headers: { Authorization: `Bearer ${session.token}` } });
}

async function connect() {
  if (hub || !session.token || AppState.currentState !== 'active') return;
  // Sonradan yüklenir, açılışı yavaşlatmasın. Yeni yayından sonra eski parça sunucuda olmayabilir: yoklama sürer.
  const signalr = await import('@microsoft/signalr').catch(() => null);
  if (!signalr) return;
  const { HubConnectionBuilder, HttpTransportType, LogLevel } = signalr;
  if (hub || !session.token) return;
  const mine = new HubConnectionBuilder()
    .withUrl(`${BASE}/live`, { skipNegotiation: true, transport: HttpTransportType.WebSockets, ...(Platform.OS !== 'web' && { WebSocket: NativeSocket as unknown as typeof WebSocket }) })
    .configureLogging(LogLevel.None)
    .build();
  hub = mine;
  mine.on('changed', tell);
  mine.onclose(() => {
    if (hub !== mine) return;
    hub = null;
    live = false;
  });
  try {
    await mine.start();
    if (hub !== mine) return void mine.stop(); // beklerken çıkış yapıldı
    live = true;
    tell(null); // bağlantı yokken kaçan değişiklik alınsın
  } catch {
    if (hub === mine) hub = null;
  }
}

function disconnect() {
  const old = hub;
  hub = null;
  live = false;
  void old?.stop();
}
// Arka plandaki uygulama bağlı kalmaz; öne gelince yoklama yeniden bağlar. Oturum değişince eski kimlikle açılan bağlantı kapanır.
AppState.addEventListener('change', (state) => state !== 'active' && disconnect());
let token = session.token;
onSessionChange(() => {
  if (session.token !== token) disconnect();
  token = session.token;
});

export const keepLive = () => void connect();
export function watchLive(f: (groupId: string | null) => void) {
  watchers.add(f);
  return () => { watchers.delete(f); };
}
