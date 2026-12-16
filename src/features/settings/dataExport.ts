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
import { mapDebtDoc } from '@/features/debts/api';
import { getDebtPaidMinor, getDebtPendingMinor } from '@/features/debts/debtMath';
import { mapSeasonEventDoc } from '@/features/events/api';
import { mapTrackedItemDoc } from '@/features/items/api';
import { mapRecurringDoc } from '@/features/recurring/api';
import { mapTransactionDoc } from '@/features/transactions/mutations';
import { requireFirebaseServices } from '@/lib/firebase';
import { formatCurrencyAmount, getDayKey } from '@/lib/utils/date';
import type {
  AccountBalances,
  Category,
  CurrencyMeta,
  DebtEntry,
  ExpenseTransaction,
  RecurringItem,
  SeasonEvent,
  TrackedItem,
} from '@/types/finance';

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

export async function fetchAllExportRecurringItems(): Promise<RecurringItem[]> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    return [];
  }
  const snap = await getDocs(
    query(collection(firestore, 'users', uid, 'recurring'), orderBy('nextDueDate', 'asc'), limit(200))
  ).catch(() => null);
  return (snap?.docs ?? []).map(mapRecurringDoc);
}

export async function fetchAllExportSeasonEvents(): Promise<SeasonEvent[]> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    return [];
  }
  const snap = await getDocs(
    query(collection(firestore, 'users', uid, 'events'), orderBy('date', 'asc'), limit(200))
  ).catch(() => null);
  return (snap?.docs ?? []).map(mapSeasonEventDoc);
}

export async function fetchAllExportDebts(): Promise<DebtEntry[]> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    return [];
  }
  const snap = await getDocs(
    query(collection(firestore, 'users', uid, 'debts'), orderBy('date', 'desc'), limit(200))
  ).catch(() => null);
  return (snap?.docs ?? []).map(mapDebtDoc);
}

export async function fetchAllExportTrackedItems(): Promise<TrackedItem[]> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    return [];
  }
  const snap = await getDocs(
    query(collection(firestore, 'users', uid, 'items'), limit(300))
  ).catch(() => null);
  return (snap?.docs ?? [])
    .map(mapTrackedItemDoc)
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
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

function formatExportAccount(tx: ExpenseTransaction, forPdf: boolean): string {
  const account = tx.account === 'cash' ? 'cash' : 'bank';
  if (tx.type === 'transfer') {
    if (forPdf) {
      return account === 'cash' ? 'Cash → Bank' : 'Bank → Cash';
    }
    return account === 'cash' ? 'cash->bank' : 'bank->cash';
  }
  if (forPdf) {
    return account === 'cash' ? 'Cash' : 'Bank';
  }
  return account;
}

