const UID = 'web-preview-user';

export class Timestamp {
  constructor(seconds, nanoseconds = 0) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }

  toDate() {
    return new Date(this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6));
  }

  toMillis() {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }

  static fromDate(date) {
    const ms = date instanceof Date ? date.getTime() : Date.now();
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);
  }

  static now() {
    return Timestamp.fromDate(new Date());
  }
}

const INCREMENT_TAG = Symbol('increment');
const SERVER_TS_TAG = Symbol('serverTimestamp');

export function increment(n) {
  return { [INCREMENT_TAG]: n };
}

export function serverTimestamp() {
  return { [SERVER_TS_TAG]: true };
}

function monthKeyOf(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function createInitialDb() {
  const docs = new Map();
  const now = new Date();
  const curMonth = monthKeyOf(now);
  const daysAgo = (n) => new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - n), 12, 30);
  const setDate = (y, m, d) => new Date(y, m, d, 10, 0);

  docs.set(`users/${UID}`, {
    name: 'Sahib',
    currency: 'INR',
    monthlyIncome: 8500000,
    workHoursPerMonth: 160,
    onboardingDone: true,
    balances: { bank: 2450000, cash: 320000 },
    balancesSetAt: Timestamp.fromDate(daysAgo(25)),
    createdAt: Timestamp.fromDate(daysAgo(60)),
  });

  const categories = [
    { id: 'food', name: 'Food & Dining', emoji: '🍔', color: '#0F5C55', sortOrder: 1 },
    { id: 'transport', name: 'Transport', emoji: '🚕', color: '#3A7D76', sortOrder: 2 },
    { id: 'shopping', name: 'Shopping', emoji: '🛍️', color: '#5E706D', sortOrder: 3 },
    { id: 'bills', name: 'Bills & Utilities', emoji: '⚡', color: '#2F6F68', sortOrder: 4 },
    { id: 'groceries', name: 'Groceries', emoji: '🛒', color: '#1F7A6F', sortOrder: 5 },
    { id: 'entertainment', name: 'Entertainment', emoji: '🎬', color: '#4B6B68', sortOrder: 6 },
    { id: 'health', name: 'Health', emoji: '💊', color: '#6FC2B5', sortOrder: 7 },
    { id: 'travel', name: 'Travel', emoji: '✈️', color: '#39605C', sortOrder: 8 },
    { id: 'income', name: 'Income', emoji: '💼', color: '#0F5C55', sortOrder: 9 },
    { id: 'other', name: 'Other', emoji: '✨', color: '#5E706D', sortOrder: 10 },
  ];
  categories.forEach((c) => {
    docs.set(`users/${UID}/categories/${c.id}`, {
      name: c.name,
      emoji: c.emoji,
      color: c.color,
      isDefault: true,
      sortOrder: c.sortOrder,
    });
  });

  docs.set(`users/${UID}/budgets/${curMonth}`, {
    overall: 3500000,
    byCategory: {
      food: 800000,
      groceries: 1000000,
      transport: 400000,
      shopping: 600000,
      bills: 500000,
    },
  });

  const txs = [
    { id: 'tx_1', amount: 8500000, type: 'income', account: 'bank', categoryId: 'income', merchant: 'Monthly Salary', note: 'Direct credit', date: daysAgo(12), source: 'manual' },
    { id: 'tx_2', amount: 42000, type: 'expense', account: 'bank', categoryId: 'food', merchant: 'Third Wave Coffee & Roastery Lounge', note: 'Iced oat latte', date: daysAgo(0), source: 'ai', mood: 'worth' },
    { id: 'tx_3', amount: 185000, type: 'expense', account: 'bank', categoryId: 'groceries', merchant: 'DMart Superstore', note: 'Milk, eggs, basmati rice', date: daysAgo(1), source: 'receipt', mood: 'need' },
    { id: 'tx_4', amount: 19900, type: 'expense', account: 'bank', categoryId: 'entertainment', merchant: 'Spotify India', note: 'Monthly plan', date: daysAgo(2), source: 'manual', mood: 'worth' },
    { id: 'tx_5', amount: 24000, type: 'expense', account: 'cash', categoryId: 'transport', merchant: 'Metro & Auto Ride', note: 'Station commute', date: daysAgo(2), source: 'manual', mood: 'need' },
    { id: 'tx_6', amount: 200000, type: 'transfer', account: 'bank', categoryId: 'transfer', merchant: 'Bank → Cash', note: 'ATM withdrawal', date: daysAgo(3), source: 'manual' },
    { id: 'tx_7', amount: 64900, type: 'expense', account: 'bank', categoryId: 'food', merchant: 'Swiggy Instamart & Dinner', note: 'Late work dinner', date: daysAgo(4), source: 'ai', mood: 'impulse' },
    { id: 'tx_8', amount: 249900, type: 'expense', account: 'bank', categoryId: 'shopping', merchant: 'Uniqlo Apparel', note: 'Winter jacket', date: daysAgo(6), source: 'manual', mood: 'worth' },
  ];

  let spent = 0;
  let income = 0;
  const byCat = {};
  txs.forEach((tx) => {
    const ts = Timestamp.fromDate(tx.date);
    docs.set(`users/${UID}/transactions/${tx.id}`, {
      ...tx,
      date: ts,
      createdAt: ts,
      updatedAt: ts,
    });
    if (tx.type === 'expense') {
      spent += tx.amount;
      byCat[tx.categoryId] = (byCat[tx.categoryId] || 0) + tx.amount;
    } else if (tx.type === 'income') {
      income += tx.amount;
    }
  });

  docs.set(`users/${UID}/summaries/${curMonth}`, {
    totalSpent: spent,
    totalIncome: income,
    byCategory: byCat,
  });

  docs.set(`users/${UID}/goals/g_1`, {
    name: 'Emergency Reserve Fund',
    emoji: '🛡️',
    target: 30000000,
    saved: 16500000,
    deadline: Timestamp.fromDate(new Date(now.getFullYear() + 1, 5, 1)),
  });
  docs.set(`users/${UID}/goals/g_2`, {
    name: 'Japan Autumn Trip',
    emoji: '🗾',
    target: 18000000,
    saved: 5400000,
    deadline: Timestamp.fromDate(new Date(now.getFullYear() + 1, 9, 15)),
  });

  const dueToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dueSoon = new Date(now.getFullYear(), now.getMonth(), Math.min(28, now.getDate() + 4));
  docs.set(`users/${UID}/recurring/r_1`, {
    name: 'Airtel Broadband Fiber',
    amount: 99900,
    type: 'expense',
    categoryId: 'bills',
    account: 'bank',
    frequency: 'monthly',
    nextDueDate: Timestamp.fromDate(dueToday),
    active: true,
  });
  docs.set(`users/${UID}/recurring/r_2`, {
    name: 'Apartment Rent',
    amount: 1400000,
    type: 'expense',
    categoryId: 'bills',
    account: 'bank',
    frequency: 'monthly',
    nextDueDate: Timestamp.fromDate(dueSoon),
    active: true,
  });

  docs.set(`users/${UID}/events/ev_1`, {
    name: 'Eid Celebration',
    date: Timestamp.fromDate(new Date(now.getFullYear(), now.getMonth() + 2, 20)),
    expectedCost: 2500000,
    alreadySaved: 800000,
  });
  docs.set(`users/${UID}/events/ev_2`, {
    name: 'Sister Wedding',
    date: Timestamp.fromDate(new Date(now.getFullYear() + 1, 1, 10)),
    expectedCost: 7500000,
    alreadySaved: 2000000,
  });

  docs.set(`users/${UID}/debts/d_1`, {
    person: 'Aman Sharma',
    amount: 150000,
    direction: 'theyOwe',
    account: 'cash',
    date: Timestamp.fromDate(daysAgo(7)),
    note: 'Shared dinner & cab',
    payments: [{ id: 'p1', amount: 50000, account: 'cash', date: Timestamp.fromDate(daysAgo(2)), note: 'Cash back' }],
    createdAt: Timestamp.fromDate(daysAgo(7)),
  });
  docs.set(`users/${UID}/debts/d_2`, {
    person: 'Priya Verma',
    amount: 80000,
    direction: 'iOwe',
    account: 'bank',
    date: Timestamp.fromDate(daysAgo(5)),
    note: 'Movie tickets',
    payments: [],
    createdAt: Timestamp.fromDate(daysAgo(5)),
  });

  docs.set(`users/${UID}/items/milk_l`, {
    displayName: 'Milk',
    unit: 'L',
    entries: [
      { date: Timestamp.fromDate(setDate(2026, 9, 10)), merchant: 'Mother Dairy', unitPrice: 6400, quantity: 1, transactionId: 'tx_oct' },
      { date: Timestamp.fromDate(setDate(2026, 10, 14)), merchant: 'DMart', unitPrice: 6200, quantity: 0.5, transactionId: 'tx_nov' },
      { date: Timestamp.fromDate(daysAgo(1)), merchant: 'Quick Mart', unitPrice: 6800, quantity: 1, transactionId: 'tx_3' },
    ],
  });
  docs.set(`users/${UID}/items/full_cream_milk_l`, {
    displayName: 'Full Cream Milk',
    unit: 'L',
    entries: [
      { date: Timestamp.fromDate(daysAgo(9)), merchant: 'Amul Parlour', unitPrice: 6600, quantity: 1, transactionId: 'tx_fc' },
    ],
  });
  docs.set(`users/${UID}/items/basmati_rice_kg`, {
    displayName: 'Basmati Rice',
    unit: 'kg',
    entries: [
      { date: Timestamp.fromDate(daysAgo(18)), merchant: 'DMart', unitPrice: 12000, quantity: 5, transactionId: 'tx_r1' },
      { date: Timestamp.fromDate(daysAgo(1)), merchant: 'Blinkit', unitPrice: 11200, quantity: 1, transactionId: 'tx_3' },
    ],
  });

  return docs;
}

