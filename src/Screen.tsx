import { KeyboardAvoidingView, ScrollView, View, type ScrollViewProps } from 'react-native';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { colors, s } from './ui';

// Ekranların ortak gövdesi: koyu başlığın altında yuvarlak köşeli yaprak. Klavye açılınca içerik klavyenin üstünde kalan
// yere sığar: yoksa Android'de klavye alanları örtüyordu. handled: klavye açıkken düğmeye ilk dokunuş klavyeyi kapatmakla
// harcanmaz. tabIndex: düğmesi olmayan uzun sayfa klavyeyle de kaydırılabilsin.
export function Screen({ contentContainerStyle, children, ...props }: ScrollViewProps) {
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={useHeaderHeight()} style={{ flex: 1, backgroundColor: colors.header }}>
      <View style={[s.sheet, { overflow: 'hidden' }]}>
        <ScrollView tabIndex={0} style={{ flex: 1 }} contentContainerStyle={[s.content, contentContainerStyle]} keyboardShouldPersistTaps="handled" {...props}>
          {children}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}
