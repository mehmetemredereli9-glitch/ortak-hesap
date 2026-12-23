import { pushKey, savePush, savedPush } from './api';
import type { PushState } from './push';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null;

export async function pushState(): Promise<PushState> {
  if (!supported() || !(await navigator.serviceWorker.getRegistration())) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const sub = await current();
  return sub && (await savedPush()).endpoint === sub.endpoint ? 'on' : 'off'; // çıkıştan ya da hesap değişiminden sonra sunucu tanımaz
}

export async function enablePush(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return pushState();
  const reg = (await navigator.serviceWorker.getRegistration())!;
  await (await current())?.unsubscribe(); // sunucunun anahtarı değişmiş olabilir
  const { key } = await pushKey();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  try {
    await savePush(sub.endpoint);
  } catch (e) {
    await sub.unsubscribe(); // sunucu bilmiyorsa "açık" görünmesin
    throw e;
  }
  return 'on';
}

export async function disablePush() {
  await (await current())?.unsubscribe();
  await savePush(null);
}