const dbDocs = createInitialDb();
const pathListeners = new Map();
let autoIdCounter = 1;

function cloneVal(v) {
  if (v instanceof Timestamp || (v && typeof v.toDate === 'function')) return v;
  if (Array.isArray(v)) return v.map(cloneVal);
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = cloneVal(val);
    return out;
  }
  return v;
}

function applyMerge(target, patch) {
  const next = target ? cloneVal(target) : {};
  for (const [key, val] of Object.entries(patch)) {
    if (val && typeof val === 'object' && INCREMENT_TAG in val) {
      next[key] = (typeof next[key] === 'number' ? next[key] : 0) + val[INCREMENT_TAG];
    } else if (val && typeof val === 'object' && SERVER_TS_TAG in val) {
      next[key] = Timestamp.now();
    } else if (
      val &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      !(val instanceof Timestamp) &&
      typeof val.toDate !== 'function' &&
      next[key] &&
      typeof next[key] === 'object' &&
      !Array.isArray(next[key])
    ) {
      next[key] = applyMerge(next[key], val);
    } else {
      next[key] = cloneVal(val);
    }
  }
  return next;
}

function makeDocSnap(docPath, data) {
  const parts = docPath.split('/');
  const id = parts[parts.length - 1];
  return {
    id,
    ref: { path: docPath, id, type: 'doc' },
    exists: () => data !== undefined,
    data: () => (data !== undefined ? cloneVal(data) : undefined),
    metadata: { hasPendingWrites: false },
  };
}

