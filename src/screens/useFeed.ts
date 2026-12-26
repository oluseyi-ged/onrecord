import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import type { Ask, Cheer } from '../data/extras'
import { db } from '../firebase'
import type { Plan, PlanEvent } from '../plan'
import { errorMessage } from '../ui'

const estimate = { serverTimestamps: 'estimate' } as const

/** A group's plans, its latest 30 entries, and what's between you and friends, live while the screen is open. */
export function useFeed(gid: string, uid: string) {
  const [plans, setPlans] = useState<Map<string, Plan>>()
  const [events, setEvents] = useState<PlanEvent[]>()
  const [cheers, setCheers] = useState<Cheer[]>([])
  const [sent, setSent] = useState<Ask[]>([])
  const [received, setReceived] = useState<Ask[]>([])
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
    const stopAsks = ([['ownerId', setSent], ['friendId', setReceived]] as const).map(([side, set]) =>
      onSnapshot(
        query(collection(db, 'groups', gid, 'asks'), where(side, '==', uid)),
        (snap) => set(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Ask)),
        fail,
      ),
    )
    return () => {
      stopPlans()
      stopEvents()
      stopAsks.forEach((stop) => stop())
    }
  }, [gid, uid])

  // Only for the entries on screen, so none of them is ever cut off.
  const shown = events?.map((e) => e.id).join(' ')
  useEffect(() => {
    if (!shown) return
    return onSnapshot(
      query(collection(db, 'groups', gid, 'cheers'), where('eventId', 'in', shown.split(' '))),
      (snap) => setCheers(snap.docs.map((d) => d.data() as Cheer)),
      (e) => setError(errorMessage(e)),
    )
  }, [gid, shown])

  return { plans, events, cheers, sent, received, error }
}
