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
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import * as groups from '../src/data/groups'
import * as letter from '../src/data/letter'
import * as plans from '../src/data/plans'
import type { PlanInput } from '../src/plan'
import { vault } from './vault'

const RULES = readFileSync('firestore.rules', 'utf8')

/** The emulator uses real time, so later moments are tried by moving the dates in a copy of the rules. */
const moved = (dates: Record<string, string>) =>
  Object.entries(dates).reduce((rules, [name, date]) => {
    const line = new RegExp(`function ${name}\\(\\) \\{.*\\}`)
    expect(rules).toMatch(line)
    return rules.replace(line, `function ${name}() { return ${date}; }`)
  }, RULES)

let env: RulesTestEnvironment
const load = async (dates: Record<string, string> = {}) => {
  env = await initializeTestEnvironment({ projectId: 'demo-onrecord', firestore: { rules: moved(dates) } })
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
const list = async (path: string) => {
  let found: Record<string, unknown>[] = []
  await admin(async (db) => (found = (await getDocs(collection(db, path))).docs.map((d) => d.data())))
  return found
}
const read = async (path: string) => {
  let data: Record<string, unknown> | undefined
  await admin(async (db) => (data = (await getDoc(doc(db, path))).data()))
  return data
}
const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  title: 'Run a 10k', why: 'Stairs', type: 'number', target: 10, unit: 'km', current: 0,
  finishBy: '2027-06-30', private: false, groupIds: [], ...over,
})
/** ada with a plan in `count` groups. */
const setup = async (over: Partial<PlanInput> = {}, count = 1) => {
  const ada = await signUp('ada')
  const gids: string[] = []
  for (let i = 0; i < count; i++) gids.push(await groups.createGroup(ada, person('ada'), `G${i}`))
  const id = await plans.createPlan(ada, 'ada', input({ groupIds: gids, ...over }))
  return { ada, gids, gid: gids[0], id }
}
const eventTypes = async (id: string) => (await list(`users/ada/plans/${id}/events`)).map((e) => e.type).sort()
const drop = { type: 'dropped', reason: 'I hate mornings.' } as const

afterAll(() => env.cleanup())

