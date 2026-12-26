import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { db } from '../firebase'
import type { Plan, PlanEvent } from '../plan'
import { errorMessage } from '../ui'

const estimate = { serverTimestamps: 'estimate' } as const

/** A group's plans and its latest 30 entries, live while the screen is open. */
export function useFeed(gid: string) {
  const [plans, setPlans] = useState<Map<string, Plan>>()
  const [events, setEvents] = useState<PlanEvent[]>()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const fail = (e: unknown) => setError(errorMessage(e))
    const stopPlans = onSnapshot(
      collection(db, 'groups', gid, 'plans'),
      (snap) => setPlans(new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data(estimate) } as Plan]))),
      fail,
    )
    const stopEvents = onSnapshot(
      query(collection(db, 'groups', gid, 'events'), orderBy('at', 'desc'), limit(30)),
      (snap) => setEvents(snap.docs.map((d) => ({ id: d.id, ...d.data(estimate) }) as PlanEvent)),
      fail,
    )
    return () => {
      stopPlans()
      stopEvents()
    }
  }, [gid])

  return { plans, events, error }
}
