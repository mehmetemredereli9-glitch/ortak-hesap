import { useId, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { niceTicks } from './domain/stats';
import { formatCents } from './domain/settle';
import { colors, s } from './ui';

const cover = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;
const whole = (cents: number) => formatCents(cents).replace(/,\d+/, '');

// Üst kartın zemini: koyudan canlıya yeşil ve iki yumuşak daire. Düz renk (s.hero) altta kalır, yazı her durumda okunur.
export function HeroBackground() {
  const id = useId();
  return (
    <View pointerEvents="none" aria-hidden style={cover}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={colors.hero1} />
            <Stop offset="1" stopColor={colors.hero2} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
        <Circle cx="96%" cy="4%" r="90" fill="#fff" fillOpacity={0.05} />
        <Circle cx="82%" cy="0%" r="46" fill="#fff" fillOpacity={0.05} />
      </Svg>
    </View>
  );
}

const SIZE = 196;
const STROKE = 24;

// Halka grafik: pay dağılımı. Dilim adları ve tutarları hemen altındaki listede; renk tek başına anlam taşımaz.
// picked: listeden seçilen dilim öne çıkar, ortada onun tutarı yazar.
export function Donut({ slices, label, value, picked }: { slices: { key: string; value: number; color: string }[]; label: string; value: string; picked?: string }) {
  const r = (SIZE - STROKE) / 2;
  const around = 2 * Math.PI * r;
  const total = slices.reduce((sum, x) => sum + x.value, 0);
  const gap = slices.length > 1 ? 3 : 0;
  const starts = slices.map((_, i) => slices.slice(0, i).reduce((sum, x) => sum + x.value, 0) / total);
  return (
    <View aria-hidden style={{ width: SIZE, height: SIZE, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', marginVertical: 18 }}>
      <View style={cover}>
        <Svg width={SIZE} height={SIZE}>
          {slices.map((x, i) => {
            const length = Math.max((x.value / total) * around - gap, 1);
            return <Circle key={x.key} cx={SIZE / 2} cy={SIZE / 2} r={r} fill="none" stroke={x.color} strokeWidth={picked === x.key ? STROKE + 6 : STROKE} opacity={picked && picked !== x.key ? 0.3 : 1}
              strokeDasharray={`${length} ${around - length}`} transform={`rotate(${starts[i] * 360 - 90} ${SIZE / 2} ${SIZE / 2})`} />;
          })}
        </Svg>
      </View>
      <Text style={s.trSub}>{label}</Text>
      <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text, maxWidth: SIZE - 2 * STROKE - 16 }} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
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
            <View style={{ flex: 1, height: 1, backgroundColor: x === 0 ? colors.border : colors.grid }} />
          </View>
        ))}
        <View style={d.columns}>
          {bars.map((b, i) => {
            const on = i === selected;
            return (
              <Pressable key={b.key} style={d.column} onPress={() => onSelect(i)} onHoverIn={() => setHover(i)} onHoverOut={() => setHover(-1)}
                accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${whole(b.value)} ${b.short}, ${b.long}`}>
                <Text style={[d.value, !(on || hover === i) && { opacity: 0 }]} numberOfLines={1}>{whole(b.value)}</Text>
                <View style={[d.bar, { height: Math.max(y(b.value), 3), backgroundColor: on ? colors.accent : hover === i ? colors.barHover : colors.bar }]} />
                <Text style={[d.label, on && { color: colors.accent, fontWeight: '700' }]} numberOfLines={1}>{b.short}</Text>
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

type Point = { label: string; value: number };

// Dönem içinde biriken harcama: koyu çizgi seçili dönem, kesikli çizgi bir önceki. Parmak ya da fare gezince o günün tutarları üstte yazar.
export function RunningLine({ now, before, steps, nowLabel, beforeLabel }: { now: Point[]; before: Point[]; steps: number; nowLabel: string; beforeLabel: string }) {
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const ticks = niceTicks(Math.max(now.at(-1)?.value ?? 0, before.at(-1)?.value ?? 0));
  const top = ticks[ticks.length - 1];
  const plot = Math.max(width - AXIS - 8, 0);
  const x = (i: number) => AXIS + (steps > 1 ? (i / (steps - 1)) * plot : 0);
  const y = (cents: number) => 8 + PLOT - (cents / top) * PLOT;
  const line = (list: Point[]) => list.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join('');
  const i = Math.min(at ?? now.length - 1, Math.max(now.length, before.length) - 1);
  const move = (px: number) => plot > 0 && setAt(Math.max(0, Math.min(steps - 1, Math.round(((px - AXIS) / plot) * (steps - 1)))));
  const read = (list: Point[]) => (list[i] ? whole(list[i].value) : '–');
  return (
    <View style={{ gap: 8 }} accessible accessibilityRole="image" accessibilityLabel={`${nowLabel}: ${whole(now.at(-1)?.value ?? 0)}. ${beforeLabel}: ${whole(before.at(-1)?.value ?? 0)}.`}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
        <Text style={d.label2}>{(now[i] ?? before[i])?.label ?? ''}</Text>
        <View style={d.legend}><View style={{ width: 18, height: 3, borderRadius: 2, backgroundColor: colors.accent }} /><Text style={d.legendText}>{`${nowLabel} ${read(now)}`}</Text></View>
        {before.length > 0 && <View style={d.legend}><View style={{ width: 18, borderTopWidth: 2, borderStyle: 'dashed', borderColor: colors.muted }} /><Text style={d.legendText}>{`${beforeLabel} ${read(before)}`}</Text></View>}
      </View>
      <View style={{ height: PLOT + 16 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true} onResponderGrant={(e) => move(e.nativeEvent.locationX)} onResponderMove={(e) => move(e.nativeEvent.locationX)}
        onPointerMove={(e) => move(e.nativeEvent.offsetX)} onPointerLeave={() => setAt(null)}>
        <View pointerEvents="none" style={cover}>
          {width > 0 && (
            <Svg width={width} height={PLOT + 16}>
              {ticks.map((c) => <Line key={c} x1={AXIS} x2={width} y1={y(c)} y2={y(c)} stroke={c === 0 ? colors.border : colors.grid} strokeWidth={1} />)}
              {before.length > 1 && <Path d={line(before)} fill="none" stroke={colors.muted} strokeWidth={2} strokeDasharray="5 5" strokeLinejoin="round" />}
              {now.length > 1 && <Path d={`${line(now)}L${x(now.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} fill={colors.accent} fillOpacity={0.1} />}
              {now.length > 1 && <Path d={line(now)} fill="none" stroke={colors.accent} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />}
              {at !== null && <Line x1={x(i)} x2={x(i)} y1={8} y2={y(0)} stroke={colors.muted} strokeWidth={1} />}
              {now[i] && <Circle cx={x(i)} cy={y(now[i].value)} r={5} fill={colors.accent} stroke={colors.card} strokeWidth={2} />}
            </Svg>
          )}
          {ticks.map((c) => <Text key={c} style={[d.tick, { position: 'absolute', left: 0, top: y(c) - 7 }]} numberOfLines={1}>{whole(c)}</Text>)}
        </View>
      </View>
    </View>
  );
}

const d = StyleSheet.create({
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendText: { fontSize: 12.5, color: colors.text2 },
  label2: { fontSize: 12.5, fontWeight: '700', color: colors.text },
  line: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', height: 14, marginBottom: -7 },
  tick: { width: AXIS, paddingRight: 8, textAlign: 'right', fontSize: 10.5, color: colors.muted },
  columns: { position: 'absolute', left: AXIS, right: 0, top: 0, bottom: 0, flexDirection: 'row' },
  column: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' },
  bar: { width: '56%', maxWidth: 34, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  value: { width: 72, textAlign: 'center', fontSize: 11, fontWeight: '700', color: colors.text, marginBottom: 4 },
  label: { fontSize: 11, lineHeight: 16, height: 24, paddingTop: 8, color: colors.muted },
  average: { position: 'absolute', left: AXIS, right: 0, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: colors.warn },
});
