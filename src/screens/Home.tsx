import { Link } from 'react-router'
import { countdown, PLAN_LIMITS, YEAR_LOCK } from '../plan'
import { useMe } from '../session'
import { ErrorText } from '../ui'
import { PlanRow } from './PlanRow'
import { useNow } from './useNow'
import { usePlans } from './usePlans'

export function Home() {
  const { person } = useMe()
  const { plans, error } = usePlans(person.uid)
  const now = useNow(1000)
  const active = plans?.filter((p) => p.status === 'active').length ?? 0
  // A replaced plan shows as a struck line above the one that took its place.
  const shown = plans?.filter((p) => p.status !== 'changed')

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
        {error && <div className="row"><ErrorText>{error}</ErrorText></div>}
        {!plans && !error && <p className="row" role="status">Loading…</p>}
        {shown?.length === 0 && (
          <div className="empty">
            <p>Nothing on record yet. What’s one thing you want from 2027?</p>
          </div>
        )}
        {shown?.map((plan) => (
          <PlanRow key={plan.id} plan={plan} now={now} to={`/plans/${plan.id}`}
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
