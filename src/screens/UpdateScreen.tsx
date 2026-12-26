import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { act } from '../data/plans'
import { db } from '../firebase'
import { openWeeks, PLAN_LIMITS, SIMPLE_STEPS, type Plan } from '../plan'
import { useMe } from '../session'
import { ErrorText, Field, TextArea, useAction } from '../ui'
import { PlanGate } from './PlanGate'
import { day } from './PlanRow'
import { useNow } from './useNow'
import { usePlanWeeks } from './usePlanWeeks'

function Update({ plan }: { plan: Plan }) {
  const { person } = useMe()
  const navigate = useNavigate()
  const now = useNow()
  const ticked = usePlanWeeks(person.uid, plan.id)
  const [current, setCurrent] = useState(String(plan.current))
  const [week, setWeek] = useState('')
  const [note, setNote] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const { busy, error, run } = useAction()
  const weeks = openWeeks(now).filter((w) => !ticked?.has(w.id))

  function submit(event: FormEvent) {
    event.preventDefault()
    const value = plan.type === 'weekly' ? plan.current : Number(current)
    if (!current.trim() || !Number.isFinite(value) || value < 0 || value > PLAN_LIMITS.number)
      return setProblem('Enter a number, or 0.')
    if (value === plan.current && !week && !note.trim()) return setProblem('Change the progress or write a note.')
    setProblem(null)
    void run(async () => {
      await act(db, person.uid, plan.id, {
        type: 'update',
        note,
        ...(plan.type === 'weekly' ? { week: week || undefined } : { current: value }),
      })
      await navigate(`/plans/${plan.id}`, { replace: true })
    })
  }

  return (
    <main className="screen pad">
      <Link className="link back" to={`/plans/${plan.id}`}>
        Back
      </Link>
      <h1 className="display">{plan.title}</h1>
      <form className="stack" onSubmit={submit} noValidate>
        {plan.type === 'number' && (
          <Field id="current" label={`Where are you now? (of ${plan.target}${plan.unit ? ` ${plan.unit}` : ''})`}
            inputMode="decimal" value={current} onChange={(e) => setCurrent(e.target.value)} />
        )}
        {plan.type === 'simple' && (
          <fieldset>
            <legend>How far along?</legend>
            {SIMPLE_STEPS.map((s) => (
              <label key={s.value} className="choice">
                <input type="radio" name="step" checked={Number(current) === s.value}
                  onChange={() => setCurrent(String(s.value))} />
                <strong>{s.label}</strong>
              </label>
            ))}
          </fieldset>
        )}
        {plan.type === 'weekly' && (
          <fieldset>
            <legend>Tick a week</legend>
            {weeks.length === 0 && (
              <p>{openWeeks(now).length ? 'You’re up to date.' : 'The first week starts on 4 January.'}</p>
            )}
            {weeks.map((w) => (
              <label key={w.id} className="choice">
                <input type="checkbox" checked={week === w.id} onChange={(e) => setWeek(e.target.checked ? w.id : '')} />
                <strong>Week of {day.format(w.monday)}</strong>
              </label>
            ))}
          </fieldset>
        )}
        <TextArea id="note" label="Note (optional)" rows={3} maxLength={PLAN_LIMITS.note} value={note}
          onChange={(e) => setNote(e.target.value)} />
        <ErrorText>{problem ?? error}</ErrorText>
        <button className="btn btn-big" disabled={busy}>Add update</button>
      </form>
    </main>
  )
}

export const UpdateScreen = () => <PlanGate>{(plan) => <Update plan={plan} />}</PlanGate>
