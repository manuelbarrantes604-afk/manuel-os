/**
 * v32: one-time seed of weekday morning "Book: Mad" agenda items.
 * Writes only manuel-os-seed-book-mad-v1 (flag) and, when adding, manuel-os-agenda-v1.
 * Never touches notebook, story, focus, weight, or other keys.
 */

export const BOOK_MAD_SEED_KEY = 'manuel-os-seed-book-mad-v1';
export const BOOK_MAD_TITLE = 'Book: Mad';
export const BOOK_MAD_START = '2026-12-04';
export const BOOK_MAD_END = '2027-03-31';
export const BOOK_MAD_ID_PREFIX = 'seed-book-mad-';
const CREATED = '2026-12-03T08:00:00.000-05:00';

function addDays(dateKey, n) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

function isWeekday(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
  return dow >= 1 && dow <= 5;
}

export function bookMadItemId(dateKey) {
  return `${BOOK_MAD_ID_PREFIX}${dateKey}`;
}

/** Inclusive Mon–Fri date keys from start through end (YYYY-MM-DD). */
export function bookMadDateKeys(start = BOOK_MAD_START, end = BOOK_MAD_END) {
  const keys = [];
  let key = start;
  while (key <= end) {
    if (isWeekday(key)) keys.push(key);
    key = addDays(key, 1);
  }
  return keys;
}

export function isBookMadSeeded(storage) {
  try {
    return Boolean(storage.getItem(BOOK_MAD_SEED_KEY));
  } catch {
    return false;
  }
}

export function markBookMadSeeded(storage, added) {
  storage.setItem(
    BOOK_MAD_SEED_KEY,
    JSON.stringify({
      v: 1,
      added,
      start: BOOK_MAD_START,
      end: BOOK_MAD_END,
      at: new Date().toISOString(),
    }),
  );
}

/**
 * Build the items to insert, skipping ids already present.
 * Places each item first in that day's morning section when possible.
 */
export function mergeBookMadItems(items) {
  const list = Array.isArray(items) ? items : [];
  const existingIds = new Set(list.map((it) => it.id));
  let nextOrder =
    list.reduce((m, it) => (typeof it.order === 'number' && Number.isFinite(it.order) ? Math.max(m, it.order) : m), -1) +
    1;

  const created = [];
  for (const due of bookMadDateKeys()) {
    const id = bookMadItemId(due);
    if (existingIds.has(id)) continue;
    const morningOrders = list
      .filter((it) => it.due === due && it.period === 'morning' && typeof it.order === 'number')
      .map((it) => it.order);
    const order = morningOrders.length ? Math.min(...morningOrders) - 1 : nextOrder++;
    created.push({
      id,
      title: BOOK_MAD_TITLE,
      due,
      month: null,
      period: 'morning',
      done: false,
      doneAt: null,
      createdAt: CREATED,
      order,
    });
  }
  return { items: created.length ? [...list, ...created] : list, added: created.length };
}

/**
 * Idempotent one-shot seed. If the flag is already set, items are returned unchanged
 * so per-day deletes stick. storage must be a localStorage-like object.
 */
export function applyBookMadSeed(items, storage, persistAgenda) {
  if (isBookMadSeeded(storage)) {
    return { items, added: 0, already: true };
  }
  const merged = mergeBookMadItems(items);
  if (merged.added > 0 && typeof persistAgenda === 'function') {
    try {
      persistAgenda(merged.items);
    } catch {
      return { items, added: 0, already: false };
    }
  }
  try {
    markBookMadSeeded(storage, merged.added);
  } catch {
    /* flag write failed: merge is still idempotent by id on the next pass */
  }
  return { ...merged, already: false };
}
