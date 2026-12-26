import { Link } from 'react-router'
import { focusedPlan } from '../data/extras'
import { countdown, PLAN_LIMITS, YEAR_LOCK, type Plan } from '../plan'
import { REVIEW_OPENS } from '../review'
import { useMe } from '../session'
import { ErrorText } from '../ui'
import { isQuiet, knockedText, standing, useKnocks } from './Knocking'
import { PlanRow } from './PlanRow'
import { RollCallStrip } from './RollCall'
import { useWitnesses, waitingFor, witnessFor } from './Witnessing'
import { useNow } from './useNow'
import { usePlans } from './usePlans'

export function Home() {
  const { person, profile } = useMe()
  const { plans, error } = usePlans(person.uid)
  const { knocks = [], error: knockError } = useKnocks('ownerId', person.uid)
  const now = useNow(1000)
  const { witnesses, error: witnessError } = useWitnesses('ownerId', person.uid)
  const knocked = (p: Plan) => {
    const since = isQuiet(p, now) ? standing(knocks, p, p.id) : []
    return since.length ? knockedText(since) : undefined
  }
  const active = plans?.filter((p) => p.status === 'active').length ?? 0
  // A replaced plan shows as a struck line above the one that took its place.
  const focus = focusedPlan(profile.focus, now)
  const focused = (p: Plan) => p.id === focus && p.status === 'active'
  const shown = plans?.filter((p) => p.status !== 'changed').sort((a, b) => Number(focused(b)) - Number(focused(a)))

  return (
    <main className="screen">
      <header className="head">
        <h1>Your 2027</h1>
        <Link className="link" to="/letter">
          Your letter
        </Link>
      </header>
      <div className="rows">
        {now < YEAR_LOCK && !!plans?.length && (
          <Link className="lock-strip" to="/lock-in">
            <span>Locks in</span>
            <span className="clock">{countdown(YEAR_LOCK - now)}</span>
          </Link>
        )}
        {(error ?? knockError ?? witnessError) && (
          <div className="row"><ErrorText>{error ?? knockError ?? witnessError}</ErrorText></div>
        )}
        {now >= REVIEW_OPENS && (
          <Link className="lock-strip" to="/review">
            <span>Your year is ready</span>
            <span>Read it</span>
          </Link>
        )}
        <RollCallStrip now={now} />
        {!plans && !error && <p className="row" role="status">Loading…</p>}
        {shown?.length === 0 && (
          <div className="empty">
            <p>Nothing on record yet. What’s one thing you want from 2027?</p>
          </div>
        )}
        {shown?.map((plan) => (
          <PlanRow key={plan.id} plan={plan} now={now} to={`/plans/${plan.id}`} focus={focused(plan)} knocked={knocked(plan)}
            waiting={waitingFor(witnessFor(witnesses, plan), plan, now)}
            was={plans?.find((p) => p.id === plan.replaces)?.title} />
        ))}
        {!!shown?.length && (
          <p className="row">
            <Link className="link" to="/wall">See your year as a picture</Link>
          </p>
        )}
      </div>
      <nav className="bar">
        <Link className="link" to="/friends">
          Friends
        </Link>
        <Link className="link" to="/settings">
          Settings
        </Link>
        {active < PLAN_LIMITS.active ? (
          <Link className="btn" to="/plans/new">
            Add a plan
          </Link>
        ) : (
          <span className="plan-meta">{PLAN_LIMITS.active} active, the most</span>
        )}
      </nav>
    </main>
  )
}
