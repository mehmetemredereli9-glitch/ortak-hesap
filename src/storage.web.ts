// shortcut: web'de token localStorage'da; sayfada XSS olursa okunabilir. Web kalıcı yayına çıkarsa httpOnly çereze geçilecek.
export const read = (key: string) => localStorage.getItem(key);
export const write = (key: string, value: string | null) => {
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
};
