import {
  collection, deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Firestore,
  type WriteBatch,
} from 'firebase/firestore'
import { STATUS_EVENTS, type EventType, type Plan, type PlanEvent, type PlanInput } from '../plan'
import { withdrawAsk } from './asks'
import { dismissWitness, witnessRef } from './witness'

const planRef = (db: Firestore, uid: string, id: string) => doc(db, 'users', uid, 'plans', id)
const eventRef = (db: Firestore, uid: string, id: string, eventId = 'created') =>
  doc(db, 'users', uid, 'plans', id, 'events', eventId)
export const copyRef = (db: Firestore, gid: string, uid: string, id: string) =>
  doc(db, 'groups', gid, 'plans', `${uid}_${id}`)
const groupEventRef = (db: Firestore, gid: string, uid: string, id: string, eventId = 'created') =>
  doc(db, 'groups', gid, 'events', `${uid}_${id}_${eventId}`)

/** Every entry a group holds about one of your plans. */
const groupEntries = async (db: Firestore, gid: string, uid: string, id: string) =>
  (await getDocs(query(collection(db, 'groups', gid, 'events'), where('ownerId', '==', uid), where('planId', '==', id)))).docs

type Stored = Omit<Plan, 'id'>
type Writing = { [K in keyof Stored]: Stored[K] | ReturnType<typeof serverTimestamp> }

/** What a group may hold. A private plan's content never leaves its owner's documents. */
export function groupCopy(plan: Writing | Stored): Record<string, unknown> {
  const { ownerId, status, createdAt, statusChangedAt } = plan
  if (plan.private) return { ownerId, private: true, status, createdAt, statusChangedAt }
  const { groupIds: _groups, shared: _shared, ...open } = plan
  return open
}

/** Only the fields the rules allow, tidied the way they expect. */
const fields = (input: PlanInput): PlanInput => ({
  title: input.title.trim(),
  why: input.why.trim(),
  type: input.type,
  target: input.type === 'number' ? input.target : null,
  unit: input.type === 'number' ? (input.unit ?? '').trim() : null,
  current: input.type === 'weekly' ? 0 : input.current,
  finishBy: input.finishBy,
  private: input.private,
  groupIds: input.groupIds,
})

export const newPlanId = (db: Firestore, uid: string) => doc(collection(db, 'users', uid, 'plans')).id

function newPlan(uid: string, input: PlanInput, replaces: Plan | null = null): Writing {
  const at = serverTimestamp()
  const next = fields(input)
  const weeks = replaces?.weeks ?? []
  return {
    ...next,
    current: next.type === 'weekly' ? weeks.length : next.current,
    weeks,
    ownerId: uid,
    status: 'active',
    shared: input.groupIds.length > 0 || (replaces?.shared ?? false),
    replaces: replaces?.id ?? null,
    replacedBy: null,
    needsHelp: false,
    reason: null,
    createdAt: at,
    lastUpdateAt: at,
    statusChangedAt: at,
    lastEventId: 'created',
  }
}

/** Adds a plan, its first event, and a copy and entry for each group to a batch. */
function addPlan(db: Firestore, batch: WriteBatch, uid: string, id: string, plan: Writing) {
  const at = plan.createdAt
  batch.set(planRef(db, uid, id), plan)
  batch.set(eventRef(db, uid, id), { type: 'created', at, ownerId: uid })
  for (const gid of plan.groupIds as string[]) {
    batch.set(copyRef(db, gid, uid, id), groupCopy(plan))
    batch.set(groupEventRef(db, gid, uid, id), { type: 'created', at, ownerId: uid, planId: id })
  }
}

export async function createPlan(db: Firestore, uid: string, input: PlanInput, id = newPlanId(db, uid)) {
  const batch = writeBatch(db)
  addPlan(db, batch, uid, id, newPlan(uid, input))
  await batch.commit()
  return id
}

export type Action =
  | { type: 'update'; current?: number; week?: string; note?: string }
  | { type: 'help' | 'done' | 'revived' }
  | { type: 'dropped'; reason: string }

