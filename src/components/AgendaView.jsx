import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import FocusMode from './FocusMode';
import { StoryChip, TodayStoryCard } from './StoryView';
import { loadFocus, saveFocus } from '../lib/focusStore';
import { formatAgendaDayParts, rollingStrip } from '../lib/time';
import { addDays, byOrder, monthLabel } from '../hooks/useAgenda';
import {
  PERIODS,
  iconForTitle,
  inferPeriod,
  monthAbbrev,
} from '../lib/tiimoIcons';

const SpeechRecognitionAPI =
  typeof window !== 'undefined'
    ? window.SpeechRecognition || window.webkitSpeechRecognition
    : null;

const UNDO_LIMIT = 20;
const TOAST_MS = 4500;
const MONTH_NAMES_SHORT = [
  '',
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function weekRangePretty(weekDays) {
  if (!weekDays?.length) return '';
  const first = weekDays[0].key;
  const last = weekDays[6].key;
  const [, m1, d1] = first.split('-').map(Number);
  const [, m2, d2] = last.split('-').map(Number);
  if (m1 === m2) return `${MONTH_NAMES_SHORT[m1]} ${d1}–${d2}`;
  return `${MONTH_NAMES_SHORT[m1]} ${d1}–${MONTH_NAMES_SHORT[m2]} ${d2}`;
}

function daysInMonth(year, month /* 1-12 */) {
  return new Date(Date.UTC(year, month, 0, 12)).getUTCDate();
}

function monthGrid(ym) {
  const [y, m] = ym.split('-').map(Number);
  const dim = daysInMonth(y, m);
  const firstKey = `${ym}-01`;
  const lead = (() => {
    const [fy, fm, fd] = firstKey.split('-').map(Number);
    const noon = new Date(Date.UTC(fy, fm - 1, fd, 12));
    const dow = noon.getUTCDay();
    return dow === 0 ? 6 : dow - 1;
  })();
  const cells = [];
  for (let i = lead; i > 0; i -= 1) {
    const key = addDays(firstKey, -i);
    cells.push({ key, inMonth: false, dayNum: Number(key.slice(8)) });
  }
  for (let d = 1; d <= dim; d += 1) {
    const key = `${ym}-${String(d).padStart(2, '0')}`;
    cells.push({ key, inMonth: true, dayNum: d });
  }
  while (cells.length % 7 !== 0) {
    const last = cells[cells.length - 1].key;
    const key = addDays(last, 1);
    cells.push({ key, inMonth: false, dayNum: Number(key.slice(8)) });
  }
  return { cells, ym };
}

function useFinePointer() {
  const [fine, setFine] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(pointer: fine)');
    const sync = () => setFine(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);
  return fine;
}

function PastelIcon({ title, size = 40 }) {
  const { emoji, bg } = iconForTitle(title);
  return (
    <span
      className="tiimo-icon"
      style={{ background: bg, width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden="true"
    >
      {emoji}
    </span>
  );
}

function NoteRow({ item, onToggle, onOpen, moving, canDrag, reorder, quick }) {
  const expanded = Boolean(quick && quick.expandedId === item.id);
  const longTimer = useRef(null);
  const longFired = useRef(false);
  const pressOrigin = useRef(null);

  const clearLongPress = () => {
    if (longTimer.current) {
      clearTimeout(longTimer.current);
      longTimer.current = null;
    }
    pressOrigin.current = null;
  };

  const openEdit = (e) => {
    e?.stopPropagation?.();
    clearLongPress();
    onOpen(item);
  };

  useEffect(() => () => clearLongPress(), []);

  if (reorder) {
    return (
      <li className={`tiimo-task reordering ${item.done ? 'done' : ''}`}>
        <div className="tiimo-task-main static" aria-hidden="false">
          <PastelIcon title={item.title} />
          <span className="tiimo-task-copy">
            <strong className="tiimo-task-title">{item.title}</strong>
          </span>
        </div>
        <div className="tiimo-order-btns" role="group" aria-label={`Reorder ${item.title}`}>
          <button
            type="button"
            className="tiimo-order-btn up"
            aria-label={`Move ${item.title} up`}
            disabled={reorder.isFirst}
            onClick={(e) => {
              e.stopPropagation();
              reorder.onUp(item.id);
            }}
          >
            <span aria-hidden="true">▲</span>
          </button>
          <button
            type="button"
            className="tiimo-order-btn down"
            aria-label={`Move ${item.title} down`}
            disabled={reorder.isLast}
            onClick={(e) => {
              e.stopPropagation();
              reorder.onDown(item.id);
            }}
          >
            <span aria-hidden="true">▼</span>
          </button>
        </div>
      </li>
    );
  }

  return (
    <li
      className={`tiimo-task ${item.done ? 'done' : ''} ${moving ? 'moving' : ''} ${expanded ? 'expanded' : ''}`}
      data-task-id={item.id}
      draggable={canDrag}
      onDragStart={
        canDrag
          ? (e) => {
              e.dataTransfer.setData('text/plain', item.id);
              e.dataTransfer.effectAllowed = 'move';
            }
          : undefined
      }
    >
      <button
        type="button"
        className="tiimo-task-main"
        aria-label={quick ? `${item.title} — show actions` : `Edit note: ${item.title}`}
        onClick={(e) => {
          e.stopPropagation();
          if (longFired.current) {
            longFired.current = false;
            return;
          }
          if (quick) quick.onExpand(expanded ? null : item.id);
          else onOpen(item);
        }}
        aria-expanded={quick ? expanded : undefined}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          longFired.current = false;
          clearLongPress();
          pressOrigin.current = { x: e.clientX, y: e.clientY };
          longTimer.current = setTimeout(() => {
            longFired.current = true;
            pressOrigin.current = null;
            onOpen(item);
          }, 480);
        }}
        onPointerMove={(e) => {
          const o = pressOrigin.current;
          if (!o || !longTimer.current) return;
          const dx = Math.abs(e.clientX - o.x);
          const dy = Math.abs(e.clientY - o.y);
          if (dx > 10 || dy > 10) clearLongPress();
        }}
        onPointerUp={clearLongPress}
        onPointerLeave={clearLongPress}
        onPointerCancel={clearLongPress}
        onContextMenu={(e) => {
          e.preventDefault();
          openEdit(e);
        }}
      >
        <PastelIcon title={item.title} />
        <span className="tiimo-task-copy">
          <strong className="tiimo-task-title">{item.title}</strong>
        </span>
      </button>
      {quick ? null : (
      <button
        type="button"
        className="tiimo-edit-btn"
        aria-label={`Edit ${item.title}`}
        title="Edit"
        onClick={openEdit}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span className="tiimo-edit-glyph" aria-hidden="true">
          ✎
        </span>
        <span className="tiimo-edit-label">Edit</span>
      </button>
      )}
      <button
        type="button"
        className="tiimo-check"
        aria-label={item.done ? 'Mark open' : 'Mark done'}
        aria-pressed={item.done}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          onToggle(item.id);
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          clearLongPress();
        }}
      >
        {item.done ? '✓' : ''}
      </button>
      {expanded ? (
        <div className="tiimo-quick" role="group" aria-label={`Actions for ${item.title}`}>
          <button type="button" className="tq-btn" aria-label="Delete" onClick={() => quick.onTrash(item)}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 7h14M9 7V5h6v2M7 7l1 12h8l1-12M10 11v5M14 11v5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span>Delete</span>
          </button>
          <button type="button" className="tq-btn" aria-label="Edit" onClick={() => quick.onEdit(item)}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>
            <span>Edit</span>
          </button>
          <button type="button" className="tq-btn" aria-label="Move to another day" onClick={() => quick.onMove(item)}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M4 10h16M8 3.5v3M16 3.5v3M10 14.5h4m-2-2l2 2-2 2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span>Move</span>
          </button>
          <button type="button" className="tq-btn focus" aria-label="Focus" onClick={() => quick.onFocus(item)}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.7" /><circle cx="12" cy="12" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>
            <span>Focus</span>
          </button>
        </div>
      ) : null}
    </li>
  );
}

