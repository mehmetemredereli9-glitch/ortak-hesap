import './storage'; // telefonda localStorage'ı kurar
import { englishMonths } from './domain/stats';
import { en } from './en';

// Seçilen dil bu cihazda saklanır; seçilmediyse cihazın dili Türkçeyse Türkçe, değilse İngilizce. Değişince sayfa yeniden yüklenir.
const KEY = 'ortakhesap.lang';
const device = globalThis.navigator?.language ?? Intl.DateTimeFormat().resolvedOptions().locale;
export const lang: 'tr' | 'en' = (localStorage.getItem(KEY) ?? device).startsWith('tr') ? 'tr' : 'en';
export const locale = lang === 'en' ? 'en-GB' : 'tr-TR';
if (lang === 'en') englishMonths();

export const saveOtherLang = () => localStorage.setItem(KEY, lang === 'en' ? 'tr' : 'en');

// Anahtar Türkçe metnin kendisi: çevirisi unutulan metin boş değil Türkçe görünür. {0}, {1}… sırayla doldurulur.
export const t = (text: string, ...values: unknown[]): string =>
  ((lang === 'en' && en[text]) || text).replace(/\{(\d)\}/g, (m, i) => (Number(i) in values ? String(values[Number(i)]) : m));
