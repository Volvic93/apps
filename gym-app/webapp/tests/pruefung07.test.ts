import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/data/db';
import { createPlan, finishSession, newWorkout, savePlan, saveSessionToPlan, startFreeSession } from '../src/data/repo';
import { seedCatalog } from '../src/data/seed';
import type { Entry, Session, SetEntry } from '../src/data/types';
import { mergeIntoWorkout, planItemsFromSession, recordTargetLabel } from '../src/logic/recordplan';
import { trainingNoticeText } from '../src/ui/LiveActivitySync';
import { attachSwipeToClose } from '../src/ui/kit';

beforeAll(async () => {
  await seedCatalog();
});

let n = 0;
const id = () => `id${++n}`;
const done = (weight: number, reps: number, kind: SetEntry['kind'] = 'normal'): SetEntry => ({ kind, weight, reps, doneAt: 1 });
const entry = (exerciseId: string, sets: SetEntry[], extra: Partial<Entry> = {}): Entry => ({ exerciseId, sets, restSec: 90, repMin: 8, repMax: 12, ...extra });

describe('Freies Training → Trainingsplan', () => {
  it('übernimmt abgehakte Arbeitssätze, Wiederholungsspanne und schwerstes Gewicht', () => {
    const items = planItemsFromSession(
      {
        entries: [
          entry('a', [done(20, 12, 'aufwaermen'), done(40, 10), done(42.5, 8), { kind: 'normal', weight: 45, reps: 6 }]),
          entry('b', [done(10, 15)], { skipped: true }),
          entry('c', [{ kind: 'normal', weight: 5, reps: 5 }]),
        ],
      },
      id,
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ exerciseId: 'a', sets: 2, repMin: 8, repMax: 10, targetWeight: 42.5, restSec: 90 });
  });

  it('fasst dieselbe Übung direkt hintereinander zusammen und nimmt bei Plattennummern kein Zielgewicht', () => {
    const items = planItemsFromSession({ entries: [entry('a', [done(5, 10)], { unit: 'platte' }), entry('a', [done(6, 9)], { unit: 'platte' })] }, id);
    expect(items).toHaveLength(1);
    expect(items[0].sets).toBe(2);
    expect(items[0].targetWeight).toBeUndefined();
  });

  it('ergänzt einen vorhandenen Tag nur um fehlende Übungen', () => {
    const w = { id: 'w', name: 'Push', items: [{ id: 'i', exerciseId: 'a', sets: 3, repMin: 8, repMax: 12, restSec: 90 }] };
    const r = mergeIntoWorkout(w, planItemsFromSession({ entries: [entry('a', [done(40, 10)]), entry('b', [done(10, 12)])] }, id));
    expect(r.added).toBe(1);
    expect(r.workout.items.map((i) => i.exerciseId)).toEqual(['a', 'b']);
    expect(r.workout.items[0].sets).toBe(3); // vorhandene Position bleibt unverändert
  });

  it('beschreibt das Ziel verständlich', () => {
    expect(recordTargetLabel({ mode: 'neu', planName: 'Ganzkörper', workoutName: 'Tag A' })).toContain('Ganzkörper');
    expect(recordTargetLabel({ mode: 'plan', planId: 'p', workoutName: 'Beine' }, 'Hauptplan')).toContain('neuer Tag „Beine“');
  });

  it('speichert ein aufgezeichnetes freies Training als neuen Plan und ordnet es zu', async () => {
    await db.sessions.clear();
    const ex = (await db.exercises.toArray())[0];
    const s = await startFreeSession({ mode: 'neu', planName: 'Aufgezeichnet', workoutName: 'Oberkörper' });
    expect(s.workoutName).toBe('Oberkörper');
    expect(s.record?.mode).toBe('neu');
    await db.sessions.put({ ...s, entries: [entry(ex.id, [done(30, 10), done(30, 9)])] });
    const fin = (await finishSession(s.id)) as Session;
    const r = await saveSessionToPlan(fin.id, s.record!);
    expect(r?.plan.name).toBe('Aufgezeichnet');
    expect(r?.plan.status).toBe('entwurf');
    expect(r?.workout.items).toHaveLength(1);
    const after = await db.sessions.get(s.id);
    expect(after).toMatchObject({ planId: r?.plan.id, workoutId: r?.workout.id, savedToPlanId: r?.plan.id });
    expect(after?.record).toBeUndefined();
  });

  it('legt in einem vorhandenen Plan einen neuen Tag an oder ergänzt einen vorhandenen', async () => {
    await db.sessions.clear();
    const [e1, e2] = await db.exercises.limit(2).toArray();
    const plan = await createPlan({ name: 'Hauptplan', goal: 'Kraft', plannedWeeks: 8 });
    const w = newWorkout('Push');
    w.items.push({ id: 'x', exerciseId: e1.id, sets: 3, repMin: 8, repMax: 12, restSec: 90 });
    await savePlan({ ...plan, workouts: [w] });

    const s1 = await startFreeSession();
    await db.sessions.put({ ...s1, entries: [entry(e1.id, [done(40, 10)]), entry(e2.id, [done(20, 12)])] });
    await finishSession(s1.id);
    const r1 = await saveSessionToPlan(s1.id, { mode: 'plan', planId: plan.id, workoutId: w.id, workoutName: 'Push' });
    expect(r1?.added).toBe(1);
    expect((await db.plans.get(plan.id))?.workouts[0].items.map((i) => i.exerciseId)).toEqual([e1.id, e2.id]);

    const s2 = await startFreeSession();
    await db.sessions.put({ ...s2, entries: [entry(e2.id, [done(22, 10)])] });
    await finishSession(s2.id);
    const r2 = await saveSessionToPlan(s2.id, { mode: 'plan', planId: plan.id, workoutName: 'Arme' });
    expect(r2?.workout.name).toBe('Arme');
    expect((await db.plans.get(plan.id))?.workouts.map((x) => x.name)).toEqual(['Push', 'Arme']);
  });

  it('speichert nichts ohne abgehakten Satz', async () => {
    await db.sessions.clear();
    const s = await startFreeSession();
    expect(await saveSessionToPlan(s.id, { mode: 'neu', planName: 'Leer', workoutName: 'A' })).toBeUndefined();
  });
});