function evaluateQuery(q) {
  const prefix = `${q.path}/`;
  const depth = q.path.split('/').length + 1;
  let list = [];
  for (const [docPath, data] of dbDocs.entries()) {
    if (docPath.startsWith(prefix) && docPath.split('/').length === depth) {
      list.push(makeDocSnap(docPath, data));
    }
  }

  for (const cond of q.filters) {
    list = list.filter((snap) => {
      const val = snap.data()?.[cond.field];
      const cmpVal = val instanceof Timestamp ? val.toMillis() : val;
      const targetVal = cond.value instanceof Timestamp ? cond.value.toMillis() : cond.value;
      if (cond.op === '==') return cmpVal === targetVal;
      if (cond.op === '>=') return cmpVal >= targetVal;
      if (cond.op === '<=') return cmpVal <= targetVal;
      if (cond.op === '>') return cmpVal > targetVal;
      if (cond.op === '<') return cmpVal < targetVal;
      return true;
    });
  }

  for (let i = q.orders.length - 1; i >= 0; i -= 1) {
    const ord = q.orders[i];
    list.sort((a, b) => {
      const av = a.data()?.[ord.field];
      const bv = b.data()?.[ord.field];
      const ac = av instanceof Timestamp ? av.toMillis() : av ?? '';
      const bc = bv instanceof Timestamp ? bv.toMillis() : bv ?? '';
      if (ac < bc) return ord.dir === 'desc' ? 1 : -1;
      if (ac > bc) return ord.dir === 'desc' ? -1 : 1;
      return 0;
    });
  }

  if (typeof q.limitCount === 'number') {
    list = list.slice(0, q.limitCount);
  }
  return {
    docs: list,
    empty: list.length === 0,
    size: list.length,
    metadata: { hasPendingWrites: false },
    forEach: (fn) => list.forEach(fn),
  };
}

