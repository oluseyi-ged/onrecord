import { collection, onSnapshot } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { focusedPlan, setFocus } from '../data/extras'
import { act, deletePlan } from '../data/plans'
import { db } from '../firebase'
import { fill, isLocked, progressText, saidThen, type Plan, type PlanEvent } from '../plan'
import { useMe } from '../session'
import { Confirm, ErrorText, errorMessage, Loading, useAction } from '../ui'
import { isQuiet, knockedText, standing, useKnocks } from './Knocking'
import { PlanGate } from './PlanGate'
import { day } from './PlanRow'
import { useWide } from './useMedia'
import { useNow } from './useNow'
import { MyWitness, useWitnesses, waitingFor, witnessFor } from './Witnessing'

const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const finish = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

function useHistory(uid: string, planId: string) {
  const [events, setEvents] = useState<PlanEvent[]>()
  const [error, setError] = useState<string | null>(null)
  useEffect(
    () =>
      onSnapshot(
        collection(db, 'users', uid, 'plans', planId, 'events'),
        (snap) =>
          setEvents(
            snap.docs
              .map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }) as PlanEvent)
              .sort((a, b) => b.at.toMillis() - a.at.toMillis()),
          ),
        (e) => setError(errorMessage(e)),
      ),
    [uid, planId],
  )
  return { events, error }
}

function line(event: PlanEvent, plan: Plan): string {
  const quoted = (text?: string) => (text ? ` “${text}”` : '')
  switch (event.type) {
    case 'created':
      return `${plan.replaces ? 'Added as a change.' : 'Added.'}${quoted(plan.why)}`
    case 'progress':
      return plan.type === 'weekly'
        ? [`Ticked the week of ${day.format(new Date(event.id.slice(5)))}.`, event.note].filter(Boolean).join(' ')
        : [`${progressText({ ...plan, current: event.current ?? 0 }, 0)}.`, event.note].filter(Boolean).join(' ')
    case 'note':
      return event.note ?? ''
    case 'help':
      return 'Asked for help.'
    case 'changed':
      return 'Changed it.'
    case 'dropped':
      return `Dropped.${quoted(event.reason)}`
    case 'revived':
      return 'Brought it back.'
    default:
      return 'Done.'
  }
}

function One({ plan }: { plan: Plan }) {
  const { person, profile } = useMe()
  const navigate = useNavigate()
  const { events, error } = useHistory(person.uid, plan.id)
  const now = useNow()
  const [deleting, setDeleting] = useState(false)
  const [revived, setRevived] = useState(false)
  const said = saidThen(plan, now)
  const { witnesses, error: witnessError } = useWitnesses('ownerId', person.uid)
  const witness = witnessFor(witnesses, plan)
  const waiting = waitingFor(witness, plan, now)
  const { knocks = [], error: knockError } = useKnocks('ownerId', person.uid)
  const knocked = isQuiet(plan, now) ? standing(knocks, plan, plan.id) : []
  const action = useAction()
  const wide = useWide()
  const locked = isLocked(plan, now)
  const active = plan.status === 'active'

  const focused = focusedPlan(profile.focus, now) === plan.id
  async function remove() {
    await deletePlan(db, person.uid, plan.id)
    setDeleting(true)
    await navigate('/', { replace: true })
  }
  if (deleting) return <Loading />

  return (
    <main className="screen">
      <header className="plan-head">
        {plan.status !== 'dropped' && (
          <span className="fill" style={{ width: `${fill(plan, now)}%` }} aria-hidden="true" />
        )}
        <Link className="link" to="/">
          Your 2027
        </Link>
        <h1>
          {plan.status === 'dropped' ? <s className="dropped">{plan.title}</s>
            : <span className={revived ? 'lift' : undefined}>{plan.title}</span>}
        </h1>
        <p>
          <span>
            {waiting ?? (plan.status === 'active' ? progressText(plan, now)
              : { done: 'Done', dropped: 'Dropped', changed: 'Changed' }[plan.status])}
          </span>
          <span>By {finish.format(new Date(plan.finishBy))}</span>
        </p>
      </header>
      <div className="history">
        <ErrorText>{error ?? knockError ?? witnessError}</ErrorText>
        {said && <p className="said">{said}</p>}
        {knocked.length > 0 && <p className="said">{knockedText(knocked)}.</p>}
        {events?.map((event) => (
          <div key={event.id} className="entry">
            <span className="entry-date">{short.format(event.at.toDate())}</span>
            <span>{line(event, plan)}</span>
          </div>
        ))}
        {plan.needsHelp && active && <p className="hint">Your groups can see you asked for help.</p>}
        {plan.private && <p className="hint">Private. Friends can’t see what this is.</p>}
        {witnesses && <MyWitness plan={plan} witness={witness} />}
      </div>
      <div className="actions">
        <ErrorText>{action.error}</ErrorText>
        {active && (
          <>
            <Link className="btn btn-big" to={`/plans/${plan.id}/update`}>Add an update</Link>
          </>
        )}
        {plan.status === 'dropped' && (
          <button type="button" className="btn btn-big btn-sage" disabled={action.busy}
            onClick={() => void action.run(async () => {
              await act(db, person.uid, plan.id, { type: 'revived' })
              setRevived(true)
            })}>
            Bring it back
          </button>
        )}
        {plan.replacedBy && <Link className="btn" to={`/plans/${plan.replacedBy}`}>See the new plan</Link>}
        {/* Phones keep the rarer actions folded away; a laptop has room for them. */}
        <details className="more" open={wide || undefined}>
          <summary className="link">
            <span className="closed">More</span>
            <span className="opened">Less</span>
          </summary>
          <div className="actions-more">
        {active && (
          <>
            <button type="button" className="link" disabled={action.busy}
              onClick={() => void action.run(() =>
                setFocus(db, person.uid, focused ? null : plan.id, now, profile.groupIds))}>
              {focused ? 'Remove from focus' : 'Make this month’s focus'}
            </button>
            <div className="split">
              {!plan.needsHelp && (
                <button type="button" className="link" disabled={action.busy}
                  onClick={() => void action.run(() => act(db, person.uid, plan.id, { type: 'help' }))}>
                  Ask for help
                </button>
              )}
              {locked && <Link className="link" to={`/plans/${plan.id}/change`}>Change it</Link>}
              <Link className="link" to={`/plans/${plan.id}/drop`}>Drop it</Link>
            </div>
            <Confirm label="Mark as done" action="Mark as done"
              question="This finishes the plan. It stays on your record as done."
              onConfirm={() => act(db, person.uid, plan.id, { type: 'done' })} />
          </>
        )}
        <Link className="link" to={`/plans/${plan.id}/edit`}>
          {locked ? 'Who can see it' : 'Edit'}
        </Link>
        {!locked && (
          <Confirm label="Delete plan" action="Delete plan"
            question="It will be gone for good, from your record and your groups." onConfirm={remove} />
        )}
          </div>
        </details>
      </div>
    </main>
  )
}

export const PlanScreen = () => <PlanGate>{(plan) => <One plan={plan} />}</PlanGate>
