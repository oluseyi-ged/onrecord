import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import type { Plan } from '../plan'
import { useMe } from '../session'
import { ErrorText, Loading } from '../ui'
import { usePlan } from './usePlans'

/** Loads the plan named in the address, then hands it over. */
export function PlanGate({ children }: { children: (plan: Plan) => ReactNode }) {
  const { planId = '' } = useParams()
  const { person } = useMe()
  const { plan, error } = usePlan(person.uid, planId)
  if (error) return <main className="screen pad"><ErrorText>{error}</ErrorText></main>
  if (plan === undefined) return <Loading />
  if (plan === null)
    return (
      <main className="screen pad">
        <p>That plan isn’t here.</p>
        <Link className="btn" to="/">Your 2027</Link>
      </main>
    )
  return <div key={plan.id} className="contents">{children(plan)}</div>
}
