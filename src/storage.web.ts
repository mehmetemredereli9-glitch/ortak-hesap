// Web'de burada yalnız giriş işareti, kullanıcı kimliği ve seçili grup durur; token httpOnly çerezde (api.ts).
export const read = (key: string) => localStorage.getItem(key);
export const write = (key: string, value: string | null) => {
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
};
