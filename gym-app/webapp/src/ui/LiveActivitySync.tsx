import { useEffect, useRef } from 'react';
import type { Session } from '../data/types';
import { formatNumber } from '../logic/progression';
import { platform } from '../platform';
import type { LiveActivityState } from '../platform/types';
import { useCatalog, type Catalog } from './ExercisePicker';
import { getSettings } from '../data/db';
import { useLive } from './hooks';

/** Zustand der Live-Aktivität aus der laufenden Einheit (reine Funktion, getestet). */
export function liveActivityState(s: Session, exName: (id: string) => string | undefined): LiveActivityState {
  const idx = Math.max(0, Math.min(s.currentIndex ?? 0, Math.max(0, s.entries.length - 1)));
  const entry = s.entries[idx];
  const all = s.entries.filter((e) => !e.skipped).flatMap((e) => e.sets);
  const done = all.filter((x) => x.doneAt !== undefined).length;
  const work = entry ? entry.sets.filter((x) => x.kind !== 'aufwaermen') : [];
  const doneWork = work.filter((x) => x.doneAt !== undefined).length;
  const next = work.find((x) => x.doneAt === undefined) ?? work[work.length - 1];
  const unit = entry?.unit === 'platte' ? 'Platte ' : '';
  const kg = entry?.unit === 'platte' ? '' : ' kg';
  const target = next ? `${next.weight !== undefined ? `${unit}${formatNumber(next.weight)}${kg} × ` : ''}${next.reps ?? ''}`.trim() : '';
  const rest = s.restEndsAt && s.restEndsAt > Date.now() ? s.restEndsAt : undefined;
  return {
    workout: s.workoutName,
    startedAt: s.startedAt,
    exercise: (entry && exName(entry.exerciseId)) ?? '',
    setIndex: Math.min(Math.max(1, work.length), doneWork + 1),
    setTotal: Math.max(1, work.length),
    target,
    progress: all.length ? Math.min(1, done / all.length) : 0,
    ...(rest ? { restEndsAt: rest } : {}),
  };
}

/**
 * Hält die Live-Aktivität (Sperrbildschirm / Dynamic Island) mit dem laufenden Training synchron: Start beim Öffnen des
 * Trainingsmodus, Aktualisierung bei Satz, Übung und Pause, Ende beim Verlassen. Ohne die native Erweiterung passiert nichts.
 */
/** Text der Web-Mitteilung „Training läuft“ (reine Funktion, getestet). */
export function trainingNoticeText(st: LiveActivityState, now = Date.now()): { title: string; body: string } {
  const clock = (ms: number) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const pct = Math.round(st.progress * 100);
  const set = `Satz ${st.setIndex}/${st.setTotal}`;
  const title = `${st.workout} · ${pct} % geschafft`;
  if (st.restEndsAt && st.restEndsAt > now) {
    return { title, body: `Pause bis ${clock(st.restEndsAt)} – danach ${st.exercise || 'weiter'}, ${set}${st.target ? ` (${st.target})` : ''}` };
  }
  return { title, body: st.exercise ? `${st.exercise} · ${set}${st.target ? ` · ${st.target}` : ''}` : 'Training läuft' };
}

export function LiveActivitySync({ session, cat }: { session: Session; cat: Catalog }) {
  const started = useRef(false);
  const state = liveActivityState(session, (id) => cat.exMap.get(id)?.name);
  const key = JSON.stringify(state);
  const latest = useRef(state);
  latest.current = state;
  // Einstellung vorab lesen: beim Verlassen der App bleibt kaum Zeit für eine Datenbankabfrage
  const noticeOn = useRef(false);
  const settings = useLive(() => getSettings());
  noticeOn.current = !!settings?.trainingNotice;

  // Web-App: beim Verlassen der App eine Mitteilung mit dem Stand zeigen, beim Zurückkehren wieder entfernen
  useEffect(() => {
    if (platform.name !== 'web') return;
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        if (!noticeOn.current) return;
        const t = trainingNoticeText(latest.current);
        void platform.trainingNotice.show(t.title, t.body);
      } else void platform.trainingNotice.clear();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void platform.trainingNotice.clear();
    };
  }, []);

  useEffect(() => {
    if (platform.name !== 'ios') return;
    if (!started.current) {
      started.current = true;
      void platform.liveActivity.start(latest.current);
    } else {
      void platform.liveActivity.update(latest.current);
    }
  }, [key]);

  useEffect(
    () => () => {
      if (platform.name === 'ios') void platform.liveActivity.end();
    },
    [],
  );
  return null;
}

/**
 * Hängt die Live-Aktivität bzw. die Web-Mitteilung an das laufende Training aus der Datenbank – unabhängig davon, ob die
 * Trainingsansicht gerade offen ist. So läuft die Kachel weiter, wenn man mit „Zurück“ in die Übersicht wechselt.
 */
export function ActiveTrainingSync({ session }: { session: Session }) {
  const cat = useCatalog();
  if (!cat) return null;
  return <LiveActivitySync session={session} cat={cat} />;
}