describe('Mitteilung „Training läuft“ (Web)', () => {
  const st = { workout: 'Push', startedAt: 0, exercise: 'Bankdrücken', setIndex: 2, setTotal: 3, target: '60 kg × 8', progress: 0.25 };
  it('nennt Pausenende als Uhrzeit und den nächsten Satz', () => {
    const t = trainingNoticeText({ ...st, restEndsAt: 10_000_000 }, 0);
    expect(t.title).toBe('Push · 25 % geschafft');
    expect(t.body).toMatch(/^Pause bis \d\d:\d\d:\d\d – danach Bankdrücken, Satz 2\/3 \(60 kg × 8\)$/);
  });
  it('ohne Pause: Übung, Satz und Ziel', () => {
    expect(trainingNoticeText(st, 0).body).toBe('Bankdrücken · Satz 2/3 · 60 kg × 8');
  });
});

describe('Scrollen auf dem iPhone (Prüfung 0.7.0)', () => {
  const css = readFileSync(join(process.cwd(), 'src', 'styles.css'), 'utf8') + readFileSync(join(process.cwd(), 'src', 'apple.css'), 'utf8');
  it('kein -webkit-overflow-scrolling (lässt Scrollbereiche in Safari nach dem Nachladen hängen)', () => {
    expect(css).not.toMatch(/-webkit-overflow-scrolling:\s*touch/);
  });
  it('Training scrollt als Seite: Kopf und Fuß kleben, keine feste Ebene', () => {
    const block = css.slice(css.lastIndexOf('Prüfung 0.7.0'));
    expect(block).toMatch(/\.train \{[^}]*position: relative/);
    expect(block).toMatch(/\.train-head \{[^}]*position: sticky/);
    expect(block).toMatch(/\.train-foot \{[^}]*position: sticky/);
  });
  it('Sheets, Dialog und Vollbild sperren das Seiten-Scrollen über scrollLock (nicht mehr body.style)', () => {
    const kit = readFileSync(join(process.cwd(), 'src', 'ui', 'kit.tsx'), 'utf8');
    const lb = readFileSync(join(process.cwd(), 'src', 'ui', 'Lightbox.tsx'), 'utf8');
    expect(kit).toContain('useScrollLock(open)');
    expect(kit).toContain('useScrollLock(!!dialog)');
    expect(lb).toContain('lockScroll()');
    expect(lb).not.toContain('document.body.style.overflow');
  });
  it('Listen in Sheets werden nicht gestaucht (sonst abgeschnitten statt scrollbar, z. B. Übung wählen → Mein Studio)', () => {
    expect(css).toMatch(/\.sheet-body > \* \{\s*flex-shrink: 0;/);
  });
  it('Foto und Skizze im Training: gleich großer, fester Rahmen, Foto eingepasst statt übergelaufen', () => {
    const block = css.slice(css.lastIndexOf('Foto und Skizze im Training in festem'));
    expect(block).toMatch(/grid-template-columns: repeat\(auto-fit, minmax\(0, 1fr\)\)/);
    expect(block).toMatch(/\.hero2-photo img \{[^}]*position: absolute;[^}]*object-fit: contain/);
    expect(block).toMatch(/\.hero2-sketch \{[^}]*overflow: hidden/);
  });
});

