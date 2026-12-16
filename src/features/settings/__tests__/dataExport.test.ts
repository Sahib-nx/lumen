import { Timestamp } from '@react-native-firebase/firestore';

import type { Category, CurrencyMeta, ExpenseTransaction } from '@/types/finance';
import { buildTransactionsCsvString, buildTransactionsPdfHtml } from '../dataExport';

const INR: CurrencyMeta = { code: 'INR', name: 'Indian Rupee', symbol: '₹', minorMultiplier: 100 };

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', emoji: '🍔', color: '#E07A5F', isDefault: true, sortOrder: 1 },
  { id: 'income', name: 'Income', emoji: '💼', color: '#0F5C55', isDefault: true, sortOrder: 2 },
];

function makeTx(overrides: Partial<ExpenseTransaction> & { dateObj: Date }): ExpenseTransaction {
  const ts = { toDate: () => overrides.dateObj } as unknown as Timestamp;
  return {
    id: overrides.id ?? 'tx1',
    amount: overrides.amount ?? 240_00,
    type: overrides.type ?? 'expense',
    categoryId: overrides.categoryId ?? 'food',
    merchant: overrides.merchant ?? 'Chai Point',
    note: overrides.note ?? '',
    date: ts,
    source: overrides.source ?? 'manual',
    mood: overrides.mood,
    createdAt: ts,
    updatedAt: ts,
    hasPendingWrites: false,
  };
}

describe('CSV and PDF data export builders', () => {
  it('builds CSV safely neutralizing spreadsheet formula characters', () => {
    const txs = [
      makeTx({ merchant: '=HYPERLINK("bad")', note: 'Lunch, "team"', mood: 'worth', dateObj: new Date(2026, 11, 14) }),
      makeTx({ id: 'tx2', type: 'income', categoryId: 'income', amount: 5000_00, merchant: 'Salary', dateObj: new Date(2026, 11, 1) }),
    ];

    const csv = buildTransactionsCsvString(txs, CATEGORIES, INR);
    expect(csv).toContain('Date,Type,Merchant,Category,Amount (INR),Mood,Source,Note');
    expect(csv).toContain(`"'=HYPERLINK(""bad"")"`);
    expect(csv).toContain('"Lunch, ""team"""');
    expect(csv).toContain(',-240.00,');
    expect(csv).toContain(',5000.00,');
  });

  it('builds escaped HTML statement with totals for PDF generation', () => {
    const txs = [
      makeTx({ merchant: '<script>alert(1)</script>', amount: 300_00, dateObj: new Date(2026, 11, 12) }),
      makeTx({ id: 'tx2', type: 'income', categoryId: 'income', amount: 2000_00, merchant: 'Client', dateObj: new Date(2026, 11, 10) }),
    ];

    const html = buildTransactionsPdfHtml(txs, CATEGORIES, INR, 'Sahib <Admin>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Sahib &lt;Admin&gt;');
    expect(html).toContain('Total Expenses');
    expect(html).toContain('Total Income');
  });
});