function notifyAllListeners() {
  for (const { target, cb } of pathListeners.values()) {
    if (target.type === 'doc') {
      cb(makeDocSnap(target.path, dbDocs.get(target.path)));
    } else {
      cb(evaluateQuery(target));
    }
  }
}

export function initializeFirestore() {
  return { type: 'firestore' };
}

export function getFirestore() {
  return { type: 'firestore' };
}

export function collection(_fs, ...segments) {
  return { type: 'collection', path: segments.join('/'), filters: [], orders: [] };
}

export function doc(parent, ...segments) {
  if (parent && parent.type === 'collection') {
    const id = segments[0] || `auto_${autoIdCounter++}`;
    return { type: 'doc', path: `${parent.path}/${id}`, id };
  }
  const full = segments.join('/');
  const parts = full.split('/');
  return { type: 'doc', path: full, id: parts[parts.length - 1] };
}

export function where(field, op, value) {
  return { kind: 'where', field, op, value };
}

export function orderBy(field, dir = 'asc') {
  return { kind: 'orderBy', field, dir };
}

export function limit(count) {
  return { kind: 'limit', count };
}

export function startAfter(cursor) {
  return { kind: 'startAfter', cursor };
}

export function query(base, ...constraints) {
  const next = {
    type: 'query',
    path: base.path,
    filters: [...(base.filters || [])],
    orders: [...(base.orders || [])],
    limitCount: base.limitCount,
  };
  for (const c of constraints) {
    if (!c) continue;
    if (c.kind === 'where') next.filters.push(c);
    else if (c.kind === 'orderBy') next.orders.push(c);
    else if (c.kind === 'limit') next.limitCount = c.count;
  }
  return next;
}

export async function getDoc(ref) {
  return makeDocSnap(ref.path, dbDocs.get(ref.path));
}

export async function getDocs(q) {
  return evaluateQuery(q);
}

export async function setDoc(ref, data, opts) {
  const prev = dbDocs.get(ref.path);
  dbDocs.set(ref.path, opts?.merge ? applyMerge(prev, data) : applyMerge(undefined, data));
  notifyAllListeners();
}

export async function updateDoc(ref, patch) {
  const prev = dbDocs.get(ref.path);
  dbDocs.set(ref.path, applyMerge(prev, patch));
  notifyAllListeners();
}

export async function deleteDoc(ref) {
  dbDocs.delete(ref.path);
  notifyAllListeners();
}

export function writeBatch() {
  const ops = [];
  return {
    set: (ref, data, opts) => ops.push({ op: 'set', ref, data, opts }),
    update: (ref, patch) => ops.push({ op: 'update', ref, patch }),
    delete: (ref) => ops.push({ op: 'delete', ref }),
    commit: async () => {
      for (const item of ops) {
        if (item.op === 'set') {
          const prev = dbDocs.get(item.ref.path);
          dbDocs.set(item.ref.path, item.opts?.merge ? applyMerge(prev, item.data) : applyMerge(undefined, item.data));
        } else if (item.op === 'update') {
          dbDocs.set(item.ref.path, applyMerge(dbDocs.get(item.ref.path), item.patch));
        } else if (item.op === 'delete') {
          dbDocs.delete(item.ref.path);
        }
      }
      notifyAllListeners();
    },
  };
}

let listenerSeq = 1;
export function onSnapshot(target, optionsOrNext, maybeNext) {
  let onNext = null;
  if (typeof optionsOrNext === 'function') {
    onNext = optionsOrNext;
  } else if (optionsOrNext && typeof optionsOrNext.next === 'function') {
    onNext = optionsOrNext.next.bind(optionsOrNext);
  } else if (typeof maybeNext === 'function') {
    onNext = maybeNext;
  } else if (maybeNext && typeof maybeNext.next === 'function') {
    onNext = maybeNext.next.bind(maybeNext);
  }

  if (typeof onNext !== 'function') {
    return () => {};
  }

  const key = listenerSeq++;
  pathListeners.set(key, { target, cb: onNext });
  setTimeout(() => {
    if (!pathListeners.has(key)) return;
    if (target.type === 'doc') {
      onNext(makeDocSnap(target.path, dbDocs.get(target.path)));
    } else {
      onNext(evaluateQuery(target));
    }
  }, 0);
  return () => {
    pathListeners.delete(key);
  };
}
