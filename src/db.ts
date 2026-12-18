import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { openDatabaseSync } from 'expo-sqlite';
import * as FileSystem from 'expo-file-system/legacy';
import type { Expense, PaymentMethod, Person } from './domain/settle';

const db = openDatabaseSync('ortakhesap.db');
db.execSync(`
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payer_id TEXT NOT NULL REFERENCES people(id),
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'settlement')),
  method TEXT NOT NULL,
  date TEXT NOT NULL,
  receipt_uri TEXT
);
CREATE TABLE IF NOT EXISTS expense_participants (
  expense_id TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id),
  pos INTEGER NOT NULL,
  PRIMARY KEY (expense_id, person_id)
);`);

// shortcut: zaman+rastgele id tek cihazda yeterli; Faz 2 senkronunda UUID'ye geçilecek.
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

type ExpenseRow = { id: string; title: string; amount_cents: number; payer_id: string; kind: Expense['kind']; method: PaymentMethod; date: string; receipt_uri: string | null };

export type Data = { people: Person[]; expenses: Expense[] };

export function load(): Data {
  const people = db.getAllSync<Person>('SELECT id, name FROM people ORDER BY rowid');
  const rows = db.getAllSync<ExpenseRow>('SELECT * FROM expenses ORDER BY date DESC');
  const parts = db.getAllSync<{ expense_id: string; person_id: string }>('SELECT expense_id, person_id FROM expense_participants ORDER BY pos');
  const byExpense = new Map<string, string[]>();
  for (const p of parts) byExpense.set(p.expense_id, [...(byExpense.get(p.expense_id) ?? []), p.person_id]);
  const expenses = rows.map((r) => ({
    id: r.id, title: r.title, amountCents: r.amount_cents, payerId: r.payer_id, kind: r.kind,
    method: r.method, date: r.date, receiptUri: r.receipt_uri, participantIds: byExpense.get(r.id) ?? [],
  }));
  return { people, expenses };
}

// Ekran her öne geldiğinde veriyi yeniden okur; ikinci değer elle yenilemek için.
export function useData() {
  const [data, setData] = useState(load);
  useFocusEffect(useCallback(() => setData(load()), []));
  return [data, () => setData(load())] as const;
}

export function addPerson(name: string) {
  db.runSync('INSERT INTO people (id, name) VALUES (?, ?)', newId(), name.trim());
}

// Harcamada geçen kişi silinemez (foreign key hatası fırlatır).
export function deletePerson(id: string) {
  db.runSync('DELETE FROM people WHERE id = ?', id);
}

export async function addExpense(e: Omit<Expense, 'id' | 'date' | 'receiptUri'>, receiptTempUri: string | null) {
  const id = newId();
  let receiptUri: string | null = null;
  if (receiptTempUri) {
    // Kamera/galeri dosyası önbellekte durur ve silinebilir; kalıcı klasöre kopyalanır.
    const dir = FileSystem.documentDirectory + 'receipts/';
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    receiptUri = dir + id + '.jpg';
    await FileSystem.copyAsync({ from: receiptTempUri, to: receiptUri });
  }
  db.withTransactionSync(() => {
    db.runSync(
      'INSERT INTO expenses (id, title, amount_cents, payer_id, kind, method, date, receipt_uri) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, e.title.trim(), e.amountCents, e.payerId, e.kind, e.method, new Date().toISOString(), receiptUri,
    );
    e.participantIds.forEach((pid, pos) =>
      db.runSync('INSERT INTO expense_participants (expense_id, person_id, pos) VALUES (?, ?, ?)', id, pid, pos));
  });
}

export async function deleteExpense(e: Expense) {
  db.runSync('DELETE FROM expenses WHERE id = ?', e.id);
  if (e.receiptUri) await FileSystem.deleteAsync(e.receiptUri, { idempotent: true });
}
