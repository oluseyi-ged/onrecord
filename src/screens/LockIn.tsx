import { useState } from 'react'
import { Link } from 'react-router'
import { countdown, YEAR_LOCK } from '../plan'
import { useMe } from '../session'
import { ErrorText, Loading } from '../ui'
import { useNow } from './useNow'
import { usePlans } from './usePlans'

export function LockIn() {
  const { person } = useMe()
  const { plans, error } = usePlans(person.uid)
  const now = useNow(1000)
  // Pressing the button is a moment, not a switch: plans stay editable until the lock.
  const [pressed, setPressed] = useState(false)
  const locked = now >= YEAR_LOCK

  if (error) return <main className="screen pad"><ErrorText>{error}</ErrorText></main>
  if (!plans) return <Loading />

  return (
    <main className="screen pad sage lockin">
      <div className="split-top">
        <Link className="link" to="/">
          Your 2027
        </Link>
        <span className="wordmark">31 December</span>
      </div>
      <div>
        <h1 className="display" aria-live="polite">
          {locked || pressed ? 'You’re on record.' : 'After midnight, nothing gets erased.'}
        </h1>
        <p>
          {locked
            ? 'You can still change or drop a plan. Your friends will just see that you did. A plan added from now stays editable for 24 hours.'
            : 'You can still change or drop a plan. Your friends will just see that you did. A plan added in the last day stays editable for 24 hours.'}
        </p>
      </div>
      <ul className="lock-list">
        {plans.filter((p) => p.status === 'active').map((plan) => (
          <li key={plan.id}>
            <span>{plan.title}</span>
            {!locked && (
              <Link className="link" to={`/plans/${plan.id}/edit`}>
                Edit
              </Link>
            )}
          </li>
        ))}
      </ul>
      {!locked && (
        <div className="stack">
          <p className="split-top">
            <span>Locks in</span>
            <span className="clock clock-big">{countdown(YEAR_LOCK - now)}</span>
          </p>
          {plans.length === 0 ? (
            <Link className="btn btn-big" to="/plans/new">Add a plan</Link>
          ) : pressed ? (
            <Link className="btn btn-big" to="/">Back to your plans</Link>
          ) : (
            <button type="button" className="btn btn-record" onClick={() => setPressed(true)}>
              Put it on record
            </button>
          )}
        </div>
      )}
    </main>
  )
}
