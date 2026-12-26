import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { deletePlan } from '../data/plans'
import { db } from '../firebase'
import { fill, isLocked, progressText } from '../plan'
import { useMe } from '../session'
import { Confirm, ErrorText, Loading } from '../ui'
import { useNow } from './useNow'
import { usePlan } from './usePlans'

const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const finish = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

export function PlanScreen() {
  const { planId = '' } = useParams()
  const { person } = useMe()
  const navigate = useNavigate()
  const { plan, error } = usePlan(person.uid, planId)
  const now = useNow()
  const [deleting, setDeleting] = useState(false)

  if (error) return <main className="screen pad"><ErrorText>{error}</ErrorText></main>
  if (plan === undefined || deleting) return <Loading />
  if (plan === null)
    return (
      <main className="screen pad">
        <p>That plan isn’t here.</p>
        <Link className="btn" to="/">Your 2027</Link>
      </main>
    )
  const locked = isLocked(plan, now)

  async function remove() {
    await deletePlan(db, person.uid, planId)
    setDeleting(true)
    await navigate('/', { replace: true })
  }

  return (
    <main className="screen">
      <header className="plan-head">
        <span className="fill" style={{ width: `${fill(plan, now)}%` }} aria-hidden="true" />
        <Link className="link" to="/">
          Your 2027
        </Link>
        <h1>{plan.title}</h1>
        <p>
          <span>{progressText(plan, now)}</span>
          <span>By {finish.format(new Date(plan.finishBy))}</span>
        </p>
      </header>
      <div className="history">
        <div className="entry">
          <span className="entry-date">{short.format(plan.createdAt.toDate())}</span>
          <span>Added.{plan.why && ` “${plan.why}”`}</span>
        </div>
        {plan.private && <p className="hint">Private. Friends can’t see what this is.</p>}
      </div>
      <div className="actions">
        <Link className="btn btn-big" to={`/plans/${plan.id}/edit`}>
          {locked ? 'Who can see it' : 'Edit'}
        </Link>
        {!locked && (
          <Confirm label="Delete plan" action="Delete plan"
            question="It will be gone for good, from your record and your groups." onConfirm={remove} />
        )}
      </div>
    </main>
  )
}
