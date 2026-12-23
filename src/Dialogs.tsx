import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { closeDialog, dialogState, watchDialogs } from './dialog';
import { Icon } from './Icon';
import { t } from './i18n';
import { colors } from './theme';
import { Button, s } from './ui';

let still = false; // "hareketi azalt" açıksa animasyon yok
AccessibilityInfo.isReduceMotionEnabled().then((on) => { still = on; }).catch(() => {});

// Hafifçe büyüyerek belirir.
export function Pop({ children, style }: { children: React.ReactNode; style?: object }) {
  const [v] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => { Animated.spring(v, { toValue: 1, speed: 24, bounciness: 6, useNativeDriver: Platform.OS !== 'web' }).start(); }, [v]);
  return <Animated.View style={[style, { opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }]}>{children}</Animated.View>;
}

export function Dialogs() {
  const { dialogs: [d], toast } = useSyncExternalStore(watchDialogs, dialogState, dialogState);
  return (
    <>
      <View pointerEvents="none" style={st.toastArea} accessibilityLiveRegion="polite">
        {toast && (
          <Pop key={toast.id} style={st.toast}>
            <View style={st.tick}><Icon name="check" size={16} color="#fff" /></View>
            <Text style={st.toastText}>{toast.text}</Text>
          </Pop>
        )}
      </View>
      {d && (
        <Modal transparent visible animationType="none" onRequestClose={() => closeDialog(d.id, false)}>
          <View style={st.shade}>
            <Pop key={d.id} style={st.box}>
              <View role="alertdialog" aria-label={d.title} style={{ gap: 10 }}>
                <View style={[st.mark, { backgroundColor: d.danger ? colors.badBg : colors.soft }]}>
                  <Icon name={d.danger ? 'alert' : d.onOk ? 'shield' : 'bell'} size={24} color={d.danger ? colors.minus : colors.accent} />
                </View>
                <Text style={st.title} accessibilityRole="header">{d.title}</Text>
                {!!d.message && <Text style={st.message}>{d.message}</Text>}
                <View style={[s.row, { marginTop: 8 }]}>
                  {d.onOk && <View style={{ flex: 1 }}><Button secondary title={t('Vazgeç')} onPress={() => closeDialog(d.id, false)} /></View>}
                  <View style={{ flex: 1 }}><Button title={d.ok} danger={d.danger} onPress={() => closeDialog(d.id, true)} /></View>
                </View>
              </View>
            </Pop>
          </View>
        </Modal>
      )}
    </>
  );
}

const st = StyleSheet.create({
  shade: { flex: 1, backgroundColor: 'rgba(4,20,22,0.6)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  box: { width: '100%', maxWidth: 400, maxHeight: '100%', backgroundColor: colors.card, borderRadius: 24, padding: 22, boxShadow: '0 20px 60px rgba(0,0,0,0.35)' },
  mark: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: colors.text },
  message: { fontSize: 15, lineHeight: 21, color: colors.text2 },
  toastArea: { position: 'absolute', left: 16, right: 16, bottom: 96, alignItems: 'center' },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#0b2f30', borderRadius: 999, paddingVertical: 10, paddingLeft: 10, paddingRight: 18, boxShadow: '0 8px 24px rgba(0,0,0,0.3)' },
  tick: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#15803d', alignItems: 'center', justifyContent: 'center' },
  toastText: { color: '#fff', fontSize: 14, fontWeight: '600', flexShrink: 1 },
});