export function buildTransactionsCsvString(
  transactions: readonly ExpenseTransaction[],
  categories: readonly Category[],
  currency: CurrencyMeta,
  recurring: readonly RecurringItem[] = [],
  events: readonly SeasonEvent[] = [],
  debts: readonly DebtEntry[] = [],
  items: readonly TrackedItem[] = []
): string {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const header = [
    'Date',
    'Type',
    'Account',
    'Merchant',
    'Category',
    `Amount (${currency.code})`,
    'Mood',
    'Source',
    'UPI Ref',
    'Note',
  ].join(',');

  const rows = transactions.map((tx) => {
    const dateStr = getDayKey(tx.date.toDate());
    const amt = (tx.amount / currency.minorMultiplier).toFixed(currency.minorMultiplier === 1 ? 0 : 2);
    const signedAmt = tx.type === 'expense' ? `-${amt}` : amt;
    const categoryLabel = tx.type === 'transfer' ? 'Transfer' : (catMap.get(tx.categoryId) ?? tx.categoryId);
    return [
      escapeCsvCell(dateStr),
      escapeCsvCell(tx.type),
      escapeCsvCell(formatExportAccount(tx, false)),
      escapeCsvCell(tx.merchant),
      escapeCsvCell(categoryLabel),
      signedAmt,
      escapeCsvCell(tx.mood ?? ''),
      escapeCsvCell(tx.source),
      escapeCsvCell(tx.upiRef ?? ''),
      escapeCsvCell(tx.note),
    ].join(',');
  });

  const sections = [[header, ...rows].join('\n')];

  if (recurring.length > 0) {
    const recurringHeader = [
      'Next Due Date',
      'Recurring Type',
      'Account',
      'Name',
      'Category',
      `Amount (${currency.code})`,
      'Frequency',
      'Active',
    ].join(',');
    const recurringRows = recurring.map((item) => {
      const amt = (item.amount / currency.minorMultiplier).toFixed(currency.minorMultiplier === 1 ? 0 : 2);
      const signedAmt = item.type === 'expense' ? `-${amt}` : amt;
      return [
        escapeCsvCell(getDayKey(item.nextDueDate.toDate())),
        escapeCsvCell(item.type),
        escapeCsvCell(item.account),
        escapeCsvCell(item.name),
        escapeCsvCell(catMap.get(item.categoryId) ?? item.categoryId),
        signedAmt,
        escapeCsvCell(item.frequency),
        escapeCsvCell(item.active ? 'active' : 'paused'),
      ].join(',');
    });
    sections.push([recurringHeader, ...recurringRows].join('\n'));
  }

  if (events.length > 0) {
    const eventHeader = [
      'Event Date',
      'Event Name',
      `Expected Cost (${currency.code})`,
      `Already Saved (${currency.code})`,
    ].join(',');
    const eventRows = events.map((ev) => {
      const cost = (ev.expectedCost / currency.minorMultiplier).toFixed(
        currency.minorMultiplier === 1 ? 0 : 2
      );
      const saved = (ev.alreadySaved / currency.minorMultiplier).toFixed(
        currency.minorMultiplier === 1 ? 0 : 2
      );
      return [
        escapeCsvCell(getDayKey(ev.date.toDate())),
        escapeCsvCell(ev.name),
        cost,
        saved,
      ].join(',');
    });
    sections.push([eventHeader, ...eventRows].join('\n'));
  }

  if (debts.length > 0) {
    const debtHeader = [
      'Udhaar Date',
      'Person',
      'Direction',
      'Account',
      `Amount (${currency.code})`,
      `Paid (${currency.code})`,
      `Pending (${currency.code})`,
      'Note',
    ].join(',');
    const debtRows = debts.map((debt) => {
      const decimals = currency.minorMultiplier === 1 ? 0 : 2;
      const amt = (debt.amount / currency.minorMultiplier).toFixed(decimals);
      const paid = (getDebtPaidMinor(debt) / currency.minorMultiplier).toFixed(decimals);
      const pending = (getDebtPendingMinor(debt) / currency.minorMultiplier).toFixed(decimals);
      return [
        escapeCsvCell(getDayKey(debt.date.toDate())),
        escapeCsvCell(debt.person),
        escapeCsvCell(debt.direction),
        escapeCsvCell(debt.account),
        amt,
        paid,
        pending,
        escapeCsvCell(debt.note),
      ].join(',');
    });
    sections.push([debtHeader, ...debtRows].join('\n'));
  }

  if (items.length > 0) {
    const itemHeader = [
      'Item',
      'Unit',
      'Date',
      'Merchant',
      'Quantity',
      `Unit Price (${currency.code})`,
      'Transaction ID',
    ].join(',');
    const decimals = currency.minorMultiplier === 1 ? 0 : 2;
    const itemRows: string[] = [];
    for (const item of items) {
      for (const entry of item.entries) {
        const unitPriceMajor = (entry.unitPrice / currency.minorMultiplier).toFixed(decimals);
        itemRows.push(
          [
            escapeCsvCell(item.displayName),
            escapeCsvCell(item.unit),
            escapeCsvCell(getDayKey(entry.date.toDate())),
            escapeCsvCell(entry.merchant),
            String(entry.quantity),
            unitPriceMajor,
            escapeCsvCell(entry.transactionId),
          ].join(',')
        );
      }
    }
    if (itemRows.length > 0) {
      sections.push([itemHeader, ...itemRows].join('\n'));
    }
  }

  return sections.join('\n\n');
}

