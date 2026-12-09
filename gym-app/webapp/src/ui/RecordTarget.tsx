import { useEffect, useState } from 'react';
import { db } from '../data/db';
import type { Plan } from '../data/types';
import type { RecordTarget } from '../logic/recordplan';
import { useLive } from './hooks';
import { Field, Segmented } from './kit';

function defaultPlanName(): string {
  return `Mein Plan ${new Date().toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}`;
}
const dayName = (p: Plan | undefined) => `Tag ${String.fromCharCode(65 + (p?.workouts.length ?? 0))}`;

/**
 * Auswahl, wohin ein freies Training als Trainingsplan übernommen wird: neuer Plan oder vorhandener Plan
 * (neuer Trainingstag bzw. vorhandenen Tag ergänzen). Meldet jede Änderung über `onChange` (null = unvollständig).
 */
export function RecordTargetForm({ initialDay, onChange }: { initialDay?: string; onChange: (t: RecordTarget | null) => void }) {
  const plans = useLive(async () => {
    const all = await db.plans.toArray();
    const rank = (p: Plan) => (p.status === 'aktiv' ? 0 : p.status === 'entwurf' ? 1 : 2);
    return all.sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt);
  });
  const [mode, setMode] = useState<'neu' | 'plan'>('neu');
  const [planName, setPlanName] = useState(defaultPlanName);
  const [newDay, setNewDay] = useState(initialDay && initialDay !== 'Freies Training' ? initialDay : 'Tag A');
  const [planId, setPlanId] = useState<string | undefined>(undefined);
  const [workoutId, setWorkoutId] = useState<string | undefined>(undefined); // undefined = neuer Tag
  const [existingDay, setExistingDay] = useState('');
  const plan = plans?.find((p) => p.id === planId);

  // Ersten (aktiven) Plan vorwählen, sobald die Liste da ist
  useEffect(() => {
    if (plans && !planId && plans.length) {
      setPlanId(plans[0].id);
      setExistingDay(dayName(plans[0]));
    }
  }, [plans, planId]);

  useEffect(() => {
    if (mode === 'neu') {
      onChange(planName.trim() ? { mode: 'neu', planName: planName.trim(), workoutName: newDay.trim() || 'Tag A' } : null);
      return;
    }
    if (!plan) return onChange(null);
    const w = workoutId ? plan.workouts.find((x) => x.id === workoutId) : undefined;
    onChange(w ? { mode: 'plan', planId: plan.id, workoutId: w.id, workoutName: w.name } : { mode: 'plan', planId: plan.id, workoutName: existingDay.trim() || dayName(plan) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, planName, newDay, plan, workoutId, existingDay]);

  const hasPlans = !!plans?.length;
  return (
    <div className="stack record-form">
      {hasPlans && (
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'neu', label: 'Neuer Plan' },
            { value: 'plan', label: 'Vorhandener Plan' },
          ]}
        />
      )}
      {mode === 'neu' ? (
        <>
          <Field label="Name des Plans">
            <input className="input" value={planName} onChange={(e) => setPlanName(e.target.value)} enterKeyHint="done" />
          </Field>
          <Field label="Name des Trainingstags" hint="Weitere Tage kannst du später im Plan ergänzen.">
            <input className="input" value={newDay} onChange={(e) => setNewDay(e.target.value)} enterKeyHint="done" />
          </Field>
        </>
      ) : (
        <>
          <div className="field-label">Plan</div>
          <div className="list">
            {plans?.map((p) => (
              <button
                key={p.id}
                type="button"
                className={'list-row pick-row' + (p.id === planId ? ' on' : '')}
                aria-pressed={p.id === planId}
                onClick={() => {
                  setPlanId(p.id);
                  setWorkoutId(undefined);
                  setExistingDay(dayName(p));
                }}
              >
                <div className="grow">
                  <div className="row-title">{p.name}</div>
                  <div className="row-sub">
                    {p.status === 'aktiv' ? 'Aktiv · ' : p.status === 'archiv' ? 'Archiv · ' : ''}
                    {p.workouts.length} {p.workouts.length === 1 ? 'Trainingstag' : 'Trainingstage'}
                  </div>
                </div>
                <span className="pick-mark" aria-hidden="true">{p.id === planId ? '●' : '○'}</span>
              </button>
            ))}
          </div>
          {plan && (
            <>
              <div className="field-label">Trainingstag</div>
              <div className="list">
                <button type="button" className={'list-row pick-row' + (!workoutId ? ' on' : '')} aria-pressed={!workoutId} onClick={() => setWorkoutId(undefined)}>
                  <div className="grow">
                    <div className="row-title">Als neuen Trainingstag anlegen</div>
                  </div>
                  <span className="pick-mark" aria-hidden="true">{!workoutId ? '●' : '○'}</span>
                </button>
                {plan.workouts.map((w) => (
                  <button key={w.id} type="button" className={'list-row pick-row' + (w.id === workoutId ? ' on' : '')} aria-pressed={w.id === workoutId} onClick={() => setWorkoutId(w.id)}>
                    <div className="grow">
                      <div className="row-title">„{w.name}“ ergänzen</div>
                      <div className="row-sub">{w.items.length} Übungen – fehlende werden angehängt</div>
                    </div>
                    <span className="pick-mark" aria-hidden="true">{w.id === workoutId ? '●' : '○'}</span>
                  </button>
                ))}
              </div>
              {!workoutId && (
                <Field label="Name des neuen Trainingstags">
                  <input className="input" value={existingDay} onChange={(e) => setExistingDay(e.target.value)} enterKeyHint="done" />
                </Field>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
