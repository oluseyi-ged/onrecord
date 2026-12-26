// Group plans: the block on the group screen, the plan itself, and proposing one.
import { collection, doc, onSnapshot } from 'firebase/firestore'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Member } from '../data/groups'
import { move, propose, withdrawTogether, type Move, type Together, type TogetherEvent } from '../data/together'
import { db, watchDoc } from '../firebase'
import { YEAR_LOCK } from '../plan'
import { useMe } from '../session'
import { Confirm, ErrorText, errorMessage, Field, Loading, TextArea, useAction } from '../ui'
import { NotInGroup } from './NotInGroup'
import { useGroup } from './useGroup'
import { useNow } from './useNow'

const month = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' })
const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const finish = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const estimate = { serverTimestamps: 'estimate' } as const

export function useTogether(gid: string) {
  const [plans, setPlans] = useState<Together[]>()
  const [error, setError] = useState<string | null>(null)
  useEffect(
    () =>
      onSnapshot(
        collection(db, 'groups', gid, 'together'),
        (snap) =>
          setPlans(snap.docs
            .map((d) => ({ id: d.id, ...d.data(estimate) }) as Together)
            .sort((a, b) => a.createdAt.toMillis() - b.createdAt.toMillis())),
        (e) => setError(errorMessage(e)),
      ),
    [gid],
  )
  return { plans, error }
}

/** Who's in, out of the people still in the group. Nobody in means dropped. */
const whoIsIn = (plan: Together, members: Member[]) => members.filter((m) => plan.inIds.includes(m.uid))
const fill = (plan: Together) =>
  plan.done ? 100 : plan.target ? Math.min(100, (plan.current / plan.target) * 100) : 0
const progress = (plan: Together) =>
  plan.done ? 'Done' : plan.target ? `${plan.current} of ${plan.target} ${plan.unit}`.trim() : ''

export function TogetherRow({ plan, members, gid }: { plan: Together; members: Member[]; gid: string }) {
  const names = whoIsIn(plan, members).map((m) => m.name)
  const dropped = !plan.done && names.length === 0
  return (
    <Link className="plan-row together" to={`/g/${gid}/together/${plan.id}`}>
      {!dropped && <span className="fill" style={{ width: `${fill(plan)}%` }} aria-hidden="true" />}
      <span className="together-label">Everyone’s plan</span>
      <span className="plan-title">{dropped ? <s className="dropped">{plan.title}</s> : plan.title}</span>
      <span className="plan-meta">
        <span>
          {dropped ? 'Dropped. Join to bring it back.'
            : progress(plan) || `${new Intl.ListFormat('en-GB').format(names)} in`}
        </span>
        <span>By {month.format(new Date(plan.finishBy))}</span>
      </span>
    </Link>
  )
}

function line(event: TogetherEvent, plan: Together) {
  const quoted = (text?: string) => (text ? ` “${text}”` : '')
  switch (event.type) {
    case 'proposed':
      return `${event.name} proposed it.`
    case 'joined':
      return `${event.name} is in.`
    case 'left':
      return `${event.name} stepped out.${quoted(event.reason)}`
    case 'progress':
      return `${event.name}: ${`${event.current} of ${plan.target} ${plan.unit}`.trim()}.${quoted(event.note)}`
    case 'note':
      return `${event.name}:${quoted(event.note)}`
    default:
      return `${event.name} marked it done.`
  }
}

