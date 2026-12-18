// Web sürümü: SQLite yerine localStorage, db.ts ile aynı fonksiyonlar. Metro web'de bu dosyayı otomatik seçer.
// shortcut: localStorage ~5 MB; fişler data URL olarak saklanır, birkaç düzine fişten sonra dolar. Web kalıcı olursa IndexedDB'ye geçilecek.
import type { Expense, Person } from './domain/settle';

export type Data = { people: Person[]; expenses: Expense[] };

const KEY = 'ortakhesap:v1';
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export function load(): Data {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as Data;
      // Göç: kategori alanı sonradan eklendi.
      d.expenses = d.expenses.map((e) => ({ ...e, category: e.category ?? 'other' }));
      return d;
    }
  } catch {
    // Bozuk veri: boş başla, eski kaydı ezmemek için yazma yapılmaz.
  }
  return { people: [], expenses: [] };
}

// Kota dolarsa QuotaExceededError fırlatır; çağıran ekran hatayı gösterir.
const save = (d: Data) => localStorage.setItem(KEY, JSON.stringify(d));

export function addPerson(name: string) {
  const d = load();
  d.people.push({ id: newId(), name: name.trim() });
  save(d);
}

// SQLite'taki foreign key kuralının aynısı: harcamada geçen kişi silinemez.
export function deletePerson(id: string) {
  const d = load();
  if (d.expenses.some((e) => e.payerId === id || e.participantIds.includes(id))) throw new Error('Kişinin harcaması var');
  d.people = d.people.filter((p) => p.id !== id);
  save(d);
}

// Web'de seçici fotoğrafı sıkıştırmadan verir (telefonda 3-5 MB) ve localStorage'a sığmaz.
// En uzun kenar 1280 px, JPEG %60'a küçültülür (~150 KB); blob: URL de kalıcı data URL'e dönmüş olur.
async function toDataUrl(uri: string): Promise<string> {
  const img = new Image();
  img.src = uri;
  await img.decode();
  const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.6);
}

export async function addExpense(e: Omit<Expense, 'id' | 'date' | 'receiptUri'>, receiptTempUri: string | null) {
  const receiptUri = receiptTempUri ? await toDataUrl(receiptTempUri) : null;
  const d = load();
  d.expenses.unshift({ ...e, title: e.title.trim(), id: newId(), date: new Date().toISOString(), receiptUri });
  save(d);
}

export async function deleteExpense(e: Expense) {
  const d = load();
  d.expenses = d.expenses.filter((x) => x.id !== e.id);
  save(d);
}
