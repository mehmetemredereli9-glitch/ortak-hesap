import { useEffect, useRef, useState } from 'react';
import { PanResponder, Platform, StyleSheet, Text, View } from 'react-native';
import { formatCents, moveShare } from './domain/settle';
import { Avatar, avatarColor, colors, s } from './ui';
import { t } from './i18n';

const HEIGHT = 150;

type Person = { id: string; name: string; index: number };

// Sürüklenen pay çubukları: birinin payı değişince kalan ötekilere dağılır, toplam hep harcama tutarı olur.
export function ShareBars({ people, shares, total, onChange }: { people: Person[]; shares: number[]; total: number; onChange: (shares: number[]) => void }) {
  return (
    <View style={{ paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
      <Text style={s.trSub}>{t('Çubuğu yukarı ya da aşağı sürükle; fark diğerlerine dağılır.')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', gap: 10 }}>
        {people.map((p, i) => <Bar key={p.id} person={p} index={i} shares={shares} total={total} onMove={(from, cents) => onChange(moveShare(from, i, cents, total))} />)}
      </View>
    </View>
  );
}

function Bar({ person, index, shares, total, onMove }: { person: Person; index: number; shares: number[]; total: number; onMove: (from: number[], cents: number) => void }) {
  const cents = shares[index];
  const part = Math.min(1, cents / total); // elle yazılan pay toplamı aşabilir
  const step = total >= 10_000 ? 100 : 1; // 100 ₺ ve üstünde tam liraya oturur
  const move = (to: number, from = shares) => onMove(from, Math.min(total, Math.max(0, Math.round(to / step) * step)));
  // PanResponder bir kez kurulur; her çizimde değişen değerleri buradan okur.
  const live = useRef({ shares, total, move });
  useEffect(() => { live.current = { shares, total, move }; });
  // Sürükleme boyunca hep ilk paylardan hesaplanır: çubuk sona çekilip geri getirilince ötekilerin oranı bozulmaz.
  const start = useRef(shares);
  const drag = (dy: number) => live.current.move(start.current[index] - (dy / HEIGHT) * live.current.total, start.current);
  // eslint-disable-next-line react-hooks/refs -- ref yalnız dokunma anında okunur
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false, // sürüklerken sayfa kaymasın
    onPanResponderGrant: () => { start.current = live.current.shares; },
    onPanResponderMove: (_, g) => drag(g.dy),
    // PanResponder aynı milisaniyedeki ikinci hareketi atar; hızlı sürüklemede son konum bırakırken okunur.
    onPanResponderRelease: (e, g) => { const dy = e.nativeEvent.pageY - g.y0; if (dy !== g.dy) drag(dy); },
  }));
  const jump = Math.max(step, Math.round(total / 20 / step) * step);
  const keys = Platform.OS === 'web' ? {
    tabIndex: 0 as const,
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      const by = { ArrowUp: jump, ArrowRight: jump, ArrowDown: -jump, ArrowLeft: -jump }[e.key];
      if (!by) return;
      e.preventDefault();
      move(cents + by);
    },
  } as object : {};
  return (
    <View style={{ width: 78, alignItems: 'center', gap: 6 }}>
      <Avatar name={person.name} index={person.index} size={32} />
      <View {...pan.panHandlers} {...keys} style={[st.track, Platform.OS === 'web' && ({ touchAction: 'none', cursor: 'ns-resize', userSelect: 'none' } as object)]}
        accessible accessibilityRole="adjustable" accessibilityLabel={t('Çubuk: {0}', person.name)}
        aria-valuemin={0} aria-valuemax={total / 100} aria-valuenow={cents / 100} aria-valuetext={formatCents(cents)}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => move(cents + (e.nativeEvent.actionName === 'increment' ? jump : -jump))}>
        <View style={{ height: Math.max(part * HEIGHT, 26), borderRadius: 24, backgroundColor: avatarColor(person.index), alignItems: 'center', paddingTop: 9 }}>
          <View style={st.grip} />
        </View>
      </View>
      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }} numberOfLines={1} adjustsFontSizeToFit>{formatCents(cents)}</Text>
      <Text style={[s.trSub, { marginTop: -4 }]} numberOfLines={1}>{`${person.name} · %${Math.round((cents / total) * 100)}`}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  track: { width: 48, height: HEIGHT, borderRadius: 24, backgroundColor: colors.track, justifyContent: 'flex-end', overflow: 'hidden' },
  grip: { width: 20, height: 4, borderRadius: 2, backgroundColor: '#fff' },
});
