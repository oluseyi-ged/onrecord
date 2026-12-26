import { useState } from 'react'
import { Link } from 'react-router'
import { act } from '../data/plans'
import { db } from '../firebase'
import { isLocked, PLAN_LIMITS, type Plan } from '../plan'
import { useMe } from '../session'
import { ErrorText, TextArea, useAction } from '../ui'
import { PlanGate } from './PlanGate'
import { day } from './PlanRow'
import { useNow } from './useNow'

const month = new Intl.DateTimeFormat('en-GB', { month: 'long' })

function Drop({ plan }: { plan: Plan }) {
  const { person } = useMe()
  const now = useNow()
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [justDropped, setJustDropped] = useState(false)
  const [revived, setRevived] = useState(false)
  const { busy, error, run } = useAction()
  const dropped = plan.status === 'dropped'
  const short = reason.trim().length < PLAN_LIMITS.reasonMin

  function drop() {
    setTried(true)
    if (short) return
    void run(async () => {
      await act(db, person.uid, plan.id, { type: 'dropped', reason })
      setJustDropped(true)
    })
  }

  return (
    <main className="screen pad drop">
      <Link className="link back" to={`/plans/${plan.id}`}>
        Back
      </Link>
      <h1 className="display drop-title">
        {dropped ? <s className={justDropped ? 'strike draw' : 'strike'}>{plan.title}</s>
          : <span className={revived ? 'lift' : undefined}>{plan.title}</span>}
      </h1>
      {dropped ? (
        <>
          <div className="stack" role="status">
            <p className="big">Dropped {day.format(plan.statusChangedAt.toDate())}.</p>
            <p>
              Thanks for being honest about it.
              {plan.groupIds.length > 0 &&
                (plan.private ? ' Your friends can’t see your reason.' : ' Your friends can see your reason.')}
            </p>
            <ErrorText>{error}</ErrorText>
          </div>
          <button type="button" className="btn btn-big btn-sage" disabled={busy}
            onClick={() => void run(async () => {
              await act(db, person.uid, plan.id, { type: 'revived' })
              setRevived(true)
            })}>
            Bring it back
          </button>
        </>
      ) : plan.status !== 'active' ? (
        <p>Only an active plan can be dropped.</p>
      ) : (
        <>
          <div className="stack">
            <p>Dropping it is allowed. It stays on your record with the date and your reason, and you can bring it back any time.</p>
            {plan.why && <p className="said">In {month.format(plan.createdAt.toDate())} you said: “{plan.why}”</p>}
            <TextArea id="reason" label="What happened?" rows={3} maxLength={PLAN_LIMITS.note} value={reason}
              onChange={(e) => setReason(e.target.value)}
              error={tried && short ? 'Write at least 3 characters.' : null} />
            <div className="split">
              {!plan.needsHelp && (
                <button type="button" className="link" disabled={busy}
                  onClick={() => void run(() => act(db, person.uid, plan.id, { type: 'help' }))}>
                  Ask for help first
                </button>
              )}
              {plan.needsHelp && <span className="hint">You’ve asked for help.</span>}
              <Link className="link" to={`/plans/${plan.id}/${isLocked(plan, now) ? 'change' : 'edit'}`}>
                Change it instead
              </Link>
            </div>
            <ErrorText>{error}</ErrorText>
          </div>
          <button type="button" className="btn btn-record" disabled={busy} onClick={drop}>
            Drop it on record
          </button>
        </>
      )}
    </main>
  )
}

export const DropScreen = () => <PlanGate>{(plan) => <Drop plan={plan} />}</PlanGate>
