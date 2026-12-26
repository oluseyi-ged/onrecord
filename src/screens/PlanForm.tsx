import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { loadMyGroups, type Group } from '../data/groups'
import { changePlan, createPlan, newPlanId, updatePlan } from '../data/plans'
import { db } from '../firebase'
import {
  DEFAULT_FINISH,
  isLocked,
  PLAN_LIMITS,
  PRIVACY_NOTE,
  SIMPLE_STEPS,
  type Plan,
  type PlanInput,
  type PlanType,
} from '../plan'
import { useMe } from '../session'
import { ErrorText, errorCode, errorMessage, Field, useAction } from '../ui'
import { planErrors } from '../validate'
import { PlanGate } from './PlanGate'

const TYPES: { value: PlanType; label: string; hint: string }[] = [
  { value: 'number', label: 'Number', hint: 'A target to count towards, like 10 km' },
  { value: 'weekly', label: 'Weekly', hint: 'Tick each week you did it' },
  { value: 'simple', label: 'Simple', hint: 'Say how far along you are' },
]

function Choice({ type, name, label, hint, checked, disabled, onChange }: {
  type: 'radio' | 'checkbox'
  name: string
  label: string
  hint?: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="choice">
      <input type={type} name={name} checked={checked} disabled={disabled}
        onChange={(e) => onChange(e.target.checked)} />
      <span>
        <strong>{label}</strong>
        {hint && <span className="hint">{hint}</span>}
      </span>
    </label>
  )
}