export function buildTransactionsPdfHtml(
  transactions: readonly ExpenseTransaction[],
  categories: readonly Category[],
  currency: CurrencyMeta,
  userName: string,
  balances?: AccountBalances,
  recurring: readonly RecurringItem[] = [],
  events: readonly SeasonEvent[] = [],
  debts: readonly DebtEntry[] = [],
  items: readonly TrackedItem[] = []
): string {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  let totalSpent = 0;
  let totalIncome = 0;

  for (const tx of transactions) {
    if (tx.type === 'expense') totalSpent += tx.amount;
    else if (tx.type === 'income') totalIncome += tx.amount;
  }

  const fmt = (minor: number) => formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);
  const rowsHtml = transactions
    .slice(0, 500)
    .map((tx) => {
      const categoryLabel =
        tx.type === 'transfer' ? 'Move money' : (catMap.get(tx.categoryId) ?? tx.categoryId);
      const prefix = tx.type === 'expense' ? '-' : tx.type === 'income' ? '+' : '';
      const refBadge = tx.upiRef ? ` (${tx.upiRef})` : '';
      return `<tr>
        <td>${escapeHtml(getDayKey(tx.date.toDate()))}</td>
        <td>${escapeHtml((tx.merchant || '-') + refBadge)}</td>
        <td>${escapeHtml(categoryLabel)}</td>
        <td>${escapeHtml(formatExportAccount(tx, true))}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${prefix}${escapeHtml(fmt(tx.amount))}</td>
      </tr>`;
    })
    .join('');

  const balanceStatsHtml = balances
    ? `<div class="stat"><div>Bank</div><strong>${escapeHtml(fmt(balances.bank))}</strong></div>
       <div class="stat"><div>Cash</div><strong>${escapeHtml(fmt(balances.cash))}</strong></div>
       <div class="stat"><div>Total Balance</div><strong>${escapeHtml(fmt(balances.bank + balances.cash))}</strong></div>`
    : '';

  const recurringRowsHtml = recurring
    .map((item) => {
      const prefix = item.type === 'expense' ? '-' : '+';
      return `<tr>
        <td>${escapeHtml(getDayKey(item.nextDueDate.toDate()))}</td>
        <td>${escapeHtml(item.name)}</td>
        <td>${escapeHtml(item.frequency)} · ${item.active ? 'Active' : 'Paused'}</td>
        <td>${escapeHtml(item.account === 'cash' ? 'Cash' : 'Bank')}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${prefix}${escapeHtml(fmt(item.amount))}</td>
      </tr>`;
    })
    .join('');

  const recurringSectionHtml =
    recurring.length > 0
      ? `<h3 style="margin-top:24px;margin-bottom:8px;color:#0F5C55;font-size:14px;">Recurring Bills &amp; Income</h3>
         <table><thead><tr><th>Next Due</th><th>Name</th><th>Schedule</th><th>Account</th><th style="text-align:right">Amount</th></tr></thead>
         <tbody>${recurringRowsHtml}</tbody></table>`
      : '';

  const eventsRowsHtml = events
    .map(
      (ev) => `<tr>
        <td>${escapeHtml(getDayKey(ev.date.toDate()))}</td>
        <td>${escapeHtml(ev.name)}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(fmt(ev.alreadySaved))}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(fmt(ev.expectedCost))}</td>
      </tr>`
    )
    .join('');

  const eventsSectionHtml =
    events.length > 0
      ? `<h3 style="margin-top:24px;margin-bottom:8px;color:#0F5C55;font-size:14px;">Season Planner Events</h3>
         <table><thead><tr><th>Date</th><th>Event</th><th style="text-align:right">Saved</th><th style="text-align:right">Expected Cost</th></tr></thead>
         <tbody>${eventsRowsHtml}</tbody></table>`
      : '';

  const debtsRowsHtml = debts
    .map((debt) => {
      const pending = getDebtPendingMinor(debt);
      return `<tr>
        <td>${escapeHtml(getDayKey(debt.date.toDate()))}</td>
        <td>${escapeHtml(debt.person)}</td>
        <td>${debt.direction === 'theyOwe' ? 'They owe' : 'I owe'} (${escapeHtml(debt.account === 'cash' ? 'Cash' : 'Bank')})</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(fmt(debt.amount))}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(fmt(pending))}</td>
      </tr>`;
    })
    .join('');

  const debtsSectionHtml =
    debts.length > 0
      ? `<h3 style="margin-top:24px;margin-bottom:8px;color:#0F5C55;font-size:14px;">Udhaar Book</h3>
         <table><thead><tr><th>Date</th><th>Person</th><th>Type</th><th style="text-align:right">Total</th><th style="text-align:right">Pending</th></tr></thead>
         <tbody>${debtsRowsHtml}</tbody></table>`
      : '';

  const itemRowsHtml = items
    .flatMap((item) =>
      item.entries.map(
        (entry) => `<tr>
          <td>${escapeHtml(getDayKey(entry.date.toDate()))}</td>
          <td>${escapeHtml(item.displayName)}</td>
          <td>${escapeHtml(entry.merchant)}</td>
          <td>${escapeHtml(`${entry.quantity} ${item.unit}`)}</td>
          <td style="text-align:right;font-variant-numeric:tabular-nums;">${escapeHtml(`${fmt(entry.unitPrice)}/${item.unit}`)}</td>
        </tr>`
      )
    )
    .join('');

  const itemsSectionHtml =
    itemRowsHtml.length > 0
      ? `<h3 style="margin-top:24px;margin-bottom:8px;color:#0F5C55;font-size:14px;">Tracked Receipt Item Prices</h3>
         <table><thead><tr><th>Date</th><th>Item</th><th>Merchant</th><th>Qty</th><th style="text-align:right">Unit Price</th></tr></thead>
         <tbody>${itemRowsHtml}</tbody></table>`
      : '';

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body{font-family:sans-serif;color:#14302E;padding:28px;background:#fff}
    .hdr{border-bottom:2px solid #0F5C55;padding-bottom:12px;margin-bottom:18px}
    .brand{color:#0F5C55;font-size:20px;font-weight:800}
    .meta{color:#5E706D;font-size:12px;margin-top:4px}
    .stats{display:flex;flex-wrap:wrap;gap:16px;margin-bottom:18px}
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
      ${balanceStatsHtml}
    </div>
    <table><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th>Account</th><th style="text-align:right">Amount</th></tr></thead>
    <tbody>${rowsHtml}</tbody></table>${recurringSectionHtml}${eventsSectionHtml}${debtsSectionHtml}${itemsSectionHtml}</body></html>`;
}

export async function exportAndShareCsv(
  categories: readonly Category[],
  currency: CurrencyMeta
): Promise<number> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is unavailable on this device.');
  }
  const [txs, recurring, events, debts, items] = await Promise.all([
    fetchAllExportTransactions(),
    fetchAllExportRecurringItems(),
    fetchAllExportSeasonEvents(),
    fetchAllExportDebts(),
    fetchAllExportTrackedItems(),
  ]);
  const csv = buildTransactionsCsvString(txs, categories, currency, recurring, events, debts, items);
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
  userName: string,
  balances?: AccountBalances
): Promise<number> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is unavailable on this device.');
  }
  const [txs, recurring, events, debts, items] = await Promise.all([
    fetchAllExportTransactions(),
    fetchAllExportRecurringItems(),
    fetchAllExportSeasonEvents(),
    fetchAllExportDebts(),
    fetchAllExportTrackedItems(),
  ]);
  const html = buildTransactionsPdfHtml(
    txs,
    categories,
    currency,
    userName,
    balances,
    recurring,
    events,
    debts,
    items
  );
  const result = await Print.printToFileAsync({ html });
  await Sharing.shareAsync(result.uri, {
    mimeType: 'application/pdf',
    dialogTitle: 'Share Lumen PDF Statement',
  });
  return txs.length;
}
