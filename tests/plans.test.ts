import { readFileSync } from 'node:fs'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import * as groups from '../src/data/groups'
import * as plans from '../src/data/plans'
import type { PlanInput } from '../src/plan'

const RULES = readFileSync('firestore.rules', 'utf8')
const LOCK_LINE = /function yearLock\(\) \{.*\}/

/** The emulator uses real time, so "before" and "after" are two copies of the rules. */
const rulesWithLock = (year: number) => {
  expect(RULES).toMatch(LOCK_LINE)
  return RULES.replace(LOCK_LINE, `function yearLock() { return timestamp.date(${year}, 1, 1); }`)
}

let env: RulesTestEnvironment
const load = async (year: number) => {
  env = await initializeTestEnvironment({ projectId: 'demo-onrecord', firestore: { rules: rulesWithLock(year) } })
  await env.clearFirestore()
}

const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore
const person = (uid: string): groups.Person => ({ uid, name: uid, photo: null })
const admin = (fn: (db: Firestore) => Promise<unknown>) =>
  env.withSecurityRulesDisabled((c) => fn(c.firestore() as unknown as Firestore).then(() => undefined))
const signUp = async (uid: string) => {
  await groups.createProfile(as(uid), person(uid))
  return as(uid)
}
const join = async (owner: Firestore, ownerId: string, gid: string, uid: string) => {
  const { code } = await groups.createInvite(owner, person(ownerId), gid)
  const db = await signUp(uid)
  await groups.joinGroup(db, person(uid), (await groups.loadInvite(db, code))!)
  return db
}

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  title: 'Run a 10k', why: 'Stairs', type: 'number', target: 10, unit: 'km', current: 0,
  finishBy: '2027-06-30', private: false, groupIds: [], ...over,
})
const hoursAgo = (h: number) => Timestamp.fromMillis(Date.now() - h * 3_600_000)
const age = (id: string, hours: number) =>
  admin((db) => updateDoc(doc(db, 'users/ada/plans', id), { createdAt: hoursAgo(hours) }))
const read = async (path: string) => {
  let data: Record<string, unknown> | undefined
  await admin(async (db) => (data = (await getDoc(doc(db, path))).data()))
  return data
}
const everythingUnder = async (gid: string) => {
  const found: unknown[] = []
  await admin(async (db) => {
    for (const sub of ['plans', 'events', 'members'])
      found.push(...(await getDocs(collection(db, 'groups', gid, sub))).docs.map((d) => d.data()))
    found.push((await getDoc(doc(db, 'groups', gid))).data())
  })
  return JSON.stringify(found)
}

afterAll(() => env.cleanup())