describe('the record', () => {
  beforeAll(() => load())
  beforeEach(() => env.clearFirestore())

  test('a drop needs a reason of 3 to 280 characters', async () => {
    const { ada, id } = await setup()
    for (const reason of ['', 'no', 'x'.repeat(281)])
      await assertFails(plans.act(ada, 'ada', id, { type: 'dropped', reason }))
    await assertSucceeds(plans.act(ada, 'ada', id, { type: 'dropped', reason: 'Work is mad.\nBack in July.' }))
  })

  test('a drop without an event is refused', async () => {
    const { ada, gid, id } = await setup()
    const patch = { status: 'dropped', reason: 'No time', statusChangedAt: serverTimestamp() }
    await assertFails(updateDoc(doc(ada, 'users/ada/plans', id), patch))
    const batch = writeBatch(ada)
    batch.update(doc(ada, 'users/ada/plans', id), patch)
    batch.update(doc(ada, 'groups', gid, 'plans', `ada_${id}`), patch)
    await assertFails(batch.commit())
  })

  test('a drop that leaves a group uninformed is refused', async () => {
    const { ada, id } = await setup()
    const batch = writeBatch(ada)
    batch.update(doc(ada, 'users/ada/plans', id), {
      status: 'dropped', reason: 'No time', statusChangedAt: serverTimestamp(), lastEventId: 'e1',
    })
    batch.set(doc(ada, 'users/ada/plans', id, 'events', 'e1'), {
      type: 'dropped', reason: 'No time', at: serverTimestamp(), ownerId: 'ada',
    })
    await assertFails(batch.commit())
  })

  test('history cannot be edited, deleted or added to on its own', async () => {
    const { ada, id } = await setup()
    await plans.act(ada, 'ada', id, drop)
    const events = await getDocs(collection(ada, 'users/ada/plans', id, 'events'))
    for (const event of events.docs) {
      await assertFails(updateDoc(event.ref, { reason: 'Something nicer' }))
      await assertFails(deleteDoc(event.ref))
    }
    await assertFails(setDoc(doc(ada, 'users/ada/plans', id, 'events', 'extra'),
      { type: 'done', at: serverTimestamp(), ownerId: 'ada' }))
  })

  test('drop, bring back and drop again all stay', async () => {
    const { ada, id } = await setup()
    await plans.act(ada, 'ada', id, drop)
    await plans.act(ada, 'ada', id, { type: 'revived' })
    await plans.act(ada, 'ada', id, { type: 'dropped', reason: 'Second time.' })
    expect(await eventTypes(id)).toEqual(['created', 'dropped', 'dropped', 'revived'])
  })

  test('only the listed moves are possible', async () => {
    const { ada, id } = await setup()
    await assertFails(plans.act(ada, 'ada', id, { type: 'revived' }))
    await plans.act(ada, 'ada', id, { type: 'done' })
    await assertFails(plans.act(ada, 'ada', id, drop))
    await assertFails(plans.act(ada, 'ada', id, { type: 'revived' }))
    await assertFails(plans.act(ada, 'ada', id, { type: 'update', current: 3 }))
    await assertFails(plans.changePlan(ada, 'ada', id, input()))
  })

  test('updates move progress both ways and clear a request for help', async () => {
    const { ada, gid, id } = await setup()
    await plans.act(ada, 'ada', id, { type: 'update', current: 6, note: 'Legs are dead.' })
    await plans.act(ada, 'ada', id, { type: 'help' })
    expect((await read(`groups/${gid}/plans/ada_${id}`))?.needsHelp).toBe(true)
    await plans.act(ada, 'ada', id, { type: 'update', current: 4 })
    const plan = await read(`users/ada/plans/${id}`)
    expect([plan?.current, plan?.needsHelp]).toEqual([4, false])
    await assertFails(plans.act(ada, 'ada', id, { type: 'update', note: 'x'.repeat(281) }))
  })

  test('changing makes a linked plan that cannot be deleted', async () => {
    const { ada, gid, id } = await setup()
    const next = await plans.changePlan(ada, 'ada', id, input({ title: 'Run a 5k', target: 5, groupIds: [gid] }))
    expect((await read(`users/ada/plans/${id}`))?.status).toBe('changed')
    expect((await read(`users/ada/plans/${id}`))?.replacedBy).toBe(next)
    expect((await read(`users/ada/plans/${next}`))?.replaces).toBe(id)
    await assertFails(plans.deletePlan(ada, 'ada', next))
    await assertFails(plans.updatePlan(ada, 'ada', next, input({ title: 'Run a 1k', groupIds: [gid] })))
  })

  test('a change cannot hide the goal from anyone who saw it', async () => {
    const { ada, gid, id } = await setup()
    await assertFails(plans.changePlan(ada, 'ada', id, input({ groupIds: [] })))
    await assertFails(plans.changePlan(ada, 'ada', id, input({ private: true, groupIds: [gid] })))
  })

  test('a plan cannot claim to replace another without changing it', async () => {
    const { ada, id } = await setup()
    await admin((db) => updateDoc(doc(db, 'users/ada/plans', id), { status: 'changed', replacedBy: 'other' }))
    const batch = writeBatch(ada)
    const copy = (await read(`users/ada/plans/${id}`))!
    batch.set(doc(ada, 'users/ada/plans', 'fresh'), {
      ...copy, status: 'active', replacedBy: null, replaces: id, groupIds: [], createdAt: serverTimestamp(),
      lastUpdateAt: serverTimestamp(), statusChangedAt: serverTimestamp(), lastEventId: 'created',
    })
    batch.set(doc(ada, 'users/ada/plans/fresh/events/created'), { type: 'created', at: serverTimestamp(), ownerId: 'ada' })
    await assertFails(batch.commit())
  })

  test('the largest case: drop, change and bring back in 3 groups', async () => {
    const { ada, gids, id } = await setup({}, 3)
    await assertSucceeds(plans.act(ada, 'ada', id, { type: 'update', current: 2, note: 'Started.' }))
    await assertSucceeds(plans.act(ada, 'ada', id, drop))
    await assertSucceeds(plans.act(ada, 'ada', id, { type: 'revived' }))
    await assertSucceeds(plans.changePlan(ada, 'ada', id, input({ groupIds: gids })))
    for (const gid of gids) expect((await read(`groups/${gid}/plans/ada_${id}`))?.status).toBe('changed')
  })

  test('deleting an unlocked plan takes all its history and entries', async () => {
    const { ada, gid, id } = await setup()
    await plans.act(ada, 'ada', id, { type: 'update', current: 2, note: 'One.' })
    await plans.act(ada, 'ada', id, drop)
    await plans.deletePlan(ada, 'ada', id)
    expect(await list(`users/ada/plans/${id}/events`)).toEqual([])
    expect((await list(`groups/${gid}/events`)).filter((e) => e.planId === id)).toEqual([])
  })

  test('nothing from a private plan reaches the group', async () => {
    const { ada, gid, id } = await setup({ title: 'Secret surgery', why: 'Hidden', private: true })
    await plans.act(ada, 'ada', id, { type: 'update', current: 7, note: 'Very private note' })
    await plans.act(ada, 'ada', id, { type: 'help' })
    await plans.act(ada, 'ada', id, { type: 'dropped', reason: 'Private reason' })
    const shared = [...(await list(`groups/${gid}/plans`)), ...(await list(`groups/${gid}/events`))]
    for (const word of ['Secret', 'Hidden', 'private note', 'Private reason', 'current', 'needsHelp'])
      expect(JSON.stringify(shared)).not.toContain(word)
    const entries = (await list(`groups/${gid}/events`)).filter((e) => e.planId === id)
    expect(entries.map((e) => e.type).sort()).toEqual(['created', 'dropped'])
  })

  test('group entries cannot be forged', async () => {
    const { ada, gid, id } = await setup()
    await plans.act(ada, 'ada', id, { type: 'update', note: 'Real words' })
    await assertFails(setDoc(doc(ada, 'groups', gid, 'events', `ada_${id}_fake`),
      { type: 'done', at: serverTimestamp(), ownerId: 'ada', planId: id }))
    await assertFails(setDoc(doc(ada, 'groups', gid, 'events', 'x'),
      { type: 'joined', at: serverTimestamp(), ownerId: 'ada', name: 'ada' }))
    await assertFails(setDoc(doc(ada, 'groups', gid, 'events', 'y'),
      { type: 'left', at: serverTimestamp(), ownerId: 'ada', name: 'ada' }))
  })

  test('a status change cannot skip the group history', async () => {
    const { ada, gid, id } = await setup()
    const batch = writeBatch(ada)
    const patch = { status: 'dropped', reason: 'No time', needsHelp: false, statusChangedAt: serverTimestamp(), lastEventId: 'e1' }
    batch.update(doc(ada, 'users/ada/plans', id), patch)
    batch.set(doc(ada, 'users/ada/plans', id, 'events', 'e1'),
      { type: 'dropped', reason: 'No time', at: serverTimestamp(), ownerId: 'ada' })
    batch.set(doc(ada, 'groups', gid, 'plans', `ada_${id}`), plans.groupCopy({
      ...(await read(`users/ada/plans/${id}`)), ...patch,
    } as unknown as Parameters<typeof plans.groupCopy>[0]))
    await assertFails(batch.commit())
  })

  test('someone removed from a group cannot post into it', async () => {
    const { ada, gid } = await setup()
    const ben = await signUp('ben')
    const { code } = await groups.createInvite(ada, person('ada'), gid)
    await groups.joinGroup(ben, person('ben'), (await groups.loadInvite(ben, code))!)
    const id = await plans.createPlan(ben, 'ben', input({ groupIds: [gid] }))
    await groups.removeMember(ada, gid, 'ben')
    const batch = writeBatch(ben)
    batch.update(doc(ben, 'users/ben/plans', id), { needsHelp: false, lastUpdateAt: serverTimestamp(), lastEventId: 'n1' })
    batch.set(doc(ben, 'users/ben/plans', id, 'events', 'n1'),
      { type: 'note', note: 'From outside', at: serverTimestamp(), ownerId: 'ben' })
    batch.set(doc(ben, 'groups', gid, 'events', `ben_${id}_n1`),
      { type: 'note', note: 'From outside', at: serverTimestamp(), ownerId: 'ben', planId: id })
    await assertFails(batch.commit())
    await assertSucceeds(plans.act(ben, 'ben', id, drop))
  })

  test('words must be visible', async () => {
    const { ada, id } = await setup()
    await assertFails(plans.act(ada, 'ada', id, { type: 'dropped', reason: '\u200b\u200b\u200b' }))
  })

  test('a leaver cannot take the name of a future entry', async () => {
    const { ada, gid, id } = await setup()
    const ben = await signUp('ben')
    const { code } = await groups.createInvite(ada, person('ada'), gid)
    await groups.joinGroup(ben, person('ben'), (await groups.loadInvite(ben, code))!)
    const leave = (entryId: string) => {
      const batch = writeBatch(ben)
      batch.delete(doc(ben, 'groups', gid, 'members', 'ben'))
      batch.update(doc(ben, 'users/ben'), { groupIds: [] })
      batch.update(doc(ben, 'groups', gid), { memberCount: increment(-1), lastRemoved: 'ben' })
      batch.set(doc(ben, 'groups', gid, 'events', entryId),
        { type: 'left', at: serverTimestamp(), ownerId: 'ben', name: 'ben' })
      return batch.commit()
    }
    await assertFails(leave(`ada_${id}_week-2027-01-04`))
    await assertSucceeds(leave('a'.repeat(20)))
  })

  test('joining and leaving are recorded', async () => {
    const { ada, gid } = await setup()
    const ben = await signUp('ben')
    const { code } = await groups.createInvite(ada, person('ada'), gid)
    await groups.joinGroup(ben, person('ben'), (await groups.loadInvite(ben, code))!)
    await groups.leaveGroup(ben, 'ben', gid)
    const entries = (await list(`groups/${gid}/events`)).filter((e) => e.ownerId === 'ben')
    expect(entries.map((e) => [e.type, e.name]).sort()).toEqual([['joined', 'ben'], ['left', 'ben']])
  })
})

