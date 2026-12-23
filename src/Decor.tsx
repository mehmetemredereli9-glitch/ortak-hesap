import { useId, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { niceTicks } from './domain/stats';
import { formatCents } from './domain/settle';
import { Avatar, avatarColor, colors, s } from './ui';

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

// Noktalardan geçen yumuşak eğri; iki nokta arasında onların dışına taşmaz, olmayan bir tepe göstermez.
const smooth = (p: [number, number][]) => p.map(([x, y], i) => {
  if (!i) return `M${x} ${y}`;
  const mid = (p[i - 1][0] + x) / 2;
  return `C${mid} ${p[i - 1][1]} ${mid} ${y} ${x} ${y}`;
}).join('');

const CURVE = 132;

// Dönem eğrisi (koyu kartta): dolgulu olan grubun toplamı, ince olan benim payım. Seçili dönem dikey şeritle öne çıkar.
export function PeriodCurve({ points, selected, onSelect, average, averageLabel, totalLabel, mineLabel }:
  { points: { key: number; value: number; mine: number; short: string; long: string }[]; selected: number; onSelect: (i: number) => void; average: number; averageLabel: string; totalLabel: string; mineLabel: string }) {
  const [width, setWidth] = useState(0);
  const id = useId();
  const top = Math.max(...points.map((p) => p.value), 100) * 1.12;
  const step = width / points.length;
  const x = (i: number) => (i + 0.5) * step;
  const y = (cents: number) => CURVE - 6 - (cents / top) * (CURVE - 20);
  const at = (f: (p: (typeof points)[number]) => number) => points.map((p, i): [number, number] => [x(i), y(f(p))]);
  const now = points[selected];
  return (
    <View style={{ gap: 8 }}>
      <View style={{ height: CURVE + 26 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View pointerEvents="none" aria-hidden style={cover}>
          {width > 0 && (
            <Svg width={width} height={CURVE + 26}>
              <Defs>
                <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor="#5eead4" stopOpacity={0.55} />
                  <Stop offset="1" stopColor="#5eead4" stopOpacity={0.02} />
                </LinearGradient>
              </Defs>
              <Rect x={x(selected) - Math.min(step, 52) / 2} y={0} width={Math.min(step, 52)} height={CURVE + 26} rx={Math.min(step, 52) / 2} fill="#fff" fillOpacity={0.14} />
              <Line x1={0} x2={width} y1={y(0)} y2={y(0)} stroke="#fff" strokeOpacity={0.25} />
              {average > 0 && <Line x1={0} x2={width} y1={y(average)} y2={y(average)} stroke="#fcd34d" strokeWidth={1.5} strokeDasharray="4 5" />}
              <Path d={`${smooth(at((p) => p.value))}L${x(points.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} fill={`url(#${id})`} />
              <Path d={smooth(at((p) => p.value))} fill="none" stroke="#5eead4" strokeWidth={3} strokeLinecap="round" />
              <Path d={smooth(at((p) => p.mine))} fill="none" stroke="#fff" strokeWidth={2} strokeDasharray="1 5" strokeLinecap="round" />
              <Circle cx={x(selected)} cy={y(now.mine)} r={4} fill="#fff" />
              <Circle cx={x(selected)} cy={y(now.value)} r={6} fill={colors.hero1} stroke="#fff" strokeWidth={3} />
            </Svg>
          )}
        </View>
        <View style={d.columns}>
          {points.map((p, i) => (
            <Pressable key={p.key} style={d.column} onPress={() => onSelect(i)} accessibilityRole="button" accessibilityState={{ selected: i === selected }} accessibilityLabel={`${whole(p.value)} ${p.short}, ${p.long}`}>
              <Text style={[d.label, i === selected && { fontWeight: '800' }]} numberOfLines={1}>{p.short}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 }}>
        <View style={d.legend}><View style={{ width: 16, height: 3, borderRadius: 2, backgroundColor: '#5eead4' }} /><Text style={d.onHero}>{totalLabel}</Text></View>
        <View style={d.legend}><View style={{ width: 16, borderTopWidth: 2, borderStyle: 'dotted', borderColor: '#fff' }} /><Text style={d.onHero}>{mineLabel}</Text></View>
        {average > 0 && <View style={d.legend}><View style={{ width: 16, borderTopWidth: 2, borderStyle: 'dashed', borderColor: '#fcd34d' }} /><Text style={d.onHero}>{averageLabel}</Text></View>}
      </View>
    </View>
  );
}

const COLUMN = 128;

// Kişi başına düşen pay: dikey çubuklar sıfırdan başlar, en büyük pay tam boydur. Çok kişide yana kayar.
export function PersonColumns({ items }: { items: { id: string; name: string; index: number; cents: number; percent: number }[] }) {
  const max = Math.max(...items.map((x) => x.cents), 1);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, justifyContent: 'space-around', gap: 10 }} tabIndex={0}>
      {items.map((x) => (
        <View key={x.id} style={{ width: 78, alignItems: 'center', gap: 6 }} accessible accessibilityLabel={`${x.name}: ${formatCents(x.cents)}, %${x.percent}`}>
          <Avatar name={x.name} index={x.index} />
          <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }} numberOfLines={1}>{x.name}</Text>
          <View style={{ width: 44, height: COLUMN, borderRadius: 22, backgroundColor: colors.track, justifyContent: 'flex-end', overflow: 'hidden' }}>
            <View style={{ height: Math.max((x.cents / max) * COLUMN, 4), borderRadius: 22, backgroundColor: avatarColor(x.index) }} />
          </View>
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }} numberOfLines={1} adjustsFontSizeToFit>{formatCents(x.cents)}</Text>
          <Text style={[s.trSub, { marginTop: -4 }]}>{`%${x.percent}`}</Text>
        </View>
      ))}
    </ScrollView>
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
  onHero: { fontSize: 12.5, color: '#fff' },
  tick: { width: AXIS, paddingRight: 8, textAlign: 'right', fontSize: 10.5, color: colors.muted },
  columns: { ...cover, flexDirection: 'row' },
  column: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  label: { fontSize: 12, lineHeight: 16, height: 22, color: '#fff' },
});