function PeriodGroup({
  period,
  items,
  open,
  onToggleOpen,
  onAdd,
  onToggle,
  onOpen,
  movingId,
  canDrag,
  reordering,
  onStartReorder,
  onEndReorder,
  onMoveItem,
  quick,
}) {
  const count = items.length;
  const meta = PERIODS.find((p) => p.id === period) || PERIODS[1];
  const niceLabel = meta.label.charAt(0) + meta.label.slice(1).toLowerCase();
  return (
    <section
      className={`tiimo-period ${open ? 'open' : 'closed'} ${reordering ? 'reordering' : ''}`}
    >
      <div className="tiimo-period-head">
        <button
          type="button"
          className="tiimo-period-toggle"
          onClick={(e) => {
            e.stopPropagation();
            onToggleOpen();
          }}
          aria-expanded={open}
        >
          <span className="tiimo-period-glyph" aria-hidden="true">
            {meta.icon}
          </span>
          <span className="tiimo-period-label">
            {meta.label} ({count})
          </span>
          <span className="tiimo-period-chevron" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
        </button>
        {reordering ? (
          <button
            type="button"
            className="tiimo-reorder-done"
            onClick={(e) => {
              e.stopPropagation();
              onEndReorder();
            }}
          >
            Done
          </button>
        ) : (
          <>
            <button
              type="button"
              className="tiimo-reorder-toggle"
              aria-label={`Reorder ${niceLabel}`}
              title={`Reorder ${niceLabel}`}
              disabled={count < 2}
              onClick={(e) => {
                e.stopPropagation();
                onStartReorder();
              }}
            >
              <span aria-hidden="true">⇅</span>
            </button>
            <button
              type="button"
              className="tiimo-period-add"
              aria-label={`Add to ${meta.label.toLowerCase()}`}
              onClick={onAdd}
            >
              +
            </button>
          </>
        )}
      </div>
      {open ? (
        <div className="tiimo-period-body">
          {items.length === 0 ? (
            <p className="tiimo-period-empty">Nothing here</p>
          ) : (
            <ul className="tiimo-task-list">
              {items.map((it, idx) => (
                <NoteRow
                  key={it.id}
                  item={it}
                  onToggle={onToggle}
                  onOpen={onOpen}
                  moving={movingId === it.id}
                  quick={reordering ? null : quick}
                  canDrag={canDrag && !reordering}
                  reorder={
                    reordering
                      ? {
                          isFirst: idx === 0,
                          isLast: idx === items.length - 1,
                          onUp: (id) => onMoveItem(id, -1),
                          onDown: (id) => onMoveItem(id, 1),
                        }
                      : null
                  }
                />
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}

function MicButton({ listening, onToggle, supported }) {
  if (!supported) return null;
  return (
    <button
      type="button"
      className={`note-mic ${listening ? 'listening' : ''}`}
      onClick={onToggle}
      aria-label={listening ? 'Stop listening' : 'Dictate'}
      aria-pressed={listening}
      title={listening ? 'Listening…' : 'Dictate'}
    >
      {listening ? '●' : '🎤'}
    </button>
  );
}

const STRIP_PAST_DAYS = 45;
const STRIP_FUTURE_DAYS = 180;
const STRIP_EXTEND_BY = 30;

function daysBetween(fromKey, toKey) {
  const [y1, m1, d1] = fromKey.split('-').map(Number);
  const [y2, m2, d2] = toKey.split('-').map(Number);
  const a = Date.UTC(y1, m1 - 1, d1, 12);
  const b = Date.UTC(y2, m2 - 1, d2, 12);
  return Math.round((b - a) / 86400000);
}

function stripDays(startKey, endKey, todayKey) {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const days = [];
  let key = startKey;
  let guard = 0;
  while (key <= endKey && guard < 800) {
    const [y, m, d] = key.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 12));
    days.push({
      key,
      dow: names[dt.getUTCDay()],
      today: key === todayKey,
      past: key < todayKey,
    });
    key = addDays(key, 1);
    guard += 1;
  }
  return days;
}

function dayOffsetLeft(scroller, dayEl) {
  return dayEl.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft;
}

function DayStrip({
  days,
  rangeStart,
  selectedDay,
  todayKey,
  itemsForDate,
  onSelectDay,
  onDropDay,
  emphasize,
  scrollRequest,
  onVisibleStart,
  onNearStart,
  onNearEnd,
}) {
  const [dragOver, setDragOver] = useState(null);
  const scrollerRef = useRef(null);
  const prevRangeStart = useRef(rangeStart);
  const scrollRaf = useRef(0);
  const extending = useRef(false);
  const didInit = useRef(false);
  const suppressClick = useRef(false);

  const scrollDayToLeft = (key, behavior = 'auto') => {
    const el = scrollerRef.current;
    if (!el || !key) return;
    const dayEl = el.querySelector(`[data-day="${key}"]`);
    if (!dayEl) return;
    const left = Math.max(0, dayOffsetLeft(el, dayEl));
    if (behavior === 'smooth') el.scrollTo({ left, behavior: 'smooth' });
    else el.scrollLeft = left;
  };

  const leftmostKey = () => {
    const el = scrollerRef.current;
    if (!el) return null;
    const nodes = [...el.querySelectorAll('[data-day]')];
    if (!nodes.length) return null;
    const left = el.scrollLeft;
    let best = nodes[0];
    let bestDist = Infinity;
    for (const node of nodes) {
      const dist = Math.abs(dayOffsetLeft(el, node) - left);
      if (dist < bestDist) {
        bestDist = dist;
        best = node;
      }
    }
    return best.getAttribute('data-day');
  };

  // Keep the same days under the finger when older days are prepended.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    const prev = prevRangeStart.current;
    prevRangeStart.current = rangeStart;
    if (!el || !prev || rangeStart >= prev) return;
    const added = daysBetween(rangeStart, prev);
    const sample = el.querySelector('[data-day]');
    if (!sample || added <= 0) return;
    const gap = 4;
    const step = sample.getBoundingClientRect().width + gap;
    el.scrollLeft += added * step;
  }, [rangeStart, days.length]);

  // Open / Today / week arrows / month pick: put the requested day on the left.
  useLayoutEffect(() => {
    if (!scrollRequest?.key) return;
    const behavior = didInit.current ? scrollRequest.behavior || 'smooth' : 'auto';
    didInit.current = true;
    scrollDayToLeft(scrollRequest.key, behavior);
    const id = requestAnimationFrame(() => scrollDayToLeft(scrollRequest.key, behavior === 'smooth' ? 'smooth' : 'auto'));
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRequest?.nonce]);

  useEffect(() => () => {
    if (scrollRaf.current) cancelAnimationFrame(scrollRaf.current);
  }, []);


  // v34: a finger swipe follows the finger, then settles exactly one day
  // from where the gesture started. Week arrows still jump seven days.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;

    let startX = 0;
    let startY = 0;
    let startScroll = 0;
    let startIndex = 0;
    let tracking = false;
    let horizontal = false;

    const nodes = () => [...el.querySelectorAll('[data-day]')];
    const nearestIndex = () => {
      const list = nodes();
      if (!list.length) return 0;
      const left = el.scrollLeft;
      let best = 0;
      let bestDist = Infinity;
      list.forEach((node, i) => {
        const dist = Math.abs(dayOffsetLeft(el, node) - left);
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
        }
      });
      return best;
    };
    const scrollToIndex = (index, behavior) => {
      const list = nodes();
      if (!list.length) return;
      const clamped = Math.max(0, Math.min(list.length - 1, index));
      const left = Math.max(0, dayOffsetLeft(el, list[clamped]));
      if (behavior === 'smooth') el.scrollTo({ left, behavior: 'smooth' });
      else el.scrollLeft = left;
    };

    const onStart = (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      startX = t.clientX;
      startY = t.clientY;
      startScroll = el.scrollLeft;
      startIndex = nearestIndex();
      tracking = true;
      horizontal = false;
      suppressClick.current = false;
    };
    const onMove = (e) => {
      if (!tracking || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (!horizontal) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dx) <= Math.abs(dy) * 1.1) {
          tracking = false;
          return;
        }
        horizontal = true;
      }
      if (e.cancelable) e.preventDefault();
      el.scrollLeft = startScroll - dx;
    };
    const onEnd = (e) => {
      if (!tracking) return;
      const wasHorizontal = horizontal;
      tracking = false;
      horizontal = false;
      if (!wasHorizontal) return;
      const t = e.changedTouches && e.changedTouches[0];
      const dx = t ? t.clientX - startX : 0;
      let target = startIndex;
      if (dx <= -28) target = startIndex + 1;
      else if (dx >= 28) target = startIndex - 1;
      if (Math.abs(dx) > 8) suppressClick.current = true;
      scrollToIndex(target, 'smooth');
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  const onScroll = () => {
    if (scrollRaf.current) cancelAnimationFrame(scrollRaf.current);
    scrollRaf.current = requestAnimationFrame(() => {
      const el = scrollerRef.current;
      if (!el) return;
      const key = leftmostKey();
      if (key) onVisibleStart?.(key);
      const sample = el.querySelector('[data-day]');
      const step = sample ? sample.getBoundingClientRect().width + 4 : 48;
      if (el.scrollLeft < step * 6 && !extending.current) {
        extending.current = true;
        onNearStart?.();
        setTimeout(() => {
          extending.current = false;
        }, 250);
      } else if (el.scrollWidth - el.clientWidth - el.scrollLeft < step * 6 && !extending.current) {
        extending.current = true;
        onNearEnd?.();
        setTimeout(() => {
          extending.current = false;
        }, 250);
      }
    });
  };

  return (
    <div
      ref={scrollerRef}
      className={`tiimo-week-strip v25 v33 ${emphasize ? 'move-ready' : ''}`}
      role="tablist"
      aria-label={emphasize ? 'Pick a day to move' : 'Days'}
      onScroll={onScroll}
      onClickCapture={(e) => {
        if (!suppressClick.current) return;
        suppressClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {days.map((d) => {
        const active = d.key === selectedDay;
        const n = (itemsForDate(d.key) || []).filter((i) => !i.done).length;
        const letter = d.dow.charAt(0);
        const dropLit = dragOver === d.key;
        return (
          <button
            key={d.key}
            type="button"
            role="tab"
            data-day={d.key}
            aria-selected={active}
            className={`tiimo-week-day ${active ? 'active' : ''} ${d.key === todayKey ? 'is-today' : ''} ${d.key < todayKey ? 'past' : ''} ${dropLit ? 'drop-lit' : ''}`}
            aria-label={`${d.dow} ${Number(d.key.slice(5, 7))}/${Number(d.key.slice(8))}${d.key === todayKey ? ', today' : ''}${n ? `, ${n} open` : ''}`}
            onClick={() => onSelectDay(d.key)}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setDragOver(d.key);
            }}
            onDragLeave={() => setDragOver((cur) => (cur === d.key ? null : cur))}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(null);
              const id = e.dataTransfer.getData('text/plain');
              if (id) onDropDay(id, d.key);
            }}
          >
            <span className="tiimo-week-letter">{d.key === todayKey ? 'Today' : active ? d.dow : letter}</span>
            <span className="tiimo-week-num">{Number(d.key.slice(8))}</span>
            {active || n > 0 ? (
              <span
                className={`tiimo-week-dot ${active ? 'on' : ''}`}
                aria-hidden="true"
              />
            ) : (
              <span className="tiimo-week-dot spacer" aria-hidden="true" />
            )}
          </button>
        );
      })}
    </div>
  );
}

