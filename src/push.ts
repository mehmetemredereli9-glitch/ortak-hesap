// Bildirim şimdilik yalnız tarayıcıda (push.web.ts). shortcut: telefon uygulaması Firebase hesabı ister; açılınca expo-notifications eklenir.
export type PushState = 'unsupported' | 'off' | 'on' | 'blocked';
export const pushState = (): Promise<PushState> => Promise.resolve('unsupported');
export const enablePush = (): Promise<PushState> => pushState();
export const disablePush = (): Promise<void> => Promise.resolve();