describe('Bedienung im Training (0.7.1)', () => {
  // Minimales Sheet-Element ohne DOM: Ereignisse von Hand auslösen
  function fakeSheet() {
    const handlers: Record<string, (e: unknown) => void> = {};
    const el = {
      style: { transform: '', transition: '' },
      offsetHeight: 600,
      addEventListener: (t: string, h: (e: unknown) => void) => (handlers[t] = h),
      removeEventListener: (t: string) => delete handlers[t],
    };
    const touch = (type: string, x: number, y: number) => {
      const ev = { touches: type === 'touchend' ? [] : [{ clientX: x, clientY: y }], target: null, cancelable: true, prevented: false, preventDefault() { ev.prevented = true; } };
      handlers[type]?.(ev);
      return ev;
    };
    return { el: el as unknown as HTMLElement, touch, handlers };
  }
  const drag = (t: ReturnType<typeof fakeSheet>['touch'], dx: number, dy: number) => {
    t('touchstart', 100, 100);
    for (let i = 1; i <= 10; i++) t('touchmove', 100 + (dx * i) / 10, 100 + (dy * i) / 10);
    t('touchend', 0, 0);
  };
  it('Sheet lässt sich nach unten wegwischen, kurzes Ziehen federt zurück, waagerecht/aufwärts greift nicht', async () => {
    let closed = 0;
    const f = fakeSheet();
    const off = attachSwipeToClose(f.el, () => closed++);
    drag(f.touch, 0, 30);
    await new Promise((r) => setTimeout(r, 250));
    expect(closed).toBe(0);
    expect(f.el.style.transform).toBe('');
    drag(f.touch, 120, 30); // waagerecht (Filter-Chips)
    drag(f.touch, 0, -200); // nach oben: Liste scrollt
    await new Promise((r) => setTimeout(r, 250));
    expect(closed).toBe(0);
    drag(f.touch, 0, 200);
    await new Promise((r) => setTimeout(r, 250));
    expect(closed).toBe(1);
    off();
    expect(Object.keys(f.handlers)).toHaveLength(0);
  });
  it('Sheets nutzen die Wischgeste', () => {
    const kit = readFileSync(join(process.cwd(), 'src', 'ui', 'kit.tsx'), 'utf8');
    expect(kit).toMatch(/attachSwipeToClose\(el, \(\) => closeRef\.current\(\)\)/);
  });
  it('„Zurück“ ist nie tot, unten nur „weiter“, Beenden nur oben, Kachel bleibt beim Verlassen', () => {
    const tm = readFileSync(join(process.cwd(), 'src', 'screens', 'TrainingMode.tsx'), 'utf8');
    const app = readFileSync(join(process.cwd(), 'src', 'App.tsx'), 'utf8');
    expect(tm).not.toContain('<button className="btn" disabled={idx === 0} onClick={() => goTo(idx - 1)}>');
    expect(tm).toContain("nav('/heute')");
    // nur ein Knopf zum Beenden (oben „Abschließen“), unten geht es immer weiter
    expect(tm).not.toContain('Training abschließen');
    expect(tm).toContain("{entry ? 'Weitere Übung' : 'Übung hinzufügen'}");
    expect(tm).not.toContain('add-next');
    expect(tm).not.toContain('<LiveActivitySync');
    expect(app).toContain('<ActiveTrainingSync key={active.id} session={active} />');
  });
});