describe('after the lock', () => {
  beforeAll(() => load({ yearLock: 'timestamp.date(2000, 1, 1)' }))
  beforeEach(() => env.clearFirestore())

  test('a locked plan can still be updated, dropped, brought back, changed', async () => {
    const { ada, gid, id } = await setup()
    await admin((db) => updateDoc(doc(db, 'users/ada/plans', id), { createdAt: new Date(Date.now() - 90_000_000) }))
    await assertSucceeds(plans.act(ada, 'ada', id, { type: 'update', current: 3 }))
    await assertSucceeds(plans.act(ada, 'ada', id, drop))
    await assertFails(plans.deletePlan(ada, 'ada', id))
    await assertSucceeds(plans.act(ada, 'ada', id, { type: 'revived' }))
    await assertSucceeds(plans.changePlan(ada, 'ada', id, input({ title: 'Run a 5k', groupIds: [gid] })))
  })
})

describe('weekly ticks', () => {
  beforeAll(() => load({ firstWeek: 'timestamp.date(2020, 1, 6)' }))
  beforeEach(() => env.clearFirestore())

  const monday = (weeksAgo: number) => {
    const lagos = new Date(Date.now() + 3_600_000)
    const back = ((lagos.getUTCDay() + 6) % 7) + weeksAgo * 7
    return new Date(lagos.getTime() - back * 86_400_000).toISOString().slice(0, 10)
  }

  test('a week is ticked once, and only while it is open', async () => {
    const { ada, id } = await setup({ type: 'weekly' })
    const tick = (date: string) => plans.act(ada, 'ada', id, { type: 'update', week: `week-${date}` })
    await assertSucceeds(tick(monday(0)))
    await assertFails(tick(monday(0)))
    await assertFails(tick(monday(2)))
    await assertFails(tick(monday(-1)))
    const tuesday = new Date(Date.parse(monday(0)) + 86_400_000).toISOString().slice(0, 10)
    await assertFails(tick(tuesday))
    await assertFails(plans.act(ada, 'ada', id, { type: 'update', current: 5 }))
    expect((await read(`users/ada/plans/${id}`))?.current).toBe(1)
  })
})