describe('before the lock', () => {
  beforeAll(() => load(2100))
  beforeEach(() => env.clearFirestore())

  test('a plan can be created, edited and deleted', async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const id = await plans.createPlan(ada, 'ada', input({ groupIds: [gid] }))
    await plans.updatePlan(ada, 'ada', id, input({ title: 'Run a 5k', target: 5, groupIds: [gid] }))
    expect((await read(`groups/${gid}/plans/ada_${id}`))?.title).toBe('Run a 5k')
    await plans.deletePlan(ada, 'ada', id)
    expect(await read(`users/ada/plans/${id}`)).toBeUndefined()
    expect(await read(`users/ada/plans/${id}/events/created`)).toBeUndefined()
    expect(await read(`groups/${gid}/plans/ada_${id}`)).toBeUndefined()
    expect(await read(`groups/${gid}/events/ada_${id}_created`)).toBeUndefined()
  })

  test('all three types are accepted and bad values are not', async () => {
    const ada = await signUp('ada')
    await assertSucceeds(plans.createPlan(ada, 'ada', input()))
    await assertSucceeds(plans.createPlan(ada, 'ada', input({ type: 'weekly' })))
    await assertSucceeds(plans.createPlan(ada, 'ada', input({ type: 'simple', current: 50 })))
    await assertFails(plans.createPlan(ada, 'ada', input({ type: 'simple', current: 100 })))
    await assertFails(plans.createPlan(ada, 'ada', input({ target: 0 })))
    await assertFails(plans.createPlan(ada, 'ada', input({ title: 'x' })))
    await assertFails(plans.createPlan(ada, 'ada', input({ title: 'x'.repeat(61) })))
    await assertFails(plans.createPlan(ada, 'ada', input({ why: 'x'.repeat(201) })))
    await assertFails(plans.createPlan(ada, 'ada', input({ finishBy: 'soon' })))
  })

  test('only the owner reads or writes a plan', async () => {
    const ada = await signUp('ada')
    const id = await plans.createPlan(ada, 'ada', input())
    const eve = await signUp('eve')
    await assertFails(getDoc(doc(eve, 'users/ada/plans', id)))
    await assertFails(getDocs(collection(eve, 'users/ada/plans')))
    await assertFails(deleteDoc(doc(eve, 'users/ada/plans', id)))
    await assertFails(plans.createPlan(eve, 'ada', input()))
  })

  test('server time only, and no record fields can be set by hand', async () => {
    const ada = await signUp('ada')
    const id = await plans.createPlan(ada, 'ada', input())
    const ref = doc(ada, 'users/ada/plans', id)
    await assertFails(updateDoc(ref, { createdAt: hoursAgo(100) }))
    await assertFails(updateDoc(ref, { status: 'done' }))
    await assertFails(updateDoc(ref, { replaces: 'x' }))
    await assertFails(updateDoc(ref, { extra: 1 }))
  })

  test('an event cannot be edited, added to, or deleted on its own', async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const id = await plans.createPlan(ada, 'ada', input({ groupIds: [gid] }))
    const events = `users/ada/plans/${id}/events`
    await assertFails(updateDoc(doc(ada, events, 'created'), { at: serverTimestamp() }))
    await assertFails(deleteDoc(doc(ada, events, 'created')))
    await assertFails(setDoc(doc(ada, events, 'other'), { type: 'created', at: serverTimestamp(), ownerId: 'ada' }))
    await assertFails(updateDoc(doc(ada, `groups/${gid}/events/ada_${id}_created`), { type: 'done' }))
    await assertFails(deleteDoc(doc(ada, `groups/${gid}/events/ada_${id}_created`)))
  })

  test('the group copy must match the plan', async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const id = await plans.createPlan(ada, 'ada', input({ groupIds: [gid] }))
    await assertFails(updateDoc(doc(ada, 'groups', gid, 'plans', `ada_${id}`), { title: 'Something grander' }))
    await assertFails(updateDoc(doc(ada, 'users/ada/plans', id), { title: 'Changed quietly' }))
    await assertFails(deleteDoc(doc(ada, 'groups', gid, 'plans', `ada_${id}`)))
    await assertFails(deleteDoc(doc(ada, 'users/ada/plans', id)))
  })

  test('the largest case: 3 groups, swapped for 3 others, then deleted', async () => {
    const ada = await signUp('ada')
    const gids: string[] = []
    for (let i = 0; i < 5; i++) gids.push(await groups.createGroup(ada, person('ada'), `G${i}`))
    const id = await assertSucceeds(plans.createPlan(ada, 'ada', input({ groupIds: gids.slice(0, 3) })))
    await assertSucceeds(plans.updatePlan(ada, 'ada', id, input({ title: 'Edited', groupIds: gids.slice(2) })))
    await assertSucceeds(plans.deletePlan(ada, 'ada', id))
    await assertFails(plans.createPlan(ada, 'ada', input({ groupIds: gids.slice(0, 4) })))
  })

  test('a plan cannot be put in a group you are not in', async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const eve = await signUp('eve')
    await assertFails(plans.createPlan(eve, 'eve', input({ groupIds: [gid] })))
    const id = await plans.createPlan(eve, 'eve', input())
    await assertFails(updateDoc(doc(eve, 'users/eve/plans', id), { groupIds: [gid], shared: true }))
  })
})

