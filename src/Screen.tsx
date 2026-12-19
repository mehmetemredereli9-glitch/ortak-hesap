import { KeyboardAvoidingView, ScrollView, type ScrollViewProps } from 'react-native';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { s } from './ui';

// Yazı alanı olan ekranların ortak gövdesi. Klavye açılınca içerik klavyenin üstünde kalan yere sığar: yoksa Android'de
// klavye alanları örtüyordu. handled: klavye açıkken düğmeye ilk dokunuş klavyeyi kapatmakla harcanmaz.
export function Screen({ contentContainerStyle, ...props }: ScrollViewProps) {
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={useHeaderHeight()} style={s.screen}>
      <ScrollView style={s.screen} contentContainerStyle={[s.content, contentContainerStyle]} keyboardShouldPersistTaps="handled" {...props} />
    </KeyboardAvoidingView>
  );
}
