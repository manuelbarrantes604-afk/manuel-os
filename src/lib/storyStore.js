/**
 * v31 Reverse journaling — daily "Tomorrow's story".
 * New key only. Never reads or writes any other manuel-os-* key.
 */

export const STORY_KEY = 'manuel-os-story-v1';

export const MIN_LINES = 3;
export const MAX_LINES = 5;

export const PLACEHOLDERS = [
  'I woke at 5:00 and was out by 5:30',
  'I finished ___ before lunch',
  'I was present at dinner, phone away',
  'I was in bed by 8:00, proud of the day',
  'I took a quiet moment for faith today',
];

export function addDays(dateKey, n) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

/** "Mon 11/30" */
export function formatStoryDate(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dow = utc.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' });
  return `${dow} ${m}/${d}`;
}

export function newLineId() {
  return `ln-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyLine() {
  return { id: newLineId(), text: '', hard: false, result: null };
}

export function blankDraft() {
  return Array.from({ length: MIN_LINES }, () => emptyLine());
}

export function hasContent(entry) {
  return Boolean(entry && Array.isArray(entry.lines) && entry.lines.some((l) => String(l.text || '').trim()));
}

export function isChecked(entry) {
  if (!hasContent(entry)) return false;
  if (entry.checkedAt) return true;
  const lines = (entry.lines || []).filter((l) => String(l.text || '').trim());
  return lines.length > 0 && lines.every((l) => l.result === 'yes' || l.result === 'no');
}

export function scoreOf(entry) {
  if (!hasContent(entry)) return null;
  const lines = (entry.lines || []).filter((l) => String(l.text || '').trim());
  if (!lines.length) return null;
  const marked = lines.filter((l) => l.result === 'yes' || l.result === 'no');
  if (marked.length !== lines.length) return null;
  return {
    yes: lines.filter((l) => l.result === 'yes').length,
    total: lines.length,
  };
}

function normalizeLine(raw, i) {
  if (!raw || typeof raw !== 'object') return emptyLine();
  const result = raw.result === 'yes' || raw.result === 'no' ? raw.result : null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `ln-n-${i}-${newLineId()}`,
    text: typeof raw.text === 'string' ? raw.text : '',
    hard: Boolean(raw.hard),
    result,
  };
}

function normalizeEntry(date, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const lines = Array.isArray(raw.lines) ? raw.lines.map(normalizeLine) : [];
  let hardUsed = false;
  const deduped = lines.map((l) => {
    if (l.hard && hardUsed) return { ...l, hard: false };
    if (l.hard) hardUsed = true;
    return l;
  });
  return {
    date,
    lines: deduped,
    savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : null,
    checkedAt: typeof raw.checkedAt === 'number' ? raw.checkedAt : null,
    dismissed: Boolean(raw.dismissed),
  };
}

export function emptyState() {
  return { v: 1, entries: {} };
}

export function normalizeState(raw) {
  const state = emptyState();
  if (!raw || typeof raw !== 'object') return state;
  const src = raw.entries && typeof raw.entries === 'object' ? raw.entries : raw;
  for (const [key, val] of Object.entries(src)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    const entry = normalizeEntry(key, val);
    if (entry) state.entries[key] = entry;
  }
  return state;
}

export function loadStory() {
  try {
    const raw = localStorage.getItem(STORY_KEY);
    if (!raw) return emptyState();
    return normalizeState(JSON.parse(raw));
  } catch {
    return emptyState();
  }
}

export function saveStory(state) {
  try {
    localStorage.setItem(STORY_KEY, JSON.stringify(normalizeState(state)));
    return true;
  } catch {
    return false;
  }
}

export function draftFromEntry(entry) {
  const lines = hasContent(entry)
    ? entry.lines.filter((l) => String(l.text || '').trim()).map((l) => ({
        id: l.id || newLineId(),
        text: l.text,
        hard: Boolean(l.hard),
        result: l.result === 'yes' || l.result === 'no' ? l.result : null,
      }))
    : [];
  while (lines.length < MIN_LINES) lines.push(emptyLine());
  return lines.slice(0, MAX_LINES);
}

/** Amber-dot rule: today's check is pending, or after 7:00 pm tomorrow's story is still unwritten. */
export function needsInvite(state, todayKey, hour) {
  const today = state?.entries?.[todayKey];
  if (hasContent(today) && !isChecked(today)) return true;
  if (Number(hour) >= 19) {
    const tomorrow = state?.entries?.[addDays(todayKey, 1)];
    if (!hasContent(tomorrow)) return true;
  }
  return false;
}
