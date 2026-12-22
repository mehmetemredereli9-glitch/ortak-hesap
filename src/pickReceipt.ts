import * as ImagePicker from 'expo-image-picker';
import { notify } from './ui';
import { t } from './i18n';

// Fiş fotoğrafı çek ya da galeriden seç; vazgeçilirse veya izin yoksa null.
export async function pickReceipt(camera: boolean): Promise<string | null> {
  const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    notify(t('İzin gerekli'), camera ? t('Fiş çekmek için kamera izni verin.') : t('Fiş seçmek için galeri izni verin.'));
    return null;
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 }; // gönderirken küçültülür (receipt.ts)
  // Arka kamera: web'de standart capture="environment" olur (kütüphanenin varsayılanı standart dışı "camera").
  const res = camera
    ? await ImagePicker.launchCameraAsync({ ...opts, cameraType: ImagePicker.CameraType.back })
    : await ImagePicker.launchImageLibraryAsync(opts);
  return res.canceled ? null : res.assets[0].uri;
}
