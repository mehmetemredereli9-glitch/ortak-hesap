import { Alert, Platform } from 'react-native';
import { t } from './i18n';

// Uygulamanın kendi bildirim ve onay pencereleri; ekrana Dialogs.tsx çizer. iPhone'da sistem penceresi kalır:
// açık bir sayfanın (modal) üstüne ikinci pencereyi güvenle yalnız o açar.
export type Dialog = { id: number; title: string; message?: string; ok: string; danger?: boolean; onOk?: () => void };
export type Toast = { id: number; text: string };
type State = { dialogs: Dialog[]; toast: Toast | null };

let state: State = { dialogs: [], toast: null };
let next = 1;
const watchers = new Set<() => void>();
const set = (change: Partial<State>) => {
  state = { ...state, ...change };
  watchers.forEach((f) => f());
};
export const dialogState = () => state;
export const watchDialogs = (f: () => void) => {
  watchers.add(f);
  return () => { watchers.delete(f); };
};

export function notify(title: string, message?: string) {
  if (Platform.OS === 'ios') return Alert.alert(title, message);
  // Aynı uyarı üst üste yığılmasın (ör. iki ekran aynı anda bağlantı hatası alırsa).
  if (state.dialogs.some((d) => !d.onOk && d.title === title && d.message === message)) return;
  set({ dialogs: [...state.dialogs, { id: next++, title, message, ok: t('Tamam') }] });
}

export function confirm(title: string, message: string, okText: string, onOk: () => void, destructive = false) {
  if (Platform.OS === 'ios')
    return Alert.alert(title, message, [
      { text: t('Vazgeç'), style: 'cancel' },
      { text: okText, style: destructive ? 'destructive' : 'default', onPress: onOk },
    ]);
  set({ dialogs: [...state.dialogs, { id: next++, title, message, ok: okText, danger: destructive, onOk }] });
}

// accepted: önce pencere kapanır, sonra iş yapılır; iş yeni pencere açabilir.
export function closeDialog(id: number, accepted: boolean) {
  const d = state.dialogs.find((x) => x.id === id);
  if (!d) return; // çift dokunuş
  set({ dialogs: state.dialogs.filter((x) => x.id !== id) });
  if (accepted) d.onOk?.();
}

// Başarılı işlemden sonra kısa süre görünür; önemli bilgi taşımaz, kaçıran bir şey kaybetmez.
export function toast(text: string) {
  const id = next++;
  set({ toast: { id, text } });
  setTimeout(() => { if (state.toast?.id === id) set({ toast: null }); }, 2600);
}
