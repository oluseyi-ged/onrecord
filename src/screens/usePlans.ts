import { collection, doc, onSnapshot } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { db, watchDoc } from '../firebase'
import type { Plan } from '../plan'
import { errorMessage } from '../ui'

const estimate = { serverTimestamps: 'estimate' } as const

/** Your plans, live, in the order you added them. */
export function usePlans(uid: string) {
  const [plans, setPlans] = useState<Plan[]>()
  const [error, setError] = useState<string | null>(null)
  useEffect(
    () =>
      onSnapshot(
        collection(db, 'users', uid, 'plans'),
        (snap) =>
          setPlans(
            snap.docs
              .map((d) => ({ id: d.id, ...d.data(estimate) }) as Plan)
              .sort((a, b) => a.createdAt.toMillis() - b.createdAt.toMillis()),
          ),
        (e) => setError(errorMessage(e)),
      ),
    [uid],
  )
  return { plans, error }
}

/** `plan` is null once it has been deleted or never existed. */
export function usePlan(uid: string, planId: string) {
  const [plan, setPlan] = useState<Plan | null>()
  const [error, setError] = useState<string | null>(null)
  useEffect(
    () =>
      watchDoc(
        doc(db, 'users', uid, 'plans', planId),
        (snap) => setPlan(snap.exists() ? ({ id: planId, ...snap.data(estimate) } as Plan) : null),
        (e) => setError(errorMessage(e)),
      ),
    [uid, planId],
  )
  return { plan, error }
}