function One({ gid, plan, members }: { gid: string; plan: Together; members: Member[] }) {
  const { person } = useMe()
  const navigate = useNavigate()
  const [events, setEvents] = useState<TogetherEvent[]>()
  const [error, setError] = useState<string | null>(null)
  const [current, setCurrent] = useState('')
  const [note, setNote] = useState('')
  const [reason, setReason] = useState<string | null>(null)
  const action = useAction()
  const now = useNow(60_000)

  useEffect(
    () =>
      onSnapshot(
        collection(db, 'groups', gid, 'together', plan.id, 'events'),
        (snap) =>
          setEvents(snap.docs
            .map((d) => ({ id: d.id, ...d.data(estimate) }) as TogetherEvent)
            .sort((a, b) => b.at.toMillis() - a.at.toMillis())),
        (e) => setError(errorMessage(e)),
      ),
    [gid, plan.id],
  )

  const inIt = plan.inIds.includes(person.uid)
  const names = whoIsIn(plan, members).map((m) => m.name)
  const unlocked = now < YEAR_LOCK || now < plan.createdAt.toMillis() + 86_400_000
  const step = (next: Move, after?: () => void) =>
    void action.run(async () => {
      await move(db, gid, plan, person, next)
      after?.()
    })
  const changed = current !== '' && Number(current) !== plan.current

  function update(e: FormEvent) {
    e.preventDefault()
    const clear = () => {
      setCurrent('')
      setNote('')
    }
    if (changed) step({ type: 'progress', current: Number(current), note }, clear)
    else step({ type: 'note', note }, clear)
  }

  return (
    <main className="screen">
      <header className="plan-head">
        <span className="fill" style={{ width: `${fill(plan)}%` }} aria-hidden="true" />
        <Link className="link" to={`/g/${gid}`}>Back to the group</Link>
        <h1>{!plan.done && names.length === 0 ? <s className="dropped">{plan.title}</s> : plan.title}</h1>
        <p>
          <span>{progress(plan) || (names.length ? 'On' : 'Dropped')}</span>
          <span>By {finish.format(new Date(plan.finishBy))}</span>
        </p>
      </header>
      <div className="history">
        <ErrorText>{error}</ErrorText>
        <p>{names.length ? `In: ${new Intl.ListFormat('en-GB').format(names)}.` : 'Nobody is in right now.'}</p>
        {events?.map((event) => (
          <div key={event.id} className="entry">
            <span className="entry-date">{short.format(event.at.toDate())}</span>
            <span>{line(event, plan)}</span>
          </div>
        ))}
      </div>
      <div className="actions">
        {!inIt && (
          <button type="button" className="btn btn-big" disabled={action.busy} onClick={() => step({ type: 'joined' })}>
            I’m in
          </button>
        )}
        {inIt && !plan.done && (
          <form className="stack" onSubmit={update}>
            {plan.target !== null && (
              <Field id="current" label={`Where are you all now? (${plan.unit || 'number'})`} type="number" min={0}
                max={1000000000} step="any" inputMode="decimal" value={current}
                onChange={(e) => setCurrent(e.target.value)} />
            )}
            <TextArea id="note" label="Note" rows={2} maxLength={280} value={note}
              onChange={(e) => setNote(e.target.value)} />
            <button className="btn" disabled={action.busy || !(changed || note.trim())}>Add update</button>
          </form>
        )}
        <ErrorText>{action.error}</ErrorText>
        {inIt && !plan.done && (
          <Confirm label="Mark as done" action="Mark as done" question="This finishes it for everyone."
            onConfirm={() => move(db, gid, plan, person, { type: 'done' })} />
        )}
        {inIt && (reason === null ? (
          <button type="button" className="link" onClick={() => setReason('')}>Step out</button>
        ) : (
          <div className="stack">
            <TextArea id="reason" label="Why are you stepping out?" rows={2} maxLength={280} value={reason}
              onChange={(e) => setReason(e.target.value)} />
            <button type="button" className="btn" disabled={action.busy || reason.trim().length < 3}
              onClick={() => step({ type: 'left', reason }, () => setReason(null))}>
              Step out on record
            </button>
            <button type="button" className="link" onClick={() => setReason(null)}>Cancel</button>
          </div>
        ))}
        {plan.createdBy === person.uid && unlocked && (
          <Confirm label="Take it back" action="Take it back" question="It will be gone for everyone."
            onConfirm={async () => {
              await withdrawTogether(db, gid, plan.id)
              await navigate(`/g/${gid}`, { replace: true })
            }} />
        )}
      </div>
    </main>
  )
}

export function TogetherScreen() {
  const { gid = '', tid = '' } = useParams()
  const { group, members, error } = useGroup(gid)
  const [plan, setPlan] = useState<Together | null>()

  useEffect(
    () =>
      watchDoc(
        doc(db, 'groups', gid, 'together', tid),
        (snap) => setPlan(snap.exists() ? ({ id: snap.id, ...snap.data(estimate) } as Together) : null),
        () => setPlan(null),
      ),
    [gid, tid],
  )

  if (group === null) return <NotInGroup />
  if (error) return <main className="screen pad"><ErrorText>{error}</ErrorText></main>
  if (plan === undefined || !members) return <Loading />
  if (plan === null)
    return (
      <main className="screen pad">
        <h1 className="display">That plan isn’t here.</h1>
        <Link className="btn" to={`/g/${gid}`}>Back to the group</Link>
      </main>
    )
  return <One gid={gid} plan={plan} members={members} />
}

export function NewTogether() {
  const { gid = '' } = useParams()
  const { person } = useMe()
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [target, setTarget] = useState('')
  const [unit, setUnit] = useState('')
  const [finishBy, setFinishBy] = useState('2027-12-31')
  const action = useAction()
  const number = target === '' ? null : Number(target)
  const valid = title.trim().length >= 2 && !!finishBy && (number === null || (number > 0 && number <= 1e9))

  function submit(e: FormEvent) {
    e.preventDefault()
    void action.run(async () => {
      const id = await propose(db, gid, person, { title, target: number, unit, finishBy })
      await navigate(`/g/${gid}/together/${id}`, { replace: true })
    })
  }
  return (
    <main className="screen pad">
      <Link className="link back" to={`/g/${gid}`}>Back to the group</Link>
      <h1 className="display">A plan for everyone</h1>
      <form className="stack" onSubmit={submit}>
        <Field id="title" label="Plan" maxLength={60} required value={title}
          onChange={(e) => setTitle(e.target.value)} />
        <div className="pair">
          <Field id="target" label="Target (optional)" type="number" min={0} step="any" inputMode="decimal"
            value={target} onChange={(e) => setTarget(e.target.value)} />
          <Field id="unit" label="Unit" maxLength={20} value={unit} onChange={(e) => setUnit(e.target.value)} />
        </div>
        <Field id="finish" label="Finish by" type="date" required value={finishBy}
          onChange={(e) => setFinishBy(e.target.value)} />
        <p className="hint">Anyone in the group can get in. You can take it back for a day, or until 2027 starts.</p>
        <ErrorText>{action.error}</ErrorText>
        <button className="btn btn-big" disabled={action.busy || !valid}>Propose it</button>
      </form>
    </main>
  )
}
