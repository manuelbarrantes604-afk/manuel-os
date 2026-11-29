import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MAX_LINES,
  MIN_LINES,
  PLACEHOLDERS,
  blankDraft,
  draftFromEntry,
  emptyLine,
  formatStoryDate,
  isChecked,
  scoreOf,
} from '../lib/storyStore';

function BookIcon({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21.5V5.5z" />
      <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v16h5.5A2.5 2.5 0 0 1 20 21.5V5.5z" />
    </svg>
  );
}

function StarIcon({ filled, size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 2.4l2.72 6.52 7.08.62-5.38 4.62 1.68 6.94L12 17.7l-6.1 3.4 1.68-6.94L2.2 9.54l7.08-.62L12 2.4z"
        fill={filled ? '#ca8a04' : 'none'}
        stroke={filled ? '#ca8a04' : 'currentColor'}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16" />
      <path d="M9 7V5h6v2" />
      <path d="M7 7l1 13h8l1-13" />
    </svg>
  );
}

function WriteScreen({ dateKey, initial, onSave }) {
  const [lines, setLines] = useState(() => (initial?.length ? initial : blankDraft()));

  const setText = (id, text) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, text } : l)));
  };
  const setHard = (id) => {
    setLines((prev) =>
      prev.map((l) => ({ ...l, hard: l.id === id ? !l.hard : false })),
    );
  };
  const removeLine = (id) => {
    setLines((prev) => (prev.length <= MIN_LINES ? prev : prev.filter((l) => l.id !== id)));
  };
  const addLine = () => {
    setLines((prev) => (prev.length >= MAX_LINES ? prev : [...prev, emptyLine()]));
  };

  const canSave = lines.some((l) => l.text.trim());

  return (
    <div className="story-frame">
      <header className="story-head">
        <h1 className="story-title">Tomorrow’s story</h1>
        <p className="story-date">{formatStoryDate(dateKey)}</p>
      </header>
      <p className="story-hint">Write it at ~7:00 pm · bed by 7:30–8</p>
      <div className="line-list">
        {lines.map((line, i) => (
          <div key={line.id} className={`story-line ${line.hard ? 'hard' : ''}`}>
            <div className="story-line-row">
              <textarea
                className="story-input"
                rows={2}
                value={line.text}
                placeholder={PLACEHOLDERS[i] || 'I …'}
                onChange={(e) => setText(line.id, e.target.value)}
                aria-label={`Line ${i + 1}`}
              />
              <div className="story-line-btns">
                <button
                  type="button"
                  className={`story-star-btn ${line.hard ? 'on' : ''}`}
                  aria-pressed={line.hard}
                  aria-label={line.hard ? 'Unmark as the hard thing' : 'Mark as the hard thing'}
                  onClick={() => setHard(line.id)}
                >
                  <StarIcon filled={line.hard} />
                </button>
                {lines.length > MIN_LINES ? (
                  <button
                    type="button"
                    className="story-trash-btn"
                    aria-label={`Delete line ${i + 1}`}
                    onClick={() => removeLine(line.id)}
                  >
                    <TrashIcon />
                  </button>
                ) : null}
              </div>
            </div>
            {line.hard ? (
              <div className="hard-tag">
                <StarIcon filled size={11} />
                The hard thing
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {lines.length < MAX_LINES ? (
        <button type="button" className="story-add-line" onClick={addLine}>
          + Add a line
        </button>
      ) : null}
      <button
        type="button"
        className="save-btn"
        disabled={!canSave}
        onClick={() => canSave && onSave(lines)}
      >
        Save
      </button>
    </div>
  );
}

function CheckScreen({ entry, onToggle, onWriteTomorrow }) {
  const score = scoreOf(entry);
  const lines = (entry?.lines || []).filter((l) => String(l.text || '').trim());

  return (
    <div className="story-frame">
      <header className="story-head">
        <p className="story-kicker">This evening</p>
        <h1 className="story-title">How did today go?</h1>
        <p className="story-date">{formatStoryDate(entry.date)}</p>
      </header>
      <p className="story-hint">Mark each line before you write tomorrow’s.</p>
      <div className="check-list">
        {lines.map((line) => (
          <div
            key={line.id}
            className={`check-row ${line.result === 'yes' ? 'yes' : ''} ${line.result === 'no' ? 'no' : ''} ${line.hard ? 'hard' : ''}`}
          >
            <div className="copy">
              <p>{line.text}</p>
              {line.hard ? (
                <div className="hard-tag">
                  <StarIcon filled size={11} />
                  The hard thing
                </div>
              ) : null}
            </div>
            <div className="check-toggles" role="group" aria-label={line.text}>
              <button
                type="button"
                className={`tog ${line.result === 'yes' ? 'on-yes' : 'idle'}`}
                aria-pressed={line.result === 'yes'}
                aria-label="Came true"
                onClick={() => onToggle(line.id, 'yes')}
              >
                ✓
              </button>
              <button
                type="button"
                className={`tog ${line.result === 'no' ? 'on-no' : 'idle'}`}
                aria-pressed={line.result === 'no'}
                aria-label="Did not come true"
                onClick={() => onToggle(line.id, 'no')}
              >
                ✗
              </button>
            </div>
          </div>
        ))}
      </div>
      {score ? (
        <div className="score-wrap">
          <p className="score">
            {score.yes} of {score.total} came true
          </p>
        </div>
      ) : (
        <div className="score-wrap">
          <p className="score-sub">Tap ✓ or ✗ on each line</p>
        </div>
      )}
      <button type="button" className="cta-btn story-end-btn" onClick={onWriteTomorrow}>
        Write tomorrow’s story →
      </button>
    </div>
  );
}

function HistoryList({ items, onOpen }) {
  if (!items.length) {
    return <p className="story-hint">No past stories yet.</p>;
  }
  return (
    <ul className="story-history-list">
      {items.map((entry) => {
        const score = scoreOf(entry);
        const label = score ? `${score.yes} of ${score.total}` : 'Not checked';
        return (
          <li key={entry.date}>
            <button type="button" className="story-history-item" onClick={() => onOpen(entry)}>
              <strong>{formatStoryDate(entry.date)}</strong>
              <span>{label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function HistoryRead({ entry, onBack }) {
  const score = scoreOf(entry);
  const lines = (entry?.lines || []).filter((l) => String(l.text || '').trim());
  return (
    <div className="story-frame">
      <header className="story-head">
        <h1 className="story-title">{formatStoryDate(entry.date)}</h1>
        <p className="story-date">
          {score ? `${score.yes} of ${score.total} came true` : 'Not checked'}
        </p>
      </header>
      <div className="check-list history-read">
        {lines.map((line) => (
          <div
            key={line.id}
            className={`check-row ${line.result === 'yes' ? 'yes' : ''} ${line.result === 'no' ? 'no' : ''} ${line.hard ? 'hard' : ''}`}
          >
            <div className="copy">
              <p>{line.text}</p>
              {line.hard ? (
                <div className="hard-tag">
                  <StarIcon filled size={11} />
                  The hard thing
                </div>
              ) : null}
            </div>
            <span className="history-mark" aria-hidden="true">
              {line.result === 'yes' ? '✓' : line.result === 'no' ? '✗' : '–'}
            </span>
          </div>
        ))}
      </div>
      <button type="button" className="story-text-btn" onClick={onBack}>
        Back to past stories
      </button>
    </div>
  );
}

export default function StoryView({ story, onClose }) {
  const startCheck = Boolean(story.todayPendingCheck);
  const [mode, setMode] = useState(startCheck ? 'check' : 'write');
  const [historyEntry, setHistoryEntry] = useState(null);

  const writeDraft = useMemo(
    () => draftFromEntry(story.tomorrowEntry),
    [story.tomorrowEntry],
  );

  const title =
    mode === 'history' ? 'Past stories' : mode === 'check' ? 'Today’s story' : 'Tomorrow’s story';

  const backLabel = mode === 'history' ? (startCheck && !isChecked(story.todayEntry) ? 'Today' : 'Story') : 'Agenda';
  const onBack = () => {
    if (mode === 'history') {
      if (historyEntry) {
        setHistoryEntry(null);
        return;
      }
      setMode(story.todayPendingCheck ? 'check' : 'write');
      return;
    }
    onClose();
  };

  return createPortal(
    <div className="story-root" role="dialog" aria-modal="true" aria-label={title}>
      <div className="story-shell">
        <div className="story-topbar">
          <button type="button" className="nf-back" onClick={onBack}>
            <span className="chev" aria-hidden="true">‹</span> {backLabel}
          </button>
          {mode !== 'history' ? (
            <button type="button" className="story-past-btn" onClick={() => { setHistoryEntry(null); setMode('history'); }}>
              Past
            </button>
          ) : (
            <span className="story-book-mark" aria-hidden="true"><BookIcon size={16} /></span>
          )}
        </div>

        {mode === 'check' && story.todayEntry ? (
          <CheckScreen
            entry={story.todayEntry}
            onToggle={(id, result) => story.setLineResult(story.todayKey, id, result)}
            onWriteTomorrow={() => setMode('write')}
          />
        ) : null}

        {mode === 'write' ? (
          <WriteScreen
            key={story.tomorrowKey}
            dateKey={story.tomorrowKey}
            initial={writeDraft}
            onSave={(lines) => {
              if (story.saveEntry(story.tomorrowKey, lines)) onClose();
            }}
          />
        ) : null}

        {mode === 'history' ? (
          historyEntry ? (
            <HistoryRead entry={historyEntry} onBack={() => setHistoryEntry(null)} />
          ) : (
            <div className="story-frame">
              <header className="story-head">
                <h1 className="story-title">Past stories</h1>
                <p className="story-date">Read-only</p>
              </header>
              <HistoryList items={story.history} onOpen={setHistoryEntry} />
            </div>
          )
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

export function StoryChip({ invite, onClick }) {
  return (
    <button
      type="button"
      className={`story-chip ${invite ? 'invite' : ''}`}
      onClick={onClick}
      aria-label={invite ? 'Story, reminder waiting' : 'Story'}
    >
      <span className="book" aria-hidden="true">
        <BookIcon />
      </span>
      Story
      {invite ? <span className="story-dot" aria-hidden="true" /> : null}
    </button>
  );
}

export function TodayStoryCard({ entry, onDismiss }) {
  if (!entry) return null;
  const lines = (entry.lines || []).filter((l) => String(l.text || '').trim());
  if (!lines.length) return null;
  return (
    <article className="today-story" aria-label="Today’s story">
      <div className="ts-top">
        <span className="ts-book" aria-hidden="true">
          <BookIcon size={14} />
        </span>
        <div className="ts-titles">
          <h2 className="ts-title">Today’s story</h2>
          <p className="ts-sub">A 10-second read · then start the day</p>
        </div>
        <button type="button" className="ts-dismiss" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
      <ul className="ts-lines">
        {lines.map((line) => (
          <li key={line.id} className={line.hard ? 'hard' : ''}>
            {line.hard ? (
              <span className="ts-star">
                <StarIcon filled size={11} />
              </span>
            ) : (
              <span className="ts-gap" />
            )}
            {line.text}
          </li>
        ))}
      </ul>
    </article>
  );
}