function NoteSheet({
  item,
  draft,
  setDraft,
  period,
  setPeriod,
  onClose,
  onSave,
  onMove,
  onRemove,
  todayKey,
  orderInfo,
  onShift,
}) {
  const inputRef = useRef(null);

  useEffect(() => {
    if (!item) return undefined;
    const t = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select?.();
    });
    return () => cancelAnimationFrame(t);
  }, [item?.id]);

  useEffect(() => {
    if (!item) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, onClose]);

  if (!item) return null;

  const parts = formatAgendaDayParts(item.due || todayKey);
  const label = item.due === todayKey ? 'Today' : parts.weekday;

  const commitAndClose = () => {
    onSave(draft, period);
    onClose();
  };

  const node = (
    <div className="note-sheet-root" role="presentation">
      <button
        type="button"
        className="note-sheet-backdrop"
        aria-label="Close note"
        onClick={commitAndClose}
      />
      <div className="note-sheet" role="dialog" aria-modal="true" aria-label="Note">
        <div className="note-sheet-handle" aria-hidden="true" />
        <textarea
          ref={inputRef}
          className="note-sheet-edit"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={3}
          aria-label="Note text"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              commitAndClose();
            }
          }}
        />
        <div className="tiimo-period-pills" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`tiimo-period-pill ${period === p.id ? 'active' : ''}`}
              onClick={() => setPeriod(p.id)}
            >
              {p.label.charAt(0) + p.label.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
        <div className="note-sheet-order" role="group" aria-label="Order in section">
          <button
            type="button"
            className="note-sheet-btn order"
            disabled={!orderInfo?.canUp || period !== orderInfo?.period}
            onClick={() => onShift(-1)}
          >
            <span aria-hidden="true">▲</span> Move up
          </button>
          <button
            type="button"
            className="note-sheet-btn order"
            disabled={!orderInfo?.canDown || period !== orderInfo?.period}
            onClick={() => onShift(1)}
          >
            <span aria-hidden="true">▼</span> Move down
          </button>
        </div>
        <div className="note-sheet-actions">
          <button
            type="button"
            className="note-sheet-btn move"
            onClick={() => {
              onSave(draft, period);
              onMove();
            }}
          >
            Move
          </button>
          <button type="button" className="note-sheet-btn danger" onClick={onRemove}>
            Remove
          </button>
          <button type="button" className="note-sheet-btn done" onClick={commitAndClose}>
            Done
          </button>
        </div>
        <p className="note-sheet-meta">
          {label} · {parts.date}
        </p>
      </div>
    </div>
  );

  return createPortal(node, document.body);
}

