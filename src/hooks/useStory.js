import { useCallback, useEffect, useMemo, useState } from 'react';
import { getNyParts } from '../lib/time';
import {
  STORY_KEY,
  addDays,
  hasContent,
  isChecked,
  loadStory,
  needsInvite,
  saveStory,
  scoreOf,
} from '../lib/storyStore';

/**
 * Daily reverse-journaling state. Writes only `manuel-os-story-v1`.
 */
export function useStory(todayKey) {
  const [state, setState] = useState(() => loadStory());
  const [hour, setHour] = useState(() => getNyParts().hour);

  useEffect(() => {
    const tick = () => setHour(getNyParts().hour);
    const id = setInterval(tick, 30000);
    const onVis = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', tick);
    };
  }, []);

  // If another tab writes the same key, pick it up. Never touch other keys.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== STORY_KEY) return;
      setState(loadStory());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const commit = useCallback((updater) => {
    setState((prev) => {
      const next = updater(prev);
      saveStory(next);
      return next;
    });
  }, []);

  const tomorrowKey = useMemo(() => addDays(todayKey, 1), [todayKey]);
  const todayEntry = state.entries[todayKey] || null;
  const tomorrowEntry = state.entries[tomorrowKey] || null;

  const saveEntry = useCallback((dateKey, lines, opts = {}) => {
    const cleaned = (lines || [])
      .map((l) => ({
        id: l.id,
        text: String(l.text || '').trim(),
        hard: Boolean(l.hard),
        result: l.result === 'yes' || l.result === 'no' ? l.result : null,
      }))
      .filter((l) => l.text);
    if (!cleaned.length) return false;
    let hardUsed = false;
    const nextLines = cleaned.map((l) => {
      if (l.hard && hardUsed) return { ...l, hard: false };
      if (l.hard) hardUsed = true;
      return l;
    });
    const complete = nextLines.every((l) => l.result === 'yes' || l.result === 'no');
    commit((prev) => {
      const prevEntry = prev.entries[dateKey] || {};
      return {
        ...prev,
        entries: {
          ...prev.entries,
          [dateKey]: {
            date: dateKey,
            lines: nextLines,
            savedAt: prevEntry.savedAt || Date.now(),
            checkedAt: complete ? prevEntry.checkedAt || Date.now() : null,
            dismissed: Boolean(prevEntry.dismissed),
            ...opts,
          },
        },
      };
    });
    return true;
  }, [commit]);

  const setLineResult = useCallback((dateKey, lineId, result) => {
    commit((prev) => {
      const entry = prev.entries[dateKey];
      if (!entry) return prev;
      const lines = entry.lines.map((l) => (l.id === lineId ? { ...l, result } : l));
      const filled = lines.filter((l) => String(l.text || '').trim());
      const complete = filled.length > 0 && filled.every((l) => l.result === 'yes' || l.result === 'no');
      return {
        ...prev,
        entries: {
          ...prev.entries,
          [dateKey]: {
            ...entry,
            lines,
            checkedAt: complete ? entry.checkedAt || Date.now() : null,
          },
        },
      };
    });
  }, [commit]);

  const dismissToday = useCallback(() => {
    commit((prev) => {
      const entry = prev.entries[todayKey];
      if (!entry) return prev;
      return {
        ...prev,
        entries: {
          ...prev.entries,
          [todayKey]: { ...entry, dismissed: true },
        },
      };
    });
  }, [commit, todayKey]);

  const history = useMemo(() => {
    return Object.values(state.entries)
      .filter((e) => e.date < todayKey && hasContent(e))
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [state.entries, todayKey]);

  return {
    todayKey,
    tomorrowKey,
    todayEntry,
    tomorrowEntry,
    todayPendingCheck: hasContent(todayEntry) && !isChecked(todayEntry),
    showMorningCard: hasContent(todayEntry) && !todayEntry.dismissed,
    invite: needsInvite(state, todayKey, hour),
    history,
    scoreOf,
    isChecked,
    hasContent,
    saveEntry,
    setLineResult,
    dismissToday,
  };
}
