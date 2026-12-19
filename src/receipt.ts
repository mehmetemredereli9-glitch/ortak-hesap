import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

const MAX = 1280; // en uzun kenar; web karşılığı receipt.web.ts ile aynı

// Küçültülmüş JPEG (~150 KB). Yeniden kaydedildiği için fotoğrafın konumu, saati ve telefon modeli de gitmez.
export async function receiptBlob(uri: string): Promise<Blob> {
  let image = await ImageManipulator.manipulate(uri).renderAsync();
  if (Math.max(image.width, image.height) > MAX)
    image = await ImageManipulator.manipulate(image).resize(image.width > image.height ? { width: MAX } : { height: MAX }).renderAsync();
  const saved = await image.saveAsync({ compress: 0.6, format: SaveFormat.JPEG });
  return (await fetch(saved.uri)).blob();
}
