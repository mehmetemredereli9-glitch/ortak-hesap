// Web'de burada yalnız giriş işareti, kullanıcı kimliği ve seçili grup durur; token httpOnly çerezde (api.ts).
// "Ortak cihaz" seçildiyse her şey sessionStorage'a yazılır: sekme kapanınca tarayıcı siler, diske grup verisi kalmaz.
const SHARED = 'ortakhesap.shared';
const inBrowser = typeof window !== 'undefined'; // statik dışa aktarma sayfayı Node'da çizer
export const isShared = () => inBrowser && sessionStorage.getItem(SHARED) !== null;
export function setShared(on: boolean) {
  if (on) sessionStorage.setItem(SHARED, '1');
  else Object.keys(sessionStorage).filter((k) => k.startsWith('ortakhesap.')).forEach((k) => sessionStorage.removeItem(k)); // çıkışta iz kalmasın
}
export const disk = (): Storage => (isShared() ? sessionStorage : localStorage);

export const read = (key: string) => disk().getItem(key);
export const write = (key: string, value: string | null) => {
  if (value === null) disk().removeItem(key);
  else disk().setItem(key, value);
};