/** Writes one action: the plan, its event, and the copy and entry in every group. */
async function writeAction(
  db: Firestore,
  batch: WriteBatch,
  plan: Plan,
  eventId: string,
  type: EventType,
  patch: Record<string, unknown>,
  words: { note?: string; reason?: string } = {},
  extra: Record<string, unknown> = {},
) {
  const { id, ...stored } = plan
  const uid = plan.ownerId
  const at = serverTimestamp()
  const changed = { ...patch, lastEventId: eventId }
  const after = { ...stored, ...changed } as Stored
  batch.update(planRef(db, uid, id), changed)
  batch.set(eventRef(db, uid, id, eventId), { type, at, ownerId: uid, ...words, ...extra })
  const hidden = plan.private && !STATUS_EVENTS.includes(type)
  for (const gid of await stillIn(db, uid, plan.groupIds)) {
    batch.set(copyRef(db, gid, uid, id), groupCopy(after))
    if (hidden) continue
    const entry = { type, at, ownerId: uid, planId: id, ...(plan.private ? {} : words) }
    batch.set(groupEventRef(db, gid, uid, id, eventId), entry)
  }
}

export async function act(db: Firestore, uid: string, id: string, action: Action) {
  const plan = await loadPlan(db, uid, id)
  if (!plan) throw new Error('plan gone')
  const batch = writeBatch(db)
  const eventId = doc(collection(db, 'users', uid, 'plans', id, 'events')).id
  const now = serverTimestamp()
  if (action.type === 'update') {
    const note = action.note?.trim()
    const weeks = action.week ? [...(plan.weeks ?? []), action.week] : undefined
    const current = weeks?.length ?? action.current ?? plan.current
    const moved = current !== plan.current
    if (!moved && !note) throw new Error('nothing to add')
    await writeAction(db, batch, plan, action.week ?? eventId, moved ? 'progress' : 'note',
      { current, ...(weeks && { weeks }), needsHelp: false, lastUpdateAt: now }, note ? { note } : {}, moved ? { current } : {})
  } else if (action.type === 'help') {
    await writeAction(db, batch, plan, eventId, 'help', { needsHelp: true })
  } else if (action.type === 'done') {
    await writeAction(db, batch, plan, eventId, 'done',
      { status: 'done', needsHelp: false, statusChangedAt: now, lastUpdateAt: now })
  } else if (action.type === 'dropped') {
    const reason = action.reason.trim()
    await writeAction(db, batch, plan, eventId, 'dropped',
      { status: 'dropped', reason, needsHelp: false, statusChangedAt: now }, { reason })
  } else {
    await writeAction(db, batch, plan, eventId, 'revived',
      { status: 'active', reason: null, statusChangedAt: now, lastUpdateAt: now })
  }
  await batch.commit()
}

/** Replaces a plan with a new version, linked to the old one. Returns the new id. */
export async function changePlan(db: Firestore, uid: string, id: string, input: PlanInput, next = newPlanId(db, uid)) {
  const old = await loadPlan(db, uid, id)
  if (!old) throw new Error('plan gone')
  const groupIds = await stillIn(db, uid, input.groupIds)
  const batch = writeBatch(db)
  const eventId = doc(collection(db, 'users', uid, 'plans', id, 'events')).id
  await writeAction(db, batch, old, eventId, 'changed',
    { status: 'changed', replacedBy: next, needsHelp: false, statusChangedAt: serverTimestamp() },
    {}, { replacedBy: next })
  addPlan(db, batch, uid, next, newPlan(uid, { ...input, groupIds }, old))
  await batch.commit()
  return next
}

const toPlan = (id: string, data: object) => ({ id, ...data }) as Plan

export async function loadPlan(db: Firestore, uid: string, id: string): Promise<Plan | null> {
  const snap = await getDoc(planRef(db, uid, id))
  return snap.exists() ? toPlan(id, snap.data()) : null
}

export async function loadPlans(db: Firestore, uid: string): Promise<Plan[]> {
  const snap = await getDocs(collection(db, 'users', uid, 'plans'))
  return snap.docs.map((d) => toPlan(d.id, d.data()))
}