function UndoToast({ toast, onUndo, onDismiss }) {
  if (!toast) return null;
  const node = (
    <div className="notes-toast" role="status" aria-live="polite">
      <span>{toast.message}</span>
      {toast.canUndo ? (
        <button type="button" className="notes-toast-undo" onClick={onUndo}>
          Undo
        </button>
      ) : null}
      <button
        type="button"
        className="notes-toast-dismiss"
        aria-label="Dismiss"
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
  return createPortal(node, document.body);
}

function ComposerModal({
  open,
  title,
  setTitle,
  period,
  setPeriod,
  onSubmit,
  onClose,
  listening,
  onMic,
  speechSupported,
}) {
  const inputRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const t = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(t);
  }, [open]);

  if (!open) return null;

  const node = (
    <div className="note-sheet-root" role="presentation">
      <button
        type="button"
        className="note-sheet-backdrop"
        aria-label="Close composer"
        onClick={onClose}
      />
      <div className="note-sheet tiimo-composer-sheet" role="dialog" aria-modal="true" aria-label="Add note">
        <div className="note-sheet-handle" aria-hidden="true" />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <input
            ref={inputRef}
            className="notes-input"
            type="text"
            placeholder="Write a note…"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="New note"
            autoComplete="off"
          />
          <div className="tiimo-period-pills" role="group" aria-label="Period">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`tiimo-period-pill ${period === p.id ? 'active' : ''}`}
                onClick={() => setPeriod(p.id)}
              >
                {p.icon} {p.label.charAt(0) + p.label.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
          <div className="notes-composer-actions">
            <MicButton supported={speechSupported} listening={listening} onToggle={onMic} />
            <button type="button" className="note-sheet-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="note-sheet-btn done">
              Add
            </button>
          </div>
        </form>
      </div>
    </div>
  );
  return createPortal(node, document.body);
}