describe('weekly ticks across a change', () => {
  beforeAll(() => load({ firstWeek: 'timestamp.date(2020, 1, 6)' }))
  beforeEach(() => env.clearFirestore())

  const thisWeek = () => {
    const lagos = new Date(Date.now() + 3_600_000)
    return `week-${new Date(lagos.getTime() - ((lagos.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10)}`
  }
  const weekly = input({ type: 'weekly', target: null, unit: null })
  const tick = (db: Firestore, id: string) => plans.act(db, 'ada', id, { type: 'update', week: thisWeek() })

  test('the count comes along and a ticked week stays ticked', async () => {
    const { ada, gid, id } = await setup({ type: 'weekly' })
    await tick(ada, id)
    const next = await plans.changePlan(ada, 'ada', id, { ...weekly, title: 'Swim weekly', groupIds: [gid] })
    expect((await read(`users/ada/plans/${next}`))?.current).toBe(1)
    await assertFails(tick(ada, next))
    // Through another kind of plan and back.
    const other = await plans.changePlan(ada, 'ada', next, input({ groupIds: [gid] }))
    const back = await plans.changePlan(ada, 'ada', other, { ...weekly, groupIds: [gid] })
    expect((await read(`users/ada/plans/${back}`))?.current).toBe(1)
    await assertFails(tick(ada, back))
  })

  test('a plan saved before ticks were listed still works', async () => {
    const { ada, gid, id } = await setup({ type: 'weekly' })
    await admin(async (db) => {
      for (const path of [`users/ada/plans/${id}`, `groups/${gid}/plans/ada_${id}`])
        await updateDoc(doc(db, path), { weeks: deleteField() })
    })
    await assertSucceeds(plans.act(ada, 'ada', id, { type: 'help' }))
    await assertSucceeds(tick(ada, id))
    await assertSucceeds(plans.changePlan(ada, 'ada', id, { ...weekly, groupIds: [gid] }))
  })

  test('a replacement cannot forget or invent ticks', async () => {
    const { ada, id } = await setup({ type: 'weekly' })
    await tick(ada, id)
    await admin((db) => updateDoc(doc(db, 'users/ada/plans', id), { groupIds: [] }))
    const old = (await read(`users/ada/plans/${id}`))!
    const replace = (weeks: string[], current: number) => {
      const batch = writeBatch(ada)
      batch.update(doc(ada, 'users/ada/plans', id),
        { status: 'changed', replacedBy: 'fresh', needsHelp: false, statusChangedAt: serverTimestamp(), lastEventId: 'c1' })
      batch.set(doc(ada, 'users/ada/plans', id, 'events', 'c1'),
        { type: 'changed', at: serverTimestamp(), ownerId: 'ada', replacedBy: 'fresh' })
      batch.set(doc(ada, 'users/ada/plans/fresh'), {
        ...old, weeks, current, replaces: id, createdAt: serverTimestamp(), lastUpdateAt: serverTimestamp(),
        statusChangedAt: serverTimestamp(), lastEventId: 'created',
      })
      batch.set(doc(ada, 'users/ada/plans/fresh/events/created'), { type: 'created', at: serverTimestamp(), ownerId: 'ada' })
      return batch.commit()
    }
    await assertFails(replace([], 0))
    await assertFails(replace([thisWeek()], 40))
    await assertSucceeds(replace([thisWeek()], 1))
  })
})