/** Your plans with every line of their history, for the year in review. */
export async function loadStory(db: Firestore, uid: string) {
  const plans = await loadPlans(db, uid)
  const histories = await Promise.all(plans.map(async (plan) =>
    (await getDocs(collection(db, 'users', uid, 'plans', plan.id, 'events'))).docs.map((d) =>
      ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id, planId: plan.id }) as PlanEvent)))
  return { plans, events: histories.flat() }
}

/** Groups the person is still in, out of the ones listed. */
async function stillIn(db: Firestore, uid: string, gids: string[]) {
  const found = await Promise.all(gids.map((gid) => getDoc(doc(db, 'groups', gid, 'members', uid))))
  return gids.filter((_, i) => found[i].exists())
}

/** Saves an edit. The rules refuse anything the lock no longer allows. */
export async function updatePlan(db: Firestore, uid: string, id: string, input: PlanInput) {
  const before = await loadPlan(db, uid, id)
  if (!before) throw new Error('plan gone')
  const member = await stillIn(db, uid, [...new Set([...input.groupIds, ...before.groupIds])])
  const groupIds = input.groupIds.filter((gid) => member.includes(gid))
  const next = { ...fields(input), groupIds, shared: before.shared || groupIds.length > 0 }
  // Ticks only move by ticking.
  if (next.type === 'weekly') next.current = before.weeks?.length ?? 0
  const { id: _id, ...stored } = before
  const after: Stored = { ...stored, ...next }

  const batch = writeBatch(db)
  batch.update(planRef(db, uid, id), next as Record<string, unknown>)
  for (const gid of groupIds) batch.set(copyRef(db, gid, uid, id), groupCopy(after))
  const removed = before.groupIds.filter((gid) => !groupIds.includes(gid))
  for (const gid of removed) batch.delete(copyRef(db, gid, uid, id))
  // Taken out before the lock: its entries go too.
  for (const gid of removed.filter((g) => member.includes(g))) {
    for (const entry of await groupEntries(db, gid, uid, id)) batch.delete(entry.ref)
  }
  await batch.commit()
  for (const gid of removed) await withdrawAsk(db, gid, `${uid}_${id}`)
}

/** Only possible before the plan locks. */
export async function deletePlan(db: Firestore, uid: string, id: string) {
  const plan = await loadPlan(db, uid, id)
  if (!plan) return
  const batch = writeBatch(db)
  batch.delete(planRef(db, uid, id))
  const history = await getDocs(collection(db, 'users', uid, 'plans', id, 'events'))
  for (const event of history.docs) batch.delete(event.ref)
  for (const gid of plan.groupIds) batch.delete(copyRef(db, gid, uid, id))
  for (const gid of await stillIn(db, uid, plan.groupIds)) {
    for (const entry of await groupEntries(db, gid, uid, id)) batch.delete(entry.ref)
  }
  await batch.commit()
  for (const gid of plan.groupIds) await withdrawAsk(db, gid, `${uid}_${id}`)
  await dismissWitness(db, uid, id)
  await deleteDoc(witnessRef(db, uid, id, 'talk'))
}

/** Adds the removal of someone's plan copies to a batch that takes them out of a group. */
export async function dropCopies(db: Firestore, batch: WriteBatch, gid: string, uid: string) {
  const copies = await getDocs(query(collection(db, 'groups', gid, 'plans'), where('ownerId', '==', uid)))
  for (const copy of copies.docs) batch.delete(copy.ref)
}

/** Takes a group you're no longer in off your own plans. Safe to run again. */
export async function unlistGroup(db: Firestore, uid: string, gid: string) {
  const plans = (await loadPlans(db, uid)).filter((p) => p.groupIds.includes(gid))
  for (const plan of plans) {
    const groupIds = await stillIn(db, uid, plan.groupIds.filter((other) => other !== gid))
    const batch = writeBatch(db)
    batch.update(planRef(db, uid, plan.id), { groupIds })
    const { id, ...stored } = { ...plan, groupIds }
    for (const other of plan.groupIds) {
      if (groupIds.includes(other)) batch.set(copyRef(db, other, uid, id), groupCopy(stored))
      else batch.delete(copyRef(db, other, uid, id))
    }
    await batch.commit()
  }
}
