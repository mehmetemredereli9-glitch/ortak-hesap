import { useId, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { niceTicks } from './domain/stats';
import { formatCents } from './domain/settle';
import { colors, s } from './ui';

const cover = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;
const whole = (cents: number) => formatCents(cents).replace(/,\d+/, '');

// Sayfanın üstünde başlıktan aşağı solan renk. Yanlara taşar: geniş ekranda içerik dar, renk tam boydur.
export function Backdrop() {
  const id = useId();
  return (
    <View pointerEvents="none" aria-hidden style={{ position: 'absolute', top: 0, left: '-150%', right: '-150%', height: 420 }}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.tint} />
            <Stop offset="1" stopColor={colors.bg} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

// Üst kartın zemini: koyudan canlıya yeşil ve iki yumuşak daire. Düz renk (s.hero) altta kalır, yazı her durumda okunur.
export function HeroBackground() {
  const id = useId();
  return (
    <View pointerEvents="none" aria-hidden style={cover}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#0b4f4a" />
            <Stop offset="1" stopColor="#0f8379" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
        <Circle cx="96%" cy="4%" r="90" fill="#fff" fillOpacity={0.05} />
        <Circle cx="82%" cy="0%" r="46" fill="#fff" fillOpacity={0.05} />
      </Svg>
    </View>
  );
}

const SIZE = 184;
const STROKE = 24;

// Halka grafik: pay dağılımı. Dilim adları ve tutarları hemen altındaki listede; renk tek başına anlam taşımaz.
export function Donut({ slices, label, value }: { slices: { key: string; value: number; color: string }[]; label: string; value: string }) {
  const r = (SIZE - STROKE) / 2;
  const around = 2 * Math.PI * r;
  const total = slices.reduce((sum, x) => sum + x.value, 0);
  const gap = slices.length > 1 ? 3 : 0;
  const starts = slices.map((_, i) => slices.slice(0, i).reduce((sum, x) => sum + x.value, 0) / total);
  return (
    <View aria-hidden style={{ width: SIZE, height: SIZE, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', marginVertical: 20 }}>
      <View style={cover}>
        <Svg width={SIZE} height={SIZE}>
          {slices.map((x, i) => {
            const length = Math.max((x.value / total) * around - gap, 1);
            return <Circle key={x.key} cx={SIZE / 2} cy={SIZE / 2} r={r} fill="none" stroke={x.color} strokeWidth={STROKE}
              strokeDasharray={`${length} ${around - length}`} transform={`rotate(${starts[i] * 360 - 90} ${SIZE / 2} ${SIZE / 2})`} />;
          })}
        </Svg>
      </View>
      <Text style={s.trSub}>{label}</Text>
      <Text style={{ fontSize: 20, fontWeight: '800', color: '#111827', maxWidth: SIZE - 2 * STROKE - 12 }} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

const PLOT = 150;
const AXIS = 52;

// Dönem çubukları: seçili dönem koyu. Kesikli çizgi harcama olan dönemlerin ortalaması. Üstüne gelince ya da dokununca tutar görünür.
export function PeriodBars({ bars, selected, onSelect, average, averageLabel }:
  { bars: { key: number; value: number; short: string; long: string }[]; selected: number; onSelect: (i: number) => void; average: number; averageLabel: string }) {
  const [hover, setHover] = useState(-1);
  const ticks = niceTicks(Math.max(...bars.map((b) => b.value)));
  const y = (cents: number) => (cents / ticks[ticks.length - 1]) * PLOT;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ height: PLOT + 46, marginTop: 4 }}>
        {ticks.map((x) => (
          <View key={x} aria-hidden style={[d.line, { bottom: 24 + y(x) }]}>
            <Text style={d.tick} numberOfLines={1}>{whole(x)}</Text>
            <View style={{ flex: 1, height: 1, backgroundColor: x === 0 ? '#cbd5d3' : '#e8eeed' }} />
          </View>
        ))}
        <View style={d.columns}>
          {bars.map((b, i) => {
            const on = i === selected;
            return (
              <Pressable key={b.key} style={d.column} onPress={() => onSelect(i)} onHoverIn={() => setHover(i)} onHoverOut={() => setHover(-1)}
                accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${whole(b.value)} ${b.short}, ${b.long}`}>
                <Text style={[d.value, !(on || hover === i) && { opacity: 0 }]} numberOfLines={1}>{whole(b.value)}</Text>
                <View style={[d.bar, { height: Math.max(y(b.value), 3), backgroundColor: on ? colors.primary : hover === i ? '#5fb3a9' : '#a9d8d1' }]} />
                <Text style={[d.label, on && { color: colors.primary, fontWeight: '700' }]} numberOfLines={1}>{b.short}</Text>
              </Pressable>
            );
          })}
        </View>
        {average > 0 && <View pointerEvents="none" aria-hidden style={[d.average, { bottom: 24 + y(average) }]} />}
      </View>
      {average > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View aria-hidden style={{ width: 20, borderTopWidth: 2, borderStyle: 'dashed', borderColor: colors.warn }} />
          <Text style={[s.trSub, { marginTop: 0 }]}>{averageLabel}</Text>
        </View>
      )}
    </View>
  );
}

const d = StyleSheet.create({
  line: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', height: 14, marginBottom: -7 },
  tick: { width: AXIS, paddingRight: 8, textAlign: 'right', fontSize: 10.5, color: colors.muted },
  columns: { position: 'absolute', left: AXIS, right: 0, top: 0, bottom: 0, flexDirection: 'row' },
  column: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' },
  bar: { width: '56%', maxWidth: 34, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  value: { fontSize: 11, fontWeight: '700', color: '#111827', marginBottom: 4 },
  label: { fontSize: 11, lineHeight: 16, height: 24, paddingTop: 8, color: colors.muted },
  average: { position: 'absolute', left: AXIS, right: 0, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: colors.warn },
});
