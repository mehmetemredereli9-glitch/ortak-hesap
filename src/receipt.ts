// Telefonda seçici zaten sıkıştırılmış JPEG verir (quality 0.6); dosya olduğu gibi yüklenir.
export const receiptBlob = async (uri: string): Promise<Blob> => (await fetch(uri)).blob();
