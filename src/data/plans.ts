import {
  collection,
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
import type { Plan, PlanInput } from '../plan'

const planRef = (db: Firestore, uid: string, id: string) => doc(db, 'users', uid, 'plans', id)
const eventRef = (db: Firestore, uid: string, id: string) => doc(db, 'users', uid, 'plans', id, 'events', 'created')
export const copyRef = (db: Firestore, gid: string, uid: string, id: string) =>
  doc(db, 'groups', gid, 'plans', `${uid}_${id}`)
const groupEventRef = (db: Firestore, gid: string, uid: string, id: string) =>
  doc(db, 'groups', gid, 'events', `${uid}_${id}_created`)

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

/** The plan, its first event, and a copy and event for each group, all or nothing. */
export async function createPlan(db: Firestore, uid: string, input: PlanInput, id = newPlanId(db, uid)) {
  const at = serverTimestamp()
  const plan: Writing = {
    ...fields(input),
    ownerId: uid,
    status: 'active',
    shared: input.groupIds.length > 0,
    replaces: null,
    replacedBy: null,
    needsHelp: false,
    reason: null,
    createdAt: at,
    lastUpdateAt: at,
    statusChangedAt: at,
    lastEventId: 'created',
  }
  const batch = writeBatch(db)
  batch.set(planRef(db, uid, id), plan)
  batch.set(eventRef(db, uid, id), { type: 'created', at, ownerId: uid })
  for (const gid of plan.groupIds as string[]) {
    batch.set(copyRef(db, gid, uid, id), groupCopy(plan))
    batch.set(groupEventRef(db, gid, uid, id), { type: 'created', at, ownerId: uid, planId: id })
  }
  await batch.commit()
  return id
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
  const { id: _id, ...stored } = before
  const after: Stored = { ...stored, ...next }

  const batch = writeBatch(db)
  batch.update(planRef(db, uid, id), next as Record<string, unknown>)
  for (const gid of groupIds) batch.set(copyRef(db, gid, uid, id), groupCopy(after))
  const removed = before.groupIds.filter((gid) => !groupIds.includes(gid))
  for (const gid of removed) batch.delete(copyRef(db, gid, uid, id))
  // Taken out before the lock: its "added a plan" entry goes too.
  const entries = await Promise.all(
    removed.filter((gid) => member.includes(gid)).map((gid) => getDoc(groupEventRef(db, gid, uid, id))),
  )
  for (const entry of entries) if (entry.exists()) batch.delete(entry.ref)
  await batch.commit()
}

/** Only possible before the plan locks. */
export async function deletePlan(db: Firestore, uid: string, id: string) {
  const plan = await loadPlan(db, uid, id)
  if (!plan) return
  const member = await stillIn(db, uid, plan.groupIds)
  const batch = writeBatch(db)
  batch.delete(planRef(db, uid, id))
  batch.delete(eventRef(db, uid, id))
  for (const gid of plan.groupIds) batch.delete(copyRef(db, gid, uid, id))
  // Only groups it was created in have an entry to remove.
  const entries = await Promise.all(member.map((gid) => getDoc(groupEventRef(db, gid, uid, id))))
  for (const entry of entries) if (entry.exists()) batch.delete(entry.ref)
  await batch.commit()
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
