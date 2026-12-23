import { Appearance, Platform } from 'react-native';

// Açık ve karanlık tema sistemden gelir. Anahtar iki listede de olmalı; yazı renkleri zeminlerine göre WCAG AA'yı geçer.
const light = {
  bg: '#f3f7f6', card: '#ffffff', field: '#ffffff', text: '#111827', text2: '#374151', muted: '#566170',
  border: '#d5e0dd', line: '#edf2f1', pressed: '#eef5f4', track: '#e6eeec', grid: '#e3eae8',
  primary: '#0f766e', accent: '#0f766e', soft: '#ddf1ee', bar: '#a3d5cd', barHover: '#5fb3a9',
  header: '#0b4f4a', hero1: '#0b4f4a', hero2: '#0f8379',
  plus: '#15803d', minus: '#b91c1c', danger: '#b91c1c', warn: '#b45309',
  warnBg: '#fffbeb', warnBorder: '#fcd34d', warnText: '#92400e', goodBg: '#dcfce7', badBg: '#fee2e2',
  market: '#0d9f80', food: '#e8622c', bills: '#3a8fe8', transport: '#e09f00', rent: '#5b3fd0', fun: '#e0559a', other: '#6b7280',
};
const dark: typeof light = {
  bg: '#0b1418', card: '#13232b', field: '#0f1c23', text: '#eef5f4', text2: '#c9d6d8', muted: '#9fb0b5',
  border: '#36505a', line: '#1f333c', pressed: '#1a2e37', track: '#243841', grid: '#223740',
  primary: '#0f766e', accent: '#2dd4bf', soft: '#12393a', bar: '#25605d', barHover: '#2f8a83',
  header: '#0a2a2b', hero1: '#0b3f3d', hero2: '#0c6a62',
  plus: '#4ade80', minus: '#fca5a5', danger: '#b91c1c', warn: '#fbbf24',
  warnBg: '#2b2411', warnBorder: '#7c5a12', warnText: '#fcd34d', goodBg: '#123524', badBg: '#43201f',
  market: '#19a585', food: '#e0692c', bills: '#4a9bee', transport: '#bd8712', rent: '#7c5ce0', fun: '#d9558f', other: '#8a97a3',
};
type Colors = typeof light;

const css = (c: Colors) => Object.entries(c).map(([k, v]) => `--${k}:${v}`).join(';');

// Web'de renk CSS değişkenidir: sistem teması değişince açık sayfa da yenilenmeden değişir. Telefonda açılışta seçilir.
// shortcut: telefonda tema açıkken değişirse uygulama yeniden açılınca görünür; anında gerekirse stiller bileşen içinde kurulmalı.
if (Platform.OS === 'web')
  document.head.appendChild(document.createElement('style')).textContent =
    `:root{color-scheme:light dark;${css(light)}}@media (prefers-color-scheme:dark){:root{${css(dark)}}}` +
    'body{background:var(--header)}::placeholder{color:var(--muted)!important;opacity:1}';

export const colors: Colors = Platform.OS === 'web'
  ? (Object.fromEntries(Object.keys(light).map((k) => [k, `var(--${k})`])) as Colors)
  : Appearance.getColorScheme() === 'dark' ? dark : light;
