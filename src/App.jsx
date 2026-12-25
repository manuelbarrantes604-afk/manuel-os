import { useEffect, useState } from 'react';
import AgendaView from './components/AgendaView';
import NotesView from './components/NotesView';
import StoryView from './components/StoryView';
import { useAgenda } from './hooks/useAgenda';
import { useNotebook } from './hooks/useNotebook';
import { useStory } from './hooks/useStory';
import { getNyParts } from './lib/time';
import './App.css';

/*
 * v34: date-strip swipe moves one day; arrows still jump a full week.
 * v33: swipeable continuous Agenda date strip; today stays leftmost on open.
 * v32: weekday morning "Book: Mad" on the Agenda (Mon–Fri, 2026-12-04–2027-03-31).
 * Daily reverse journaling remains from v31. Checklist/streaks stay in Transform.
 */
const NAV = [
  { id: 'agenda', label: 'Agenda', icon: '☰' },
  { id: 'notes', label: 'Notes', icon: '✎' },
];

/** New York date key, refreshed when the app comes back (it can sit in memory overnight). */
function useTodayKey() {
  const [key, setKey] = useState(() => getNyParts().dateKey);
  useEffect(() => {
    const tick = () => setKey((prev) => {
      const next = getNyParts().dateKey;
      return next === prev ? prev : next;
    });
    const id = setInterval(tick, 30000);
    const onVis = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', tick);
    window.addEventListener('pageshow', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', tick);
      window.removeEventListener('pageshow', tick);
    };
  }, []);
  return key;
}

export default function App() {
  const todayKey = useTodayKey();
  const notebook = useNotebook();
  const agenda = useAgenda(todayKey);
  const story = useStory(todayKey);
  const [tab, setTab] = useState('agenda');
  const [focusComposer, setFocusComposer] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);

  useEffect(() => {
    if (tab !== 'agenda') setFocusComposer(false);
  }, [tab]);

  useEffect(() => {
    if (storyOpen) setFocusComposer(false);
  }, [storyOpen]);

  return (
    <div className={`mos-shell tab-${tab}`}>
      <div className="mos-frame">
        <main className="mos-main">
          {tab === 'notes' && <NotesView notebook={notebook} />}
          {tab === 'agenda' && (
            <AgendaView
              todayKey={todayKey}
              overdue={agenda.overdue}
              counts={agenda.counts}
              itemsForDate={agenda.itemsForDate}
              itemsForWeekDay={agenda.itemsForWeekDay}
              monthQueue={agenda.monthQueue}
              add={agenda.add}
              toggle={agenda.toggle}
              remove={agenda.remove}
              restore={agenda.restore}
              getItem={agenda.getItem}
              rename={agenda.rename}
              setDue={agenda.setDue}
              setPeriod={agenda.setPeriod}
              setOrders={agenda.setOrders}
              focusComposer={focusComposer}
              story={story}
              onOpenStory={() => setStoryOpen(true)}
            />
          )}
        </main>
      </div>

      {storyOpen ? (
        <StoryView key={todayKey} story={story} onClose={() => setStoryOpen(false)} />
      ) : null}

      <nav className={`bottom-nav tabs-2 tiimo-nav ${storyOpen ? 'is-hidden' : ''}`} aria-label="Main" hidden={storyOpen}>
        {NAV.map((n) => (
          <button
            key={n.id}
            type="button"
            className={tab === n.id ? 'active' : ''}
            onClick={() => setTab(n.id)}
          >
            <span className="nav-icon" aria-hidden="true">
              {n.icon}
            </span>
            <span className="nav-label">
              {n.label}
              {n.id === 'agenda' && agenda.tended ? (
                <span className="nav-check" aria-label="completed">
                  {' '}
                  ✓
                </span>
              ) : null}
            </span>
          </button>
        ))}
      </nav>
    </div>
  );
}