describe('privacy', () => {
  beforeAll(() => load(2100))
  beforeEach(() => env.clearFirestore())

  const secret = input({ title: 'Secret surgery', why: 'Hidden reason', unit: 'stitches', private: true })

  test("a private plan's title is in no group document", async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const id = await plans.createPlan(ada, 'ada', { ...secret, groupIds: [gid] })
    await plans.updatePlan(ada, 'ada', id, { ...secret, title: 'Secret surgery II', groupIds: [gid] })
    const all = await everythingUnder(gid)
    for (const word of ['Secret', 'Hidden reason', 'stitches']) expect(all).not.toContain(word)
    expect(Object.keys((await read(`groups/${gid}/plans/ada_${id}`))!).sort()).toEqual(
      ['createdAt', 'ownerId', 'private', 'status', 'statusChangedAt'],
    )
  })

  test('a modified app cannot put private content in the copy', async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const id = await plans.createPlan(ada, 'ada', { ...secret, groupIds: [gid] })
    await assertFails(updateDoc(doc(ada, 'groups', gid, 'plans', `ada_${id}`), { title: 'Secret surgery' }))
  })

  test('private can be opened, but a shared plan cannot become private', async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const id = await plans.createPlan(ada, 'ada', { ...secret, groupIds: [gid] })
    await assertSucceeds(plans.updatePlan(ada, 'ada', id, { ...secret, private: false, groupIds: [gid] }))
    await assertFails(plans.updatePlan(ada, 'ada', id, { ...secret, groupIds: [gid] }))
    await assertSucceeds(plans.updatePlan(ada, 'ada', id, { ...secret, private: false }))
    await assertFails(plans.updatePlan(ada, 'ada', id, secret))
  })

  test('strangers and removed members cannot read plans or activity', async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const id = await plans.createPlan(ada, 'ada', input({ groupIds: [gid] }))
    const ben = await join(ada, 'ada', gid, 'ben')
    await assertSucceeds(getDocs(collection(ben, 'groups', gid, 'plans')))
    const eve = await signUp('eve')
    await assertFails(getDoc(doc(eve, 'groups', gid, 'plans', `ada_${id}`)))
    await assertFails(getDocs(collection(eve, 'groups', gid, 'events')))
    await groups.removeMember(ada, gid, 'ben')
    await assertFails(getDocs(collection(ben, 'groups', gid, 'plans')))
    await assertFails(getDocs(collection(ben, 'groups', gid, 'events')))
  })

  test('removing someone takes their plans out, and they can still edit and delete them', async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const ben = await join(ada, 'ada', gid, 'ben')
    const id = await plans.createPlan(ben, 'ben', input({ groupIds: [gid] }))
    await groups.removeMember(ada, gid, 'ben')
    expect(await read(`groups/${gid}/plans/ben_${id}`)).toBeUndefined()
    await assertSucceeds(plans.updatePlan(ben, 'ben', id, input({ title: 'Still mine', groupIds: [gid] })))
    await assertSucceeds(plans.deletePlan(ben, 'ben', id))
  })

  test('leaving removes your plans from that group only', async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const ben = await join(ada, 'ada', gid, 'ben')
    const other = await groups.createGroup(ben, person('ben'), 'Other')
    const id = await plans.createPlan(ben, 'ben', input({ groupIds: [gid, other] }))
    await groups.leaveGroup(ben, 'ben', gid)
    expect(await read(`groups/${gid}/plans/ben_${id}`)).toBeUndefined()
    expect(await read(`groups/${other}/plans/ben_${id}`)).toBeDefined()
    expect((await read(`users/ben/plans/${id}`))?.groupIds).toEqual([other])
  })

  test('nobody else can remove your copy', async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const ben = await join(ada, 'ada', gid, 'ben')
    const id = await plans.createPlan(ben, 'ben', input({ groupIds: [gid] }))
    await assertFails(deleteDoc(doc(ada, 'groups', gid, 'plans', `ben_${id}`)))
    const batch = writeBatch(ada)
    batch.update(doc(ada, 'groups', gid, 'plans', `ben_${id}`), { title: 'Edited by admin' })
    await assertFails(batch.commit())
  })
})

describe('found in review', () => {
  beforeAll(() => load(2100))
  beforeEach(() => env.clearFirestore())

  const withPlan = async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const id = await plans.createPlan(ada, 'ada', input({ groupIds: [gid] }))
    return { ada, gid, id }
  }

  test('an underscore cannot separate a plan from its group copy', async () => {
    const { ada, gid, id } = await withPlan()
    await assertFails(plans.createPlan(ada, 'ada', input({ groupIds: [gid] }), `${id}_x`))
    const copy = await read(`groups/${gid}/plans/ada_${id}`)
    await assertFails(setDoc(doc(ada, 'groups', gid, 'plans', `ada_${id}_ghost`), copy!))
  })

  test('leaving while keeping the copy does not let the plan drift from it', async () => {
    const { ada, gid, id } = await withPlan()
    const ben = await join(ada, 'ada', gid, 'ben')
    const mine = await plans.createPlan(ben, 'ben', input({ groupIds: [gid] }))
    const batch = writeBatch(ben)
    batch.delete(doc(ben, 'groups', gid, 'members', 'ben'))
    batch.update(doc(ben, 'groups', gid), { memberCount: 1, lastRemoved: 'ben' })
    await batch.commit()
    await assertFails(updateDoc(doc(ben, 'users/ben/plans', mine), { title: 'Changed quietly' }))
    expect(id).toBeTruthy()
  })

  test('a deleted group cannot be recreated to read its history', async () => {
    const { ada, gid } = await withPlan()
    await groups.leaveGroup(ada, 'ada', gid)
    const eve = await signUp('eve')
    const batch = writeBatch(eve)
    batch.set(doc(eve, 'groups', gid), {
      name: 'Again', adminId: 'eve', memberCount: 1, inviteEpoch: 0, lastRemoved: null, createdAt: serverTimestamp(),
    })
    batch.set(doc(eve, 'groups', gid, 'members', 'eve'), {
      uid: 'eve', name: 'eve', photo: null, joinedAt: serverTimestamp(), letterSealed: false, inviteCode: null,
    })
    batch.update(doc(eve, 'users/eve'), { groupIds: [gid] })
    await assertFails(batch.commit())
    await assertFails(setDoc(doc(eve, 'deletedGroups', 'someone-elses'), { at: serverTimestamp() }))
  })

  test('a plan and its first event live and die together', async () => {
    const { ada, gid, id } = await withPlan()
    const batch = writeBatch(ada)
    batch.delete(doc(ada, 'users/ada/plans', id))
    batch.delete(doc(ada, 'groups', gid, 'plans', `ada_${id}`))
    await assertFails(batch.commit())
  })

  test('taking a plan out of a group before the lock takes its entry too', async () => {
    const { ada, gid, id } = await withPlan()
    await plans.updatePlan(ada, 'ada', id, input())
    expect(await read(`groups/${gid}/events/ada_${id}_created`)).toBeUndefined()
  })

  test('rejoining, or resuming a leave, tidies stale plans', async () => {
    const { ada, gid } = await withPlan()
    const ben = await join(ada, 'ada', gid, 'ben')
    const mine = await plans.createPlan(ben, 'ben', input({ groupIds: [gid] }))
    await groups.removeMember(ada, gid, 'ben')
    await groups.loadMyGroups(ben, 'ben', [gid])
    expect((await read(`users/ben/plans/${mine}`))?.groupIds).toEqual([])
    const { code } = await groups.createInvite(ada, person('ada'), gid)
    await admin((db) => updateDoc(doc(db, 'users/ben/plans', mine), { groupIds: [gid] }))
    await groups.joinGroup(ben, person('ben'), (await groups.loadInvite(ben, code))!)
    expect((await read(`users/ben/plans/${mine}`))?.groupIds).toEqual([])
  })
})

