// One plan a whole group can get in on. Every change goes with a line in its history.
import { collection, doc, getDocs, serverTimestamp, writeBatch, type Firestore, type Timestamp } from 'firebase/firestore'
import type { Person } from './groups'

export interface Together {
  id: string
  title: string
  target: number | null
  unit: string | null
  finishBy: string
  current: number
  done: boolean
  inIds: string[]
  createdBy: string | null
  createdAt: Timestamp
  lastUpdateAt: Timestamp
}

export interface TogetherEvent {
  id: string
  type: 'proposed' | 'joined' | 'left' | 'progress' | 'note' | 'done'
  ownerId: string
  name: string
  at: Timestamp
  note?: string
  reason?: string
  current?: number
}

const planRef = (db: Firestore, gid: string, id: string) => doc(db, 'groups', gid, 'together', id)
const eventsOf = (db: Firestore, gid: string, id: string) => collection(db, 'groups', gid, 'together', id, 'events')

export async function propose(
  db: Firestore,
  gid: string,
  by: Person,
  input: { title: string; target: number | null; unit: string; finishBy: string },
) {
  const ref = doc(collection(db, 'groups', gid, 'together'))
  const at = serverTimestamp()
  const batch = writeBatch(db)
  batch.set(ref, {
    title: input.title.trim(),
    target: input.target,
    unit: input.target === null ? null : input.unit.trim(),
    finishBy: input.finishBy,
    current: 0,
    done: false,
    inIds: [by.uid],
    createdBy: by.uid,
    createdAt: at,
    lastUpdateAt: at,
    lastEventId: 'proposed',
  })
  batch.set(doc(eventsOf(db, gid, ref.id), 'proposed'), { type: 'proposed', ownerId: by.uid, name: by.name, at })
  await batch.commit()
  return ref.id
}

export type Move =
  | { type: 'joined' | 'done' }
  | { type: 'left'; reason: string }
  | { type: 'progress'; current: number; note?: string }
  | { type: 'note'; note: string }

export async function move(db: Firestore, gid: string, plan: Together, by: Person, step: Move) {
  const event = doc(eventsOf(db, gid, plan.id))
  const at = serverTimestamp()
  const patch: Record<string, unknown> = { lastEventId: event.id }
  const words: Record<string, unknown> = {}
  if (step.type === 'joined') patch.inIds = [...plan.inIds, by.uid]
  if (step.type === 'left') {
    patch.inIds = plan.inIds.filter((uid) => uid !== by.uid)
    words.reason = step.reason.trim()
  }
  if (step.type === 'done') Object.assign(patch, { done: true, lastUpdateAt: at })
  if (step.type === 'progress' || step.type === 'note') {
    patch.lastUpdateAt = at
    if (step.note?.trim()) words.note = step.note.trim()
  }
  if (step.type === 'progress') patch.current = words.current = step.current
  const batch = writeBatch(db)
  batch.update(planRef(db, gid, plan.id), patch)
  batch.set(event, { type: step.type, ownerId: by.uid, name: by.name, at, ...words })
  await batch.commit()
}

/** Only its proposer, and only before it locks. */
export async function withdrawTogether(db: Firestore, gid: string, id: string) {
  const events = await getDocs(eventsOf(db, gid, id))
  const batch = writeBatch(db)
  for (const event of events.docs) batch.delete(event.ref)
  batch.delete(planRef(db, gid, id))
  await batch.commit()
}
