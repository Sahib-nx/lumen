import { Timestamp } from '@react-native-firebase/firestore';

import type {
  Category,
  CurrencyMeta,
  DebtEntry,
  ExpenseTransaction,
  RecurringItem,
  SeasonEvent,
  TrackedItem,
} from '@/types/finance';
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
    account: overrides.account,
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
      makeTx({ merchant: '=HYPERLINK("bad")', note: 'Lunch, "team"', mood: 'worth', account: 'cash', dateObj: new Date(2026, 11, 14) }),
      makeTx({ id: 'tx2', type: 'income', categoryId: 'income', amount: 5000_00, merchant: 'Salary', account: 'bank', dateObj: new Date(2026, 11, 1) }),
      makeTx({ id: 'tx3', type: 'transfer', categoryId: 'transfer', amount: 2000_00, merchant: 'Bank → Cash', account: 'bank', dateObj: new Date(2026, 11, 2) }),
    ];

    const csv = buildTransactionsCsvString(txs, CATEGORIES, INR);
    expect(csv).toContain('Date,Type,Account,Merchant,Category,Amount (INR),Mood,Source,UPI Ref,Note');
    expect(csv).toContain(`"'=HYPERLINK(""bad"")"`);
    expect(csv).toContain('"Lunch, ""team"""');
    expect(csv).toContain(',"cash",');
    expect(csv).toContain(',"bank->cash",');
    expect(csv).toContain(',-240.00,');
    expect(csv).toContain(',5000.00,');
  });

  it('builds escaped HTML statement with totals, balances, and account column for PDF generation', () => {
    const txs = [
      makeTx({ merchant: '<script>alert(1)</script>', amount: 300_00, account: 'cash', dateObj: new Date(2026, 11, 12) }),
      makeTx({ id: 'tx2', type: 'income', categoryId: 'income', amount: 2000_00, merchant: 'Client', account: 'bank', dateObj: new Date(2026, 11, 10) }),
      makeTx({ id: 'tx3', type: 'transfer', categoryId: 'transfer', amount: 1000_00, merchant: 'Bank → Cash', account: 'bank', dateObj: new Date(2026, 11, 9) }),
    ];

    const html = buildTransactionsPdfHtml(txs, CATEGORIES, INR, 'Sahib <Admin>', {
      bank: 8000_00,
      cash: 1980_00,
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Sahib &lt;Admin&gt;');
    expect(html).toContain('Total Expenses');
    expect(html).toContain('Total Income');
    expect(html).toContain('Total Balance');
    expect(html).toContain('<th>Account</th>');
    expect(html).toContain('Bank → Cash');
  });

  it('includes recurring bills, income, and season planner events in CSV and PDF exports', () => {
    const ts = { toDate: () => new Date(2026, 11, 20) } as unknown as Timestamp;
    const recurring: RecurringItem[] = [
      {
        id: 'r1',
        name: 'House Rent',
        amount: 15000_00,
        type: 'expense',
        categoryId: 'food',
        account: 'bank',
        frequency: 'monthly',
        nextDueDate: ts,
        active: true,
        hasPendingWrites: false,
      },
    ];
    const events: SeasonEvent[] = [
      {
        id: 'ev1',
        name: 'Eid',
        date: ts,
        expectedCost: 25000_00,
        alreadySaved: 5000_00,
        hasPendingWrites: false,
      },
    ];
    const debts: DebtEntry[] = [
      {
        id: 'd1',
        person: 'Aman',
        amount: 500_00,
        direction: 'theyOwe',
        account: 'cash',
        date: ts,
        note: 'Lunch',
        payments: [{ id: 'p1', amount: 200_00, account: 'cash', date: ts, note: '' }],
        createdAt: ts,
        hasPendingWrites: false,
      },
    ];
    const items: TrackedItem[] = [
      {
        id: 'milk_l',
        displayName: 'Milk',
        unit: 'L',
        entries: [
          {
            date: ts,
            merchant: 'DMart',
            unitPrice: 68_00,
            quantity: 0.5,
            transactionId: 'tx1',
          },
        ],
        hasPendingWrites: false,
      },
    ];

    const csv = buildTransactionsCsvString([], CATEGORIES, INR, recurring, events, debts, items);
    expect(csv).toContain('Next Due Date,Recurring Type,Account,Name,Category,Amount (INR),Frequency,Active');
    expect(csv).toContain('"House Rent"');
    expect(csv).toContain(',-15000.00,');
    expect(csv).toContain('Event Date,Event Name,Expected Cost (INR),Already Saved (INR)');
    expect(csv).toContain('"Eid",25000.00,5000.00');
    expect(csv).toContain('Udhaar Date,Person,Direction,Account,Amount (INR),Paid (INR),Pending (INR),Note');
    expect(csv).toContain('"Aman","theyOwe","cash",500.00,200.00,300.00,"Lunch"');
    expect(csv).toContain('Item,Unit,Date,Merchant,Quantity,Unit Price (INR),Transaction ID');
    expect(csv).toContain('"Milk","L","2026-12-20","DMart",0.5,68.00,"tx1"');

    const html = buildTransactionsPdfHtml(
      [],
      CATEGORIES,
      INR,
      'Sahib',
      undefined,
      recurring,
      events,
      debts,
      items
    );
    expect(html).toContain('Recurring Bills &amp; Income');
    expect(html).toContain('House Rent');
    expect(html).toContain('Season Planner Events');
    expect(html).toContain('Eid');
    expect(html).toContain('Udhaar Book');
    expect(html).toContain('Aman');
    expect(html).toContain('Tracked Receipt Item Prices');
    expect(html).toContain('Milk');
    expect(html).toContain('₹68/L');
  });
});
