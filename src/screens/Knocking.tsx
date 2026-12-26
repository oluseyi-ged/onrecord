import { onSnapshot } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { knock, knocksQuery, type Knock } from '../data/knocks'
import { db } from '../firebase'
import { liveliness, type Plan } from '../plan'
import { useMe } from '../session'
import { ErrorText, errorMessage, useAction } from '../ui'

export type PlanKnock = Knock & { planId: string }

export function useKnocks(side: 'ownerId' | 'knockerId', uid: string) {
  // Undefined until loaded, so a button never offers a knock that's already been made.
  const [knocks, setKnocks] = useState<PlanKnock[]>()
  const [error, setError] = useState<string | null>(null)
  useEffect(
    () =>
      onSnapshot(
        knocksQuery(db, side, uid),
        (snap) =>
          setKnocks(snap.docs.map((d) =>
            ({ ...d.data({ serverTimestamps: 'estimate' }), planId: d.ref.parent.parent!.id }) as PlanKnock)),
        (e) => setError(errorMessage(e)),
      ),
    [side, uid],
  )
  return { knocks, error }
}

export const isQuiet = (plan: Plan, now: number) =>
  plan.status === 'active' && !!plan.lastUpdateAt && liveliness(plan.lastUpdateAt.toMillis(), now) === 4

/** Any update clears knocks: only those since the plan last moved still stand. */
export const standing = (knocks: PlanKnock[], plan: Plan, planId: string) =>
  knocks.filter((k) => k.ownerId === plan.ownerId && k.planId === planId && !!plan.lastUpdateAt
    && k.at.toMillis() > plan.lastUpdateAt.toMillis())

export const knockedText = (knocks: PlanKnock[]) =>
  `${new Intl.ListFormat('en-GB').format(knocks.map((k) => k.name))} knocked`

export function KnockButton({ gid, plan, mine, now }: { gid: string; plan: Plan; mine: PlanKnock[]; now: number }) {
  const { person } = useMe()
  const action = useAction()
  const planId = plan.id.slice(plan.ownerId.length + 1)
  const knocked = standing(mine, plan, planId).some((k) => now - k.at.toMillis() < 7 * 86_400_000)
  return (
    <>
      <button type="button" className={knocked ? 'btn knock btn-sage' : 'btn knock'} disabled={knocked || action.busy}
        onClick={() => void action.run(() => knock(db, person, plan.ownerId, planId, gid))}>
        {knocked ? 'Knocked' : 'Knock knock'}
      </button>
      <ErrorText>{action.error}</ErrorText>
    </>
  )
}