export default function AgendaView({
  todayKey,
  overdue,
  counts,
  itemsForDate,
  itemsForWeekDay,
  add,
  toggle,
  remove,
  restore,
  getItem,
  rename,
  setDue,
  setPeriod,
  setOrders,
  focusComposer,
  story,
  onOpenStory,
}) {
  const [mode, setMode] = useState('day');
  const [selectedDay, setSelectedDay] = useState(todayKey);
  const [anchorKey, setAnchorKey] = useState(todayKey);
  const [stripStart, setStripStart] = useState(todayKey);
  const [rangeStart, setRangeStart] = useState(() => addDays(todayKey, -STRIP_PAST_DAYS));
  const [rangeEnd, setRangeEnd] = useState(() => addDays(todayKey, STRIP_FUTURE_DAYS));
  const [headerDay, setHeaderDay] = useState(todayKey);
  const [scrollRequest, setScrollRequest] = useState(() => ({
    key: todayKey,
    behavior: 'auto',
    nonce: 1,
  }));
  const stripStartRef = useRef(todayKey);
  const rangeStartRef = useRef(addDays(todayKey, -STRIP_PAST_DAYS));
  const rangeEndRef = useRef(addDays(todayKey, STRIP_FUTURE_DAYS));
  const [title, setTitle] = useState('');
  const [composePeriod, setComposePeriod] = useState('afternoon');
  const [composerOpen, setComposerOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [movingId, setMovingId] = useState(null);
  const [sheetItem, setSheetItem] = useState(null);
  const [sheetDraft, setSheetDraft] = useState('');
  const [sheetPeriod, setSheetPeriod] = useState('afternoon');
  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const [toast, setToast] = useState(null);
  const [reorderPeriod, setReorderPeriod] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [focusId, setFocusId] = useState(() => loadFocus()?.id || null);
  const focusTimerRef = useRef(loadFocus()?.timer || null);
  const [openPeriods, setOpenPeriods] = useState({
    morning: true,
    afternoon: true,
    evening: true,
  });
  const recognitionRef = useRef(null);
  const toastTimer = useRef(null);
  const cacheRef = useRef(new Map());
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const speechSupported = Boolean(SpeechRecognitionAPI);
  const canDrag = useFinePointer();

  useEffect(() => {
    undoRef.current = undoStack;
  }, [undoStack]);
  useEffect(() => {
    redoRef.current = redoStack;
  }, [redoStack]);

  // v25/v33: today is the leftmost visible day on open; the strip itself is continuous.
  const week = useMemo(() => rollingStrip(stripStart, todayKey), [stripStart, todayKey]);
  const stripDayList = useMemo(
    () => stripDays(rangeStart, rangeEnd, todayKey),
    [rangeStart, rangeEnd, todayKey],
  );
  const monthYm = useMemo(() => anchorKey.slice(0, 7), [anchorKey]);
  const monthTitle = useMemo(() => monthLabel(monthYm), [monthYm]);
  const grid = useMemo(() => monthGrid(monthYm), [monthYm]);

  const remember = (it) => {
    if (it?.id) cacheRef.current.set(it.id, { ...it });
  };
  const lookup = (id) => getItem?.(id) || cacheRef.current.get(id) || null;

  const requestStripScroll = (key, behavior = 'smooth') => {
    setScrollRequest((prev) => ({
      key,
      behavior,
      nonce: (prev?.nonce || 0) + 1,
    }));
  };

  const ensureDayInRange = (key) => {
    if (key < rangeStartRef.current) {
      const next = addDays(key, -7);
      rangeStartRef.current = next;
      setRangeStart(next);
    }
    if (key > rangeEndRef.current) {
      const next = addDays(key, 14);
      rangeEndRef.current = next;
      setRangeEnd(next);
    }
  };

  useEffect(() => {
    setSelectedDay(todayKey);
    setAnchorKey(todayKey);
    setStripStart(todayKey);
    stripStartRef.current = todayKey;
    setHeaderDay(todayKey);
    const start = addDays(todayKey, -STRIP_PAST_DAYS);
    const end = addDays(todayKey, STRIP_FUTURE_DAYS);
    rangeStartRef.current = start;
    rangeEndRef.current = end;
    setRangeStart(start);
    setRangeEnd(end);
    requestStripScroll(todayKey, 'auto');
  }, [todayKey]);

  // If selection jumps to a day that isn't on screen (undo, move), bring it
  // to the left. Do not do this while the user is only scrolling the strip.
  useEffect(() => {
    const left = stripStartRef.current;
    if (selectedDay < left || selectedDay > addDays(left, 6)) {
      ensureDayInRange(selectedDay);
      setStripStart(selectedDay);
      stripStartRef.current = selectedDay;
      setHeaderDay(selectedDay);
      requestStripScroll(selectedDay, 'smooth');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDay]);

  useEffect(() => {
    if (focusComposer) {
      setComposerOpen(true);
      setComposePeriod('afternoon');
    }
  }, [focusComposer]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        /* ignore */
      }
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!sheetItem && !composerOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [sheetItem, composerOpen]);

  const dayItems = useMemo(() => {
    const list = itemsForDate(selectedDay) || [];
    if (selectedDay === todayKey && overdue?.length) {
      const ids = new Set(list.map((i) => i.id));
      const rolled = overdue.filter((i) => !ids.has(i.id));
      return [...rolled, ...list];
    }
    return list;
  }, [itemsForDate, selectedDay, todayKey, overdue]);

  useEffect(() => {
    for (const it of dayItems) remember(it);
  }, [dayItems]);

  const grouped = useMemo(() => {
    const buckets = { morning: [], afternoon: [], evening: [] };
    for (const it of dayItems) {
      const p = inferPeriod(it.title, it.period);
      buckets[p].push(it);
    }
    // v22: user-controlled order within each section (stable sort).
    for (const key of Object.keys(buckets)) buckets[key].sort(byOrder);
    return buckets;
  }, [dayItems]);

  // Leave reorder mode when the day or view changes.
  useEffect(() => {
    setReorderPeriod(null);
  }, [selectedDay, mode]);

  const weekSections = useMemo(() => {
    const strip = rollingStrip(stripStart, todayKey);
    const keys = strip.map((d) => d.key);
    return strip.map((d) => {
      const items = itemsForWeekDay
        ? itemsForWeekDay(d.key, keys)
        : itemsForDate(d.key) || [];
      const dayParts = formatAgendaDayParts(d.key);
      return {
        key: d.key,
        parts: dayParts,
        isToday: d.key === todayKey,
        items,
        openCount: items.filter((i) => !i.done).length,
      };
    });
  }, [stripStart, itemsForWeekDay, itemsForDate, todayKey]);

  useEffect(() => {
    for (const sec of weekSections) {
      for (const it of sec.items) remember(it);
    }
  }, [weekSections]);

  const parts = formatAgendaDayParts(selectedDay);

  const showToast = (message, canUndo = true) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, canUndo });
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  };

  const pushUndo = (entry) => {
    setUndoStack((prev) => {
      const next = [...prev.slice(-(UNDO_LIMIT - 1)), entry];
      undoRef.current = next;
      return next;
    });
    setRedoStack(() => {
      redoRef.current = [];
      return [];
    });
  };

  const applyMove = (id, dayKey, opts = {}) => {
    if (!id || !dayKey) return;
    const current = lookup(id);
    const fromDue = current?.due ?? null;
    if (fromDue === dayKey) {
      setMovingId(null);
      return;
    }
    if (!opts.silent && current) {
      pushUndo({
        type: 'move',
        id,
        fromDue,
        toDue: dayKey,
        item: { ...current },
      });
      showToast('Moved');
    }
    setDue?.(id, dayKey);
    setSelectedDay(dayKey);
    setAnchorKey(dayKey);
    setMovingId(null);
    if (current) remember({ ...current, due: dayKey });
  };

  const doRemove = (item) => {
    if (!item?.id) return;
    remember(item);
    pushUndo({ type: 'delete', item: { ...item } });
    remove(item.id);
    setSheetItem(null);
    setMovingId((m) => (m === item.id ? null : m));
    showToast('Note deleted');
  };

  const doRename = (item, nextTitle, nextPeriod, opts = {}) => {
    const t = String(nextTitle || '').trim();
    if (!item?.id || !t) return false;
    const periodChanged =
      nextPeriod && nextPeriod !== inferPeriod(item.title, item.period);
    const titleChanged = t !== item.title;
    if (!titleChanged && !periodChanged) return false;
    if (!opts.silent) {
      pushUndo({
        type: 'rename',
        id: item.id,
        fromTitle: item.title,
        toTitle: t,
        fromPeriod: item.period || inferPeriod(item.title),
        toPeriod: nextPeriod || item.period || 'afternoon',
      });
    }
    if (titleChanged) rename(item.id, t);
    if (nextPeriod) setPeriod?.(item.id, nextPeriod);
    remember({ ...item, title: t, period: nextPeriod || item.period });
    return true;
  };

  /** Move an item one step within its displayed section on the selected day. */
  const shiftInSection = (period, id, dir) => {
    const list = grouped[period] || [];
    const idx = list.findIndex((it) => it.id === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= list.length) return;
    const nextList = list.slice();
    [nextList[idx], nextList[target]] = [nextList[target], nextList[idx]];
    // Reuse the section's existing order values (strictly increasing) so the
    // section's position relative to everything else is untouched.
    const vals = list
      .map((it, i) => (typeof it.order === 'number' && Number.isFinite(it.order) ? it.order : i))
      .sort((a, b) => a - b);
    for (let i = 1; i < vals.length; i += 1) {
      if (vals[i] <= vals[i - 1]) vals[i] = vals[i - 1] + 0.001;
    }
    const from = {};
    const to = {};
    list.forEach((it) => {
      from[it.id] = typeof it.order === 'number' ? it.order : null;
    });
    nextList.forEach((it, i) => {
      to[it.id] = vals[i];
    });
    pushUndo({ type: 'reorder', from, to, day: selectedDay, period });
    setOrders?.(to);
    for (const it of list) {
      const cur = lookup(it.id);
      if (cur) remember({ ...cur, order: to[it.id] });
    }
    showToast(dir < 0 ? 'Moved up' : 'Moved down');
  };

  const applyOrderEntry = (entry, map) => {
    const clean = {};
    for (const [k, v] of Object.entries(map || {})) {
      if (typeof v === 'number') clean[k] = v;
    }
    setOrders?.(clean);
    if (entry.day) {
      setSelectedDay(entry.day);
      setAnchorKey(entry.day);
    }
    if (entry.period) setOpenPeriods((prev) => ({ ...prev, [entry.period]: true }));
  };

  const applyUndoEntry = (entry) => {
    if (!entry) return;
    if (entry.type === 'reorder') {
      applyOrderEntry(entry, entry.from);
      return;
    }
    if (entry.type === 'delete') {
      restore?.(entry.item);
      remember(entry.item);
      if (entry.item?.due) {
        setSelectedDay(entry.item.due);
        setAnchorKey(entry.item.due);
      }
      return;
    }
    if (entry.type === 'move') {
      setDue?.(entry.id, entry.fromDue);
      const cur = lookup(entry.id);
      if (cur) remember({ ...cur, due: entry.fromDue });
      if (entry.fromDue) {
        setSelectedDay(entry.fromDue);
        setAnchorKey(entry.fromDue);
      }
      return;
    }
    if (entry.type === 'rename') {
      rename(entry.id, entry.fromTitle);
      if (entry.fromPeriod) setPeriod?.(entry.id, entry.fromPeriod);
      const cur = lookup(entry.id);
      if (cur) remember({ ...cur, title: entry.fromTitle, period: entry.fromPeriod });
    }
  };

  const applyRedoEntry = (entry) => {
    if (!entry) return;
    if (entry.type === 'reorder') {
      applyOrderEntry(entry, entry.to);
      return;
    }
    if (entry.type === 'delete') {
      remove(entry.item.id);
      return;
    }
    if (entry.type === 'move') {
      setDue?.(entry.id, entry.toDue);
      const cur = lookup(entry.id);
      if (cur) remember({ ...cur, due: entry.toDue });
      if (entry.toDue) {
        setSelectedDay(entry.toDue);
        setAnchorKey(entry.toDue);
      }
      return;
    }
    if (entry.type === 'rename') {
      rename(entry.id, entry.toTitle);
      if (entry.toPeriod) setPeriod?.(entry.id, entry.toPeriod);
      const cur = lookup(entry.id);
      if (cur) remember({ ...cur, title: entry.toTitle, period: entry.toPeriod });
    }
  };

  const undo = () => {
    const stack = undoRef.current;
    const entry = stack[stack.length - 1];
    if (!entry) return;
    const next = stack.slice(0, -1);
    undoRef.current = next;
    setUndoStack(next);
    setRedoStack((r) => {
      const nr = [...r, entry];
      redoRef.current = nr;
      return nr;
    });
    applyUndoEntry(entry);
    showToast('Undone', false);
  };

  const redo = () => {
    const stack = redoRef.current;
    const entry = stack[stack.length - 1];
    if (!entry) return;
    const next = stack.slice(0, -1);
    redoRef.current = next;
    setRedoStack(next);
    setUndoStack((u) => {
      const nu = [...u, entry];
      undoRef.current = nu;
      return nu;
    });
    applyRedoEntry(entry);
    showToast('Redone', false);
  };

  const submit = () => {
    const t = title.trim();
    if (!t) return;
    add(t, selectedDay || todayKey, composePeriod);
    setTitle('');
    setComposerOpen(false);
    setOpenPeriods((prev) => ({ ...prev, [composePeriod]: true }));
  };

  const startMove = (id) => {
    setMovingId(id);
    setSheetItem(null);
    if (mode === 'month') setMode('day');
  };

  const onSelectDay = (dayKey) => {
    if (movingId) {
      applyMove(movingId, dayKey);
      return;
    }
    setSelectedDay(dayKey);
    setAnchorKey(dayKey);
  };

  const openSheet = (item) => {
    if (!item) return;
    remember(item);
    setSheetItem(item);
    setSheetDraft(item.title);
    setSheetPeriod(inferPeriod(item.title, item.period));
    setMovingId(null);
  };

  const openComposerFor = (period) => {
    setComposePeriod(period || 'afternoon');
    setComposerOpen(true);
  };

  const jumpWeek = (delta) => {
    const next = addDays(stripStartRef.current, delta * 7);
    ensureDayInRange(next);
    setStripStart(next);
    stripStartRef.current = next;
    setAnchorKey(next);
    setSelectedDay(next);
    setHeaderDay(next);
    requestStripScroll(next, 'smooth');
  };

  const jumpMonth = (delta) => {
    const [y, m] = monthYm.split('-').map(Number);
    let nm = m + delta;
    let ny = y;
    while (nm < 1) {
      nm += 12;
      ny -= 1;
    }
    while (nm > 12) {
      nm -= 12;
      ny += 1;
    }
    const dim = daysInMonth(ny, nm);
    const dayNum = Math.min(Number(selectedDay.slice(8)) || 1, dim);
    const next = `${ny}-${String(nm).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    setAnchorKey(next);
    setSelectedDay(next);
  };

  const jumpToday = () => {
    setSelectedDay(todayKey);
    setAnchorKey(todayKey);
    setStripStart(todayKey);
    stripStartRef.current = todayKey;
    setHeaderDay(todayKey);
    requestStripScroll(todayKey, 'smooth');
  };

  const toggleMic = () => {
    if (!SpeechRecognitionAPI) return;
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        /* ignore */
      }
      setListening(false);
      return;
    }
    let recognition;
    try {
      recognition = new SpeechRecognitionAPI();
    } catch {
      return;
    }
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0]?.transcript || '')
        .join(' ')
        .trim();
      if (!transcript) return;
      setTitle((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    try {
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  const sheetOrderInfo = (() => {
    if (!sheetItem) return null;
    const live = lookup(sheetItem.id) || sheetItem;
    const p = inferPeriod(live.title, live.period);
    const list = grouped[p] || [];
    const idx = list.findIndex((it) => it.id === sheetItem.id);
    if (idx < 0) return { period: p, canUp: false, canDown: false };
    return { period: p, canUp: idx > 0, canDown: idx < list.length - 1 };
  })();

  const weekNavLabel = weekRangePretty(week);

  // v27: collapse the quick-action row on outside tap, view change, reorder or move.
  useEffect(() => {
    if (!expandedId) return undefined;
    const on = (e) => {
      if (!e.target.closest?.(`[data-task-id="${expandedId}"]`)) setExpandedId(null);
    };
    document.addEventListener('pointerdown', on, true);
    return () => document.removeEventListener('pointerdown', on, true);
  }, [expandedId]);
  useEffect(() => {
    setExpandedId(null);
  }, [selectedDay, mode, reorderPeriod, movingId]);

  const quick = {
    expandedId,
    onExpand: setExpandedId,
    onTrash: (it) => {
      setExpandedId(null);
      doRemove(it);
    },
    onEdit: (it) => {
      setExpandedId(null);
      openSheet(it);
    },
    onMove: (it) => {
      setExpandedId(null);
      startMove(it.id);
    },
    onFocus: (it) => {
      setExpandedId(null);
      remember(it);
      focusTimerRef.current = null;
      saveFocus({ id: it.id, title: it.title, timer: null });
      setFocusId(it.id);
    },
  };
  const focusItem = focusId ? lookup(focusId) || (loadFocus()?.id === focusId ? { id: focusId, title: loadFocus().title, done: false } : null) : null;
  const closeFocus = () => {
    saveFocus(null);
    focusTimerRef.current = null;
    setFocusId(null);
  };

  return (
    <div className="view agenda-view notes-view tiimo-agenda">
      <header className="tiimo-topbar">
        {onOpenStory ? (
          <StoryChip invite={Boolean(story?.invite)} onClick={onOpenStory} />
        ) : (
          <span />
        )}
        <button
          type="button"
          className="tiimo-add-btn"
          aria-label="Add note"
          onClick={() => openComposerFor('afternoon')}
        >
          +
        </button>
      </header>

      <div className="tiimo-day-head">
        <h1 className="tiimo-day-title">{parts.weekday}</h1>
        <button
          type="button"
          className="tiimo-month-link"
          onClick={() => {
            setMode('month');
            setAnchorKey(selectedDay);
          }}
          aria-label="Open month"
        >
          {monthAbbrev(headerDay)} <span aria-hidden="true">›</span>
        </button>
      </div>

      <div className="notes-mode-tabs tabs-3 tiimo-mode-tabs" role="tablist" aria-label="Agenda mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'day'}
          className={`notes-mode-tab ${mode === 'day' ? 'active' : ''}`}
          onClick={() => setMode('day')}
        >
          Day
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'week'}
          className={`notes-mode-tab ${mode === 'week' ? 'active' : ''}`}
          onClick={() => {
            setMode('week');
            setAnchorKey(selectedDay);
          }}
        >
          Week
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'month'}
          className={`notes-mode-tab ${mode === 'month' ? 'active' : ''}`}
          onClick={() => {
            setMode('month');
            setAnchorKey(selectedDay);
          }}
        >
          Month
        </button>
      </div>

      {(mode === 'week' || mode === 'month') && (
        <div className="notes-nav-chrome tiimo-nav-chrome" role="group" aria-label="Navigate">
          <button
            type="button"
            className="notes-nav-btn"
            onClick={() => (mode === 'week' ? jumpWeek(-1) : jumpMonth(-1))}
            aria-label="Previous"
          >
            ‹
          </button>
          <button type="button" className="notes-nav-label" onClick={jumpToday} title="Jump to today">
            {mode === 'week' ? weekNavLabel : monthTitle}
          </button>
          <button
            type="button"
            className="notes-nav-btn"
            onClick={() => (mode === 'week' ? jumpWeek(1) : jumpMonth(1))}
            aria-label="Next"
          >
            ›
          </button>
        </div>
      )}

      {mode === 'day' ? (
        <div className="notes-nav-chrome tiimo-nav-chrome subtle" role="group" aria-label="Week navigate">
          <button type="button" className="notes-nav-btn" onClick={() => jumpWeek(-1)} aria-label="Previous week">
            ‹
          </button>
          <button type="button" className="notes-nav-label" onClick={jumpToday}>
            {weekNavLabel}
          </button>
          <button type="button" className="notes-nav-btn" onClick={() => jumpWeek(1)} aria-label="Next week">
            ›
          </button>
        </div>
      ) : null}

      <div className="notes-undo-bar tiimo-undo-bar" role="group" aria-label="Undo and redo">
        <button
          type="button"
          className={`notes-undo-btn ${undoStack.length ? 'ready' : ''}`}
          disabled={!undoStack.length}
          onClick={undo}
        >
          Undo{undoStack.length ? ` (${undoStack.length})` : ''}
        </button>
        <button
          type="button"
          className={`notes-undo-btn ${redoStack.length ? 'ready' : ''}`}
          disabled={!redoStack.length}
          onClick={redo}
        >
          Redo{redoStack.length ? ` (${redoStack.length})` : ''}
        </button>
      </div>

      {mode !== 'month' ? (
        <DayStrip
          days={stripDayList}
          rangeStart={rangeStart}
          scrollRequest={scrollRequest}
          selectedDay={selectedDay}
          todayKey={todayKey}
          itemsForDate={itemsForDate}
          onSelectDay={(dayKey) => {
            onSelectDay(dayKey);
            setHeaderDay(dayKey);
            if (mode === 'week') setMode('day');
          }}
          onDropDay={(id, dayKey) => applyMove(id, dayKey)}
          emphasize={Boolean(movingId)}
          onVisibleStart={(key) => {
            if (!key || key === stripStartRef.current) return;
            stripStartRef.current = key;
            setStripStart(key);
            setHeaderDay(key);
          }}
          onNearStart={() => {
            const next = addDays(rangeStartRef.current, -STRIP_EXTEND_BY);
            rangeStartRef.current = next;
            setRangeStart(next);
          }}
          onNearEnd={() => {
            const next = addDays(rangeEndRef.current, STRIP_EXTEND_BY);
            rangeEndRef.current = next;
            setRangeEnd(next);
          }}
        />
      ) : null}

      {movingId ? (
        <p className="notes-move-hint soft" role="status">
          Choose a day
        </p>
      ) : null}

      {counts?.overdue ? (
        <p className="tiimo-overdue-hint">{counts.overdue} overdue</p>
      ) : null}

      {mode === 'day' && selectedDay === todayKey && story?.showMorningCard ? (
        <TodayStoryCard entry={story.todayEntry} onDismiss={story.dismissToday} />
      ) : null}

      {mode === 'day' ? (
        <div className="tiimo-periods">
          {PERIODS.map((p) => (
            <PeriodGroup
              key={p.id}
              period={p.id}
              items={grouped[p.id]}
              open={openPeriods[p.id]}
              onToggleOpen={() =>
                setOpenPeriods((prev) => ({ ...prev, [p.id]: !prev[p.id] }))
              }
              onAdd={() => openComposerFor(p.id)}
              onToggle={toggle}
              onOpen={openSheet}
              movingId={movingId}
              canDrag={canDrag}
              reordering={reorderPeriod === p.id}
              onStartReorder={() => {
                setMovingId(null);
                setReorderPeriod(p.id);
                setOpenPeriods((prev) => ({ ...prev, [p.id]: true }));
              }}
              onEndReorder={() => setReorderPeriod(null)}
              onMoveItem={(id, dir) => shiftInSection(p.id, id, dir)}
              quick={quick}
            />
          ))}
        </div>
      ) : null}

      {mode === 'week' ? (
        <section className="notes-week-list" aria-label="Week notes">
          {weekSections.map((sec) => (
            <div
              key={sec.key}
              className={`notes-week-day ${sec.isToday ? 'is-today' : ''} ${selectedDay === sec.key ? 'is-selected' : ''}`}
            >
              <button
                type="button"
                className="notes-week-day-head"
                onClick={() => {
                  onSelectDay(sec.key);
                  setMode('day');
                }}
              >
                <strong>
                  {sec.isToday ? 'Today' : sec.parts.weekday}
                  <span className="notes-week-day-date"> · {sec.parts.date}</span>
                </strong>
                <span className="card-sub">{sec.openCount || '—'}</span>
              </button>
              {sec.items.length === 0 ? (
                <p className="notes-week-empty">—</p>
              ) : (
                <ul className="tiimo-task-list">
                  {sec.items.map((it) => (
                    <NoteRow
                      key={it.id}
                      item={it}
                      onToggle={toggle}
                      onOpen={openSheet}
                      moving={movingId === it.id}
                      quick={quick}
                      canDrag={canDrag}
                    />
                  ))}
                </ul>
              )}
            </div>
          ))}
        </section>
      ) : null}

      {mode === 'month' ? (
        <section className="card notes-month-card" aria-label="Month calendar">
          <div className="notes-month-dows" aria-hidden="true">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="notes-month-grid">
            {grid.cells.map((cell) => {
              const items = itemsForDate(cell.key) || [];
              const open = items.filter((i) => !i.done).length;
              const active = cell.key === selectedDay;
              const isTod = cell.key === todayKey;
              return (
                <button
                  key={cell.key}
                  type="button"
                  className={`notes-month-cell ${cell.inMonth ? '' : 'out'} ${active ? 'active' : ''} ${isTod ? 'is-today' : ''} ${open ? 'has-notes' : ''}`}
                  onClick={() => {
                    if (movingId) {
                      applyMove(movingId, cell.key);
                      setMode('day');
                      return;
                    }
                    setSelectedDay(cell.key);
                    setAnchorKey(cell.key);
                    setStripStart(cell.key);
                    stripStartRef.current = cell.key;
                    setHeaderDay(cell.key);
                    ensureDayInRange(cell.key);
                    requestStripScroll(cell.key, 'smooth');
                    setMode('day');
                  }}
                  aria-label={`${cell.key}${open ? `, ${open} notes` : ''}`}
                >
                  <span className="notes-month-num">{cell.dayNum}</span>
                  {open > 0 ? <span className="notes-month-dot" aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
          <p className="notes-month-hint">Tap a day to open its notes</p>
        </section>
      ) : null}

      <footer className="mos-footer">
        <p>Manuel OS · local · v34</p>
      </footer>

      {focusItem ? (
        <FocusMode
          key={focusItem.id}
          item={focusItem}
          initial={focusTimerRef.current}
          onChange={(t) => {
            focusTimerRef.current = t;
            saveFocus({ id: focusItem.id, title: focusItem.title, timer: t });
          }}
          onExit={closeFocus}
          onDone={() => {
            const cur = lookup(focusItem.id);
            if (cur && !cur.done) toggle(focusItem.id);
            closeFocus();
          }}
        />
      ) : null}

      <NoteSheet
        item={sheetItem}
        draft={sheetDraft}
        setDraft={setSheetDraft}
        period={sheetPeriod}
        setPeriod={setSheetPeriod}
        todayKey={todayKey}
        onClose={() => setSheetItem(null)}
        onSave={(draft, period) => {
          if (sheetItem) doRename(sheetItem, draft, period);
        }}
        onMove={() => {
          if (sheetItem) startMove(sheetItem.id);
        }}
        onRemove={() => {
          if (sheetItem) doRemove(sheetItem);
        }}
        orderInfo={sheetOrderInfo}
        onShift={(dir) => {
          if (sheetItem && sheetOrderInfo) shiftInSection(sheetOrderInfo.period, sheetItem.id, dir);
        }}
      />

      <ComposerModal
        open={composerOpen}
        title={title}
        setTitle={setTitle}
        period={composePeriod}
        setPeriod={setComposePeriod}
        onSubmit={submit}
        onClose={() => setComposerOpen(false)}
        listening={listening}
        onMic={toggleMic}
        speechSupported={speechSupported}
      />

      <UndoToast
        toast={toast}
        onUndo={() => {
          undo();
          setToast(null);
        }}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
}
