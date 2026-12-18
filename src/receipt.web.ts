// Web'de seçici fotoğrafı sıkıştırmadan verir (telefonda 3-5 MB).
// En uzun kenar 1280 px, JPEG %60'a küçültülür (~150 KB).
export async function receiptBlob(uri: string): Promise<Blob> {
  const img = new Image();
  img.src = uri;
  await img.decode();
  const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('Fiş küçültülemedi'))), 'image/jpeg', 0.6));
}
