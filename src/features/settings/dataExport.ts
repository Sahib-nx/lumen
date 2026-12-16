import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { mapTransactionDoc } from '@/features/transactions/mutations';
import { requireFirebaseServices } from '@/lib/firebase';
import { formatCurrencyAmount, getDayKey } from '@/lib/utils/date';
import type { Category, CurrencyMeta, ExpenseTransaction } from '@/types/finance';

const PAGE_LIMIT = 400;

export async function fetchAllExportTransactions(): Promise<ExpenseTransaction[]> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to export data.');
  }

  const all: ExpenseTransaction[] = [];
  let cursor: QueryDocumentSnapshot | null = null;

  for (let page = 0; page < 25; page += 1) {
    const txCol = collection(firestore, 'users', uid, 'transactions');
    const q = cursor
      ? query(txCol, orderBy('date', 'desc'), startAfter(cursor), limit(PAGE_LIMIT))
      : query(txCol, orderBy('date', 'desc'), limit(PAGE_LIMIT));

    const snap: QuerySnapshot = await getDocs(q);
    if (snap.empty) {
      break;
    }
    snap.docs.forEach((docSnap: QueryDocumentSnapshot) => all.push(mapTransactionDoc(docSnap)));
    if (snap.docs.length < PAGE_LIMIT) {
      break;
    }
    cursor = snap.docs[snap.docs.length - 1] ?? null;
  }

  return all;
}

function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildTransactionsCsvString(
  transactions: readonly ExpenseTransaction[],
  categories: readonly Category[],
  currency: CurrencyMeta
): string {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const header = ['Date', 'Type', 'Merchant', 'Category', `Amount (${currency.code})`, 'Mood', 'Source', 'Note'].join(',');

  const rows = transactions.map((tx) => {
    const dateStr = getDayKey(tx.date.toDate());
    const amt = (tx.amount / currency.minorMultiplier).toFixed(currency.minorMultiplier === 1 ? 0 : 2);
    const signedAmt = tx.type === 'expense' ? `-${amt}` : amt;
    return [
      escapeCsvCell(dateStr),
      escapeCsvCell(tx.type),
      escapeCsvCell(tx.merchant),
      escapeCsvCell(catMap.get(tx.categoryId) ?? tx.categoryId),
      signedAmt,
      escapeCsvCell(tx.mood ?? ''),
      escapeCsvCell(tx.source),
      escapeCsvCell(tx.note),
    ].join(',');
  });

  return [header, ...rows].join('\n');
}

export function buildTransactionsPdfHtml(
  transactions: readonly ExpenseTransaction[],
  categories: readonly Category[],
  currency: CurrencyMeta,
  userName: string
): string {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  let totalSpent = 0;
  let totalIncome = 0;

  for (const tx of transactions) {
    if (tx.type === 'expense') totalSpent += tx.amount;
    else totalIncome += tx.amount;
  }

  const fmt = (minor: number) => formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);
  const rowsHtml = transactions
    .slice(0, 500)
    .map(
      (tx) => `<tr>
        <td>${escapeHtml(getDayKey(tx.date.toDate()))}</td>
        <td>${escapeHtml(tx.merchant || '-')}</td>
        <td>${escapeHtml(catMap.get(tx.categoryId) ?? tx.categoryId)}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${tx.type === 'expense' ? '-' : '+'}${escapeHtml(fmt(tx.amount))}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body{font-family:sans-serif;color:#14302E;padding:28px;background:#fff}
    .hdr{border-bottom:2px solid #0F5C55;padding-bottom:12px;margin-bottom:18px}
    .brand{color:#0F5C55;font-size:20px;font-weight:800}
    .meta{color:#5E706D;font-size:12px;margin-top:4px}
    .stats{display:flex;gap:24px;margin-bottom:18px}
    .stat{background:#F3F6F5;padding:12px 16px;border-radius:10px}
    table{width:100%;border-collapse:collapse;font-size:12px}
    th{text-align:left;color:#5E706D;border-bottom:1px solid #D5E0DD;padding:8px 6px}
    td{border-bottom:1px solid #E2EBE8;padding:8px 6px}
  </style></head><body>
    <div class="hdr"><div class="brand">LUMEN · Financial Statement</div>
    <div class="meta">Prepared for ${escapeHtml(userName)} · ${escapeHtml(getDayKey(new Date()))} (${transactions.length} entries)</div></div>
    <div class="stats">
      <div class="stat"><div>Total Expenses</div><strong>${escapeHtml(fmt(totalSpent))}</strong></div>
      <div class="stat"><div>Total Income</div><strong>${escapeHtml(fmt(totalIncome))}</strong></div>
    </div>
    <table><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th style="text-align:right">Amount</th></tr></thead>
    <tbody>${rowsHtml}</tbody></table></body></html>`;
}

export async function exportAndShareCsv(
  categories: readonly Category[],
  currency: CurrencyMeta
): Promise<number> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is unavailable on this device.');
  }
  const txs = await fetchAllExportTransactions();
  const csv = buildTransactionsCsvString(txs, categories, currency);
  const file = new File(Paths.cache, `lumen-export-${getDayKey(new Date())}.csv`);
  file.write(csv);
  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/csv',
    dialogTitle: 'Share Lumen CSV Export',
  });
  return txs.length;
}

export async function exportAndSharePdf(
  categories: readonly Category[],
  currency: CurrencyMeta,
  userName: string
): Promise<number> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is unavailable on this device.');
  }
  const txs = await fetchAllExportTransactions();
  const html = buildTransactionsPdfHtml(txs, categories, currency, userName);
  const result = await Print.printToFileAsync({ html });
  await Sharing.shareAsync(result.uri, {
    mimeType: 'application/pdf',
    dialogTitle: 'Share Lumen PDF Statement',
  });
  return txs.length;
}
