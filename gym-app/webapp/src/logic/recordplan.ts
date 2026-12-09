import type { Entry, PlanItem, Session, Workout } from '../data/types';

/**
 * Ziel, in das ein freies Training als Trainingsplan übernommen wird:
 *  - `neu`: neuer Plan mit einem Trainingstag,
 *  - `plan` ohne `workoutId`: neuer Trainingstag in einem vorhandenen Plan,
 *  - `plan` mit `workoutId`: vorhandener Trainingstag, fehlende Übungen werden angehängt.
 */
export type RecordTarget =
  | { mode: 'neu'; planName: string; workoutName: string }
  | { mode: 'plan'; planId: string; workoutId?: string; workoutName: string };

/** Die Übungen eines Trainings, die in einen Plan gehören: nicht übersprungen und mit mindestens einem Satz. */
function usableEntries(s: Pick<Session, 'entries'>, onlyDone: boolean): Entry[] {
  return s.entries.filter((e) => !e.skipped && e.sets.some((x) => (onlyDone ? x.doneAt !== undefined : true)));
}

/**
 * Planpositionen aus einem (laufenden oder abgeschlossenen) Training.
 * Satzzahl = abgehakte Arbeitssätze (ohne Aufwärmen); Wiederholungsbereich = Spanne der geschafften Wiederholungen,
 * mindestens die Vorgabe des Eintrags; Zielgewicht = schwerster Arbeitssatz. Dieselbe Übung zweimal hintereinander
 * (z. B. nach „Gerät besetzt“ zurückgetauscht) wird zusammengefasst.
 */
export function planItemsFromSession(s: Pick<Session, 'entries'>, newId: () => string, onlyDone = true): PlanItem[] {
  const items: PlanItem[] = [];
  for (const e of usableEntries(s, onlyDone)) {
    const sets = e.sets.filter((x) => (onlyDone ? x.doneAt !== undefined : true));
    const work = sets.filter((x) => x.kind !== 'aufwaermen');
    const counted = work.length ? work : sets;
    const reps = counted.map((x) => x.reps).filter((r): r is number => typeof r === 'number' && r > 0);
    const weights = counted.map((x) => x.weight).filter((w): w is number => typeof w === 'number' && w > 0);
    let repMin = e.repMin;
    let repMax = e.repMax;
    if (reps.length) {
      repMin = Math.min(...reps);
      repMax = Math.max(...reps, repMin);
      // Ein einzelner Wert ergibt einen Bereich wie im Plan üblich (z. B. 10 → 8–10 bleibt aus der Vorgabe erhalten)
      if (repMin === repMax && e.repMin < repMin && e.repMax >= repMin) repMin = e.repMin;
    }
    const prev = items[items.length - 1];
    // Platten-Nummern sind keine kg: dann kein Zielgewicht übernehmen
    const targetWeight = e.unit === 'platte' || !weights.length ? undefined : Math.max(...weights);
    if (prev && prev.exerciseId === e.exerciseId) {
      prev.sets += Math.max(1, counted.length);
      prev.repMin = Math.min(prev.repMin, repMin);
      prev.repMax = Math.max(prev.repMax, repMax);
      if (targetWeight !== undefined) prev.targetWeight = Math.max(prev.targetWeight ?? 0, targetWeight);
      continue;
    }
    items.push({
      id: newId(),
      exerciseId: e.exerciseId,
      sets: Math.max(1, counted.length),
      repMin: Math.max(1, repMin),
      repMax: Math.max(1, repMin, repMax),
      restSec: e.restSec,
      ...(targetWeight !== undefined ? { targetWeight } : {}),
      ...(e.supersetGroup ? { supersetGroup: e.supersetGroup } : {}),
    });
  }
  return items;
}

/** Übernimmt Positionen in einen vorhandenen Trainingstag: Übungen, die dort schon stehen, bleiben unverändert. */
export function mergeIntoWorkout(w: Workout, items: PlanItem[]): { workout: Workout; added: number } {
  const have = new Set(w.items.map((i) => i.exerciseId));
  const add = items.filter((i) => !have.has(i.exerciseId));
  return { workout: { ...w, items: [...w.items, ...add] }, added: add.length };
}

/** Kurzer Text, wohin aufgezeichnet wird (Kopfzeile im Training, Zusammenfassung). */
export function recordTargetLabel(t: RecordTarget, planName?: string): string {
  if (t.mode === 'neu') return `neuer Plan „${t.planName}“`;
  return t.workoutId ? `„${planName ?? 'Plan'}“ · ${t.workoutName}` : `„${planName ?? 'Plan'}“ · neuer Tag „${t.workoutName}“`;
}