/** `changing` makes a linked new plan out of `plan` instead of editing it. */
function Form({ plan, changing = false }: { plan: Plan | null; changing?: boolean }) {
  const { person, profile } = useMe()
  const navigate = useNavigate()
  const locked = !changing && plan !== null && isLocked(plan, Date.now())
  const [id] = useState(() => (changing ? null : plan?.id) ?? newPlanId(db, person.uid))
  // "Me too" on a friend's plan arrives with its goal filled in.
  const copied = useLocation().state as Partial<Pick<Plan, 'title' | 'type' | 'target' | 'unit'>> | null
  const from = plan ?? copied
  const [title, setTitle] = useState(from?.title ?? '')
  const [why, setWhy] = useState(plan?.why ?? '')
  const [type, setType] = useState<PlanType>(from?.type ?? 'number')
  const [target, setTarget] = useState(String(from?.target ?? ''))
  const [unit, setUnit] = useState(from?.unit ?? '')
  const [sofar, setSofar] = useState(String(plan?.type === 'number' ? plan.current : 0))
  const [step, setStep] = useState(plan?.type === 'simple' ? plan.current : 0)
  const [finishBy, setFinishBy] = useState(plan?.finishBy ?? DEFAULT_FINISH)
  const [isPrivate, setPrivate] = useState(plan?.private ?? false)
  const [groupIds, setGroupIds] = useState(plan?.groupIds ?? [])
  const [groups, setGroups] = useState<Group[]>()
  const [tried, setTried] = useState(false)
  const { busy, error, run } = useAction()
  const ids = profile.groupIds.join()

  useEffect(() => {
    loadMyGroups(db, person.uid, ids ? ids.split(',') : []).then(setGroups, () => setGroups([]))
  }, [person.uid, ids])

  const input: PlanInput = {
    title,
    why,
    type,
    target: Number(target),
    unit,
    current: type === 'simple' ? step : Number(sofar || 0),
    finishBy,
    private: isPrivate,
    groupIds,
  }
  const errors = planErrors(input)
  const show = (key: keyof typeof errors) => (tried ? errors[key] : undefined)

  // Once a group has seen it, it stays open. Once locked, private can only be turned off.
  const cantHide = plan !== null && !plan.private && (plan.shared || locked || changing)

  function submit(event: FormEvent) {
    event.preventDefault()
    setTried(true)
    if (Object.keys(errors).length) return
    void run(
      async () => {
        if (plan && changing) await changePlan(db, person.uid, plan.id, input, id)
        else if (plan) await updatePlan(db, person.uid, id, input)
        else await createPlan(db, person.uid, input, id)
        await navigate(`/plans/${id}`, { replace: true })
      },
      (e) =>
        plan && errorCode(e) === 'permission-denied'
          ? 'This plan locked before your edit reached us.'
          : errorMessage(e),
    )
  }

  const toggle = (gid: string, on: boolean) =>
    setGroupIds(on ? [...groupIds, gid] : groupIds.filter((g) => g !== gid))

  return (
    <main className="screen pad">
      <Link className="link back" to={plan ? `/plans/${plan.id}` : '/'}>
        {plan ? 'Back' : 'Your 2027'}
      </Link>
      <h1 className="display">
        {changing ? 'Change it' : locked ? 'Who can see it' : plan ? 'Edit your plan' : 'Add a plan'}
      </h1>
      {changing && <p>Your old plan stays on record as changed, and your friends will see the new one.</p>}
      <form className="stack" onSubmit={submit} noValidate>
        {!locked && (
          <>
            <Field id="title" label="Plan" value={title} maxLength={PLAN_LIMITS.title}
              onChange={(e) => setTitle(e.target.value)} error={show('title')} />
            <Field id="why" label="Why this one? (optional)" value={why} maxLength={PLAN_LIMITS.why}
              onChange={(e) => setWhy(e.target.value)} />
            <fieldset>
              <legend>Type</legend>
              {TYPES.map((t) => (
                <Choice key={t.value} type="radio" name="type" label={t.label} hint={t.hint}
                  checked={type === t.value} onChange={() => setType(t.value)} />
              ))}
            </fieldset>
            {type === 'number' && (
              <>
                <div className="pair">
                  <Field id="target" label="Target" inputMode="decimal" value={target}
                    onChange={(e) => setTarget(e.target.value)} error={show('target')} />
                  <Field id="unit" label="Unit" placeholder="km, books" value={unit} maxLength={PLAN_LIMITS.unit}
                    onChange={(e) => setUnit(e.target.value)} />
                </div>
                <Field id="current" label="So far" inputMode="decimal" value={sofar}
                  onChange={(e) => setSofar(e.target.value)} error={show('current')} />
              </>
            )}
            {type === 'simple' && (
              <fieldset>
                <legend>How far along?</legend>
                {SIMPLE_STEPS.map((s) => (
                  <Choice key={s.value} type="radio" name="step" label={s.label}
                    checked={step === s.value} onChange={() => setStep(s.value)} />
                ))}
              </fieldset>
            )}
            <Field id="finish" label="Finish by" type="date" value={finishBy}
              onChange={(e) => setFinishBy(e.target.value)} error={show('finishBy')} />
          </>
        )}
        {!!groups?.length && (
          <fieldset>
            <legend>Show it to (up to {PLAN_LIMITS.groups})</legend>
            {groups.map((group) => {
              const on = groupIds.includes(group.id)
              const stuck = (locked || changing) && !!plan?.groupIds.includes(group.id)
              return (
                <Choice key={group.id} type="checkbox" name="groups" label={group.name} checked={on}
                  disabled={stuck || (!on && groupIds.length >= PLAN_LIMITS.groups)}
                  onChange={(next) => toggle(group.id, next)} />
              )
            })}
          </fieldset>
        )}
        <Choice type="checkbox" name="private" label="Private" checked={isPrivate} disabled={cantHide}
          hint={cantHide
            ? 'A plan your friends have seen can’t be made private.'
            : 'Friends see that you have a private plan and its status, not what it is.'}
          onChange={setPrivate} />
        {isPrivate && <p>{PRIVACY_NOTE}</p>}
        <ErrorText>{error}</ErrorText>
        <button className="btn btn-big" disabled={busy || !groups}>
          {changing ? 'Change my plan' : plan ? 'Save' : 'Add plan'}
        </button>
      </form>
    </main>
  )
}

export function PlanForm({ change = false }: { change?: boolean }) {
  const { planId } = useParams()
  if (!planId) return <Form plan={null} />
  return (
    <PlanGate>
      {(plan) => (change && plan.status !== 'active' ? (
        <main className="screen pad">
          <p>Only an active plan can be changed.</p>
          <Link className="btn" to={`/plans/${plan.id}`}>Back</Link>
        </main>
      ) : (
        <Form plan={plan} changing={change} />
      ))}
    </PlanGate>
  )
}
