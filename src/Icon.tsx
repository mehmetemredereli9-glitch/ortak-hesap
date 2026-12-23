import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from './theme';

// Tek çizgi kalınlığında, 24×24 simgeler. Süs sayılır: anlamı hep yanındaki yazı ya da düğmenin adı taşır.
const PATHS = {
  home: 'M3 11.5 12 4l9 7.5M5.5 9.8V20h13V9.8M10 20v-5.5h4V20',
  receipt: 'M5 3v18l2.3-1.6L9.7 21l2.3-1.600L14.3 21l2.4-1.600L19 21V3zM8.5 8h7M8.5 12h7M8.5 15.500h4',
  chart: 'M4 4v16h16M8.5 16v-4M12.5 16V8M16.5 16v-6',
  users: 'M9 11.500a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 20c0-3.6 2.9-5.5 6.5-5.500s6.5 1.9 6.5 5.500M16 4.800a3.5 3.5 0 0 1 0 6.400M18 14.900c2.2.8 3.5 2.5 3.5 5.1',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20.500c0-4 3.4-6 7.5-6s7.5 2 7.5 6',
  userPlus: 'M10 11.500a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M3.5 20c0-3.6 2.9-5.5 6.5-5.500s6.5 1.9 6.5 5.500M19 7v6M16 10h6',
  plus: 'M12 5v14M5 12h14',
  check: 'm5 12.5 4.5 4.500L19 7.5',
  close: 'm6 6 12 12M18 6 6 18',
  scales: 'M12 4v16M8 20h8M5 7h14M5 7l-3 7c.6 1.3 1.7 2 3 2s2.4-.7 3-2zM19 7l-3 7c.6 1.3 1.7 2 3 2s2.4-.7 3-2z',
  swap: 'M4 8.500h15M15.5 5 19 8.5 15.5 12M20 15.500H5M8.5 12 5 15.5 8.5 19',
  share: 'M12 15V4M8 7.5 12 3.500l4 4M5 12v8h14v-8',
  bell: 'M6 16.500V11a6 6 0 0 1 12 0v5.500l1.5 1.500h-15zM10 20.500h4',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3.5 2',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M16 16l4.5 4.5',
  download: 'M12 4v11M8 11.500l4 4 4-4M5 20h14',
  camera: 'M4 8h3.500L9 5.500h6L16.5 8H20v11H4zM12 16.500a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4',
  image: 'M4 5h16v14H4zM4 16l4.5-4.5 4 4L15 13l5 4.500M15.5 9.500h.01',
  trash: 'M4.5 7h15M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5.500M14 11v5.5',
  pencil: 'M4 20l1-4.500L16 4.500l3.5 3.5-11 11zM13.5 7l3.5 3.5',
  tag: 'M4 4h8l8.5 8.5-8 8L4 12zM8 8h.01',
  calendar: 'M4 6h16v14H4zM4 10.500h16M8 3.500V8M16 3.500V8',
  card: 'M3 6h18v12H3zM3 10h18M6.5 14.500H10',
  cash: 'M3 7h18v10H3zM12 14.500a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M6 12h.01M18 12h.01',
  bank: 'M3.5 9.5 12 4l8.5 5.500zM5 20h14M6.5 10v7M10.2 10v7M13.8 10v7M17.5 10v7',
  right: 'm9.5 5.5 6.5 6.5-6.5 6.5',
  left: 'M14.5 5.5 8 12l6.5 6.5',
  down: 'm5.5 9.5 6.5 6.5 6.5-6.5',
  up: 'm5.5 14.5 6.5-6.5 6.5 6.5',
  trendUp: 'M12 19V5M6 11l6-6 6 6',
  trendDown: 'M12 5v14M6 13l6 6 6-6',
  cart: 'M3 4.500h2.500L8 15h9.500L20 8H6.300M9.5 19.500h.01M16.5 19.500h.01',
  fork: 'M7 3.500V9a2 2 0 0 0 4 0V3.500M9 3.500V20.500M16.5 20.500v-7H14V8c0-2.5 1-4 2.5-4.500z',
  bulb: 'M9 17c0-2-3-3.5-3-7a6 6 0 0 1 12 0c0 3.5-3 5-3 7zM9.5 20.500h5',
  car: 'M3 16.5v-4l3-1.5 2.5-4.5h7l3 4.5 2.5 1v4.5h-2M9.2 16.5h5.6M3 16.5h2M6 11h12M7.1 18.6a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2M16.9 18.6a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2',
  ticket: 'M3.5 7h17v3.500a1.8 1.8 0 0 0 0 3.500v3h-17v-3a1.8 1.8 0 0 0 0-3.500zM14 7v2M14 11.500v1.500M14 15.500V17',
  box: 'M4 8l8-4 8 4v8.500l-8 4-8-4zM4 8l8 4 8-4M12 12v8.5',
  lock: 'M5.5 11h13v9h-13zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 14.500v2',
  mail: 'M3.5 6h17v12.500h-17zM3.5 7l8.5 6.500L20.5 7',
  phone: 'M7 3h10v18H7zM11 18h2',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M9 19.500a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5',
  logout: 'M10 4H5v16h5M14.5 8l4 4-4 4M18 12H9.5',
  key: 'M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8M11 12.2 19 4.500M15.5 8l2.8 2.8',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.700l1-1',
  alert: 'M12 4 2.5 20h19zM12 10v4.500M12 17.200h.01',
  offline: 'M3 9.500a14 14 0 0 1 4-2.600M11 5.600a14 14 0 0 1 10 3.900M6.5 13a9 9 0 0 1 3-1.900M14.5 11.200a9 9 0 0 1 3 1.800M9.8 16.500a4 4 0 0 1 4.4 0M12 19.500h.01M4 3.500l16 17',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8M12 12h.01',
  file: 'M6 3h8l4.5 4.500V21H6zM14 3v4.500h4.500M9 12.500h6M9 16.500h6',
  undo: 'M8.5 5 4 9.5 8.5 14M4 9.500h10a5 5 0 0 1 0 10H9',
  play: 'M7.5 5v14l11-7z',
  pulse: 'M3 12h4.500l2.5-7 4 14 2.5-7H21',
  minus: 'M5 12h14',
  shield: 'M12 3.5 5 6v6c0 4.5 3 7.3 7 8.5 4-1.2 7-4 7-8.500V6zM9 12l2.2 2.200L15 10',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, color = colors.text2 }: { name: IconName; size?: number; color?: ColorValue }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no">
      <Path d={PATHS[name]} stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