describe('the letter', () => {
  beforeEach(() => env.clearFirestore())
  const sealed = async () => {
    const ada = await signUp('ada')
    await letter.saveDraft(vault('ada'), 'ada', 'Dear December me,\n\nDid you do it?')
    await letter.sealLetter(vault('ada'), 'ada', 'Dear December me,\n\nDid you do it?')
    return ada
  }

  describe('before it opens', () => {
    beforeAll(() => load())

    test('once sealed it cannot be read, changed, deleted or redrafted', async () => {
      const ada = await sealed()
      const ref = doc(ada, 'letters/ada_2027')
      await assertFails(getDoc(ref))
      await assertFails(updateDoc(ref, { text: 'Easier words' }))
      await assertFails(deleteDoc(ref))
      await assertFails(letter.sealLetter(vault('ada'), 'ada', 'Again'))
      await assertFails(letter.saveDraft(vault('ada'), 'ada', 'Again'))
      await assertFails(updateDoc(doc(ada, 'users/ada'), { sealedAt: serverTimestamp() }))
    })

    test('nobody else can read the draft or the letter', async () => {
      await signUp('ada')
      await letter.saveDraft(vault('ada'), 'ada', 'Mine')
      const eve = await signUp('eve')
      await assertFails(getDoc(doc(eve, 'users/ada/drafts/letter-2027')))
      await assertFails(getDoc(doc(eve, 'letters/ada_2027')))
      await assertFails(letter.sealLetter(vault('eve'), 'ada', 'Forged'))
    })

    test('friends see who sealed one only when it is true and allowed', async () => {
      const ada = await signUp('ada')
      const gid = await groups.createGroup(ada, person('ada'), 'G')
      await assertFails(letter.showSealed(ada, 'ada', [gid], true))
      await letter.sealLetter(vault('ada'), 'ada', 'Sealed')
      await assertSucceeds(letter.showSealed(ada, 'ada', [gid], true))
      await assertSucceeds(letter.showSealed(ada, 'ada', [gid], false))
    })
  })

  test('it can be read once it opens', async () => {
    await load({ letterOpens: 'timestamp.date(2020, 1, 1)' })
    await sealed()
    expect(await letter.openLetter(vault('ada'), 'ada')).toContain('Did you do it?')
  })

  test('it cannot be sealed after the last day', async () => {
    await load({ sealBy: 'timestamp.date(2020, 1, 1)' })
    await signUp('ada')
    await assertFails(letter.sealLetter(vault('ada'), 'ada', 'Too late'))
  })
})