describe('after the lock', () => {
  beforeAll(() => load(2000))
  beforeEach(() => env.clearFirestore())

  const locked = async (over: Partial<PlanInput> = {}) => {
    const ada = await signUp('ada')
    const id = await plans.createPlan(ada, 'ada', input(over))
    await age(id, 25)
    return { ada, id }
  }

  test('a delete and a title edit are refused, even sent directly', async () => {
    const { ada, id } = await locked()
    const ref = doc(ada, 'users/ada/plans', id)
    await assertFails(deleteDoc(ref))
    await assertFails(plans.deletePlan(ada, 'ada', id))
    await assertFails(updateDoc(ref, { title: 'Run a 1k' }))
    for (const change of [{ why: '' }, { target: 1 }, { finishBy: '2028-01-01' }, { current: 9 }, { createdAt: serverTimestamp() }])
      await assertFails(updateDoc(ref, change))
    await assertFails(deleteDoc(doc(ada, 'users/ada/plans', id, 'events', 'created')))
  })

  test('a plan made after the year lock can be undone for 24 hours, then not', async () => {
    const ada = await signUp('ada')
    const fresh = await plans.createPlan(ada, 'ada', input())
    await age(fresh, 23)
    await assertSucceeds(plans.updatePlan(ada, 'ada', fresh, input({ title: 'Still editable' })))
    await assertSucceeds(plans.deletePlan(ada, 'ada', fresh))
    const old = await plans.createPlan(ada, 'ada', input())
    await age(old, 25)
    await assertFails(plans.deletePlan(ada, 'ada', old))
  })

  test('a replacement plan cannot be deleted straight away', async () => {
    const ada = await signUp('ada')
    const id = await plans.createPlan(ada, 'ada', input())
    await admin((db) => updateDoc(doc(db, 'users/ada/plans', id), { replaces: 'earlier' }))
    await assertFails(plans.deletePlan(ada, 'ada', id))
  })

  test('a locked plan can be added to a group but not taken out', async () => {
    const { ada, id } = await locked()
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    await assertSucceeds(plans.updatePlan(ada, 'ada', id, input({ groupIds: [gid] })))
    await assertFails(plans.updatePlan(ada, 'ada', id, input()))
    await assertFails(plans.updatePlan(ada, 'ada', id, input({ title: 'Sneaky', groupIds: [gid] })))
    await assertFails(plans.updatePlan(ada, 'ada', id, input({ private: true, groupIds: [gid] })))
  })

  test('a locked private plan can be opened', async () => {
    const { ada, id } = await locked({ private: true })
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    await assertSucceeds(plans.updatePlan(ada, 'ada', id, input({ groupIds: [gid] })))
  })

  test('leaving a group still works with a locked plan in it', async () => {
    const ada = await signUp('ada')
    const gid = await groups.createGroup(ada, person('ada'), 'G')
    const id = await plans.createPlan(ada, 'ada', input({ groupIds: [gid] }))
    await age(id, 25)
    await assertSucceeds(groups.leaveGroup(ada, 'ada', gid))
    expect((await read(`users/ada/plans/${id}`))?.groupIds).toEqual([])
  })
})
