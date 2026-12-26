import { Link } from 'react-router'
import { countdown, fill, lastSeenText, liveliness, PLAN_LIMITS, progressText, YEAR_LOCK } from '../plan'
import { useMe } from '../session'
import { ErrorText } from '../ui'
import { useNow } from './useNow'
import { usePlans } from './usePlans'

export function Home() {
  const { person } = useMe()
  const { plans, error } = usePlans(person.uid)
  const now = useNow(1000)
  const active = plans?.filter((p) => p.status === 'active').length ?? 0

  return (
    <main className="screen">
      <header className="head">
        <h1>Your 2027</h1>
        <Link className="link" to="/settings">
          Settings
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
        {plans?.length === 0 && (
          <div className="empty">
            <p>Nothing on record yet. What’s one thing you want from 2027?</p>
          </div>
        )}
        {plans?.map((plan) => {
          const updated = plan.lastUpdateAt.toMillis()
          const tier = liveliness(updated, now)
          return (
            <Link key={plan.id} className={`plan-row tier-${tier}`} to={`/plans/${plan.id}`}>
              <span className="fill" style={{ width: `${fill(plan, now)}%` }} aria-hidden="true" />
              <span className="plan-title">{plan.title}</span>
              <span className="plan-meta">
                <span>
                  {progressText(plan, now)}
                  {plan.private && ', private'}
                </span>
                <span>{lastSeenText(updated, now)}</span>
              </span>
            </Link>
          )
        })}
      </div>
      <nav className="bar">
        <Link className="link" to="/friends">
          Friends
        </Link>
        {active < PLAN_LIMITS.active ? (
          <Link className="btn" to="/plans/new">
            Add a plan
          </Link>
        ) : (
          <span className="plan-meta">{PLAN_LIMITS.active} active plans, the most</span>
        )}
      </nav>
    </main>
  )
}
