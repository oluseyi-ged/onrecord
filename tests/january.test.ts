import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, type Firestore } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { eraseAccountData, markDeleting } from '../src/data/account'
import * as groups from '../src/data/groups'
import * as plans from '../src/data/plans'
import * as roll from '../src/data/rollcall'
import * as together from '../src/data/together'
import * as witness from '../src/data/witness'
import type { PlanInput } from '../src/plan'

const RULES = readFileSync('firestore.rules', 'utf8')
let env: RulesTestEnvironment
const load = async (bodies: Record<string, string> = {}) => {
  const rules = Object.entries(bodies).reduce(
    (r, [name, body]) => r.replace(new RegExp(`function ${name}\\((\\w*)\\) \\{.*\\}`), `function ${name}($1) { return ${body}; }`),
    RULES,
  )
  env = await initializeTestEnvironment({ projectId: 'demo-onrecord', firestore: { rules } })
  await env.clearFirestore()
}
afterAll(() => env.cleanup())

const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore
const person = (uid: string): groups.Person => ({ uid, name: uid, photo: null })
const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  title: 'Run a 10k', why: '', type: 'simple', target: null, unit: null, current: 0,
  finishBy: '2027-06-30', private: false, groupIds: [], ...over,
})
/** ada, ben and cat share a group; eve is outside it. */
async function world() {
  const [ada, ben, cat, eve] = ['ada', 'ben', 'cat', 'eve'].map(as)
  for (const uid of ['ada', 'ben', 'cat', 'eve']) await groups.createProfile(as(uid), person(uid))
  const gid = await groups.createGroup(ada, person('ada'), 'G')
  for (const uid of ['ben', 'cat']) {
    const { code } = await groups.createInvite(ada, person('ada'), gid)
    await groups.joinGroup(as(uid), person(uid), (await groups.loadInvite(as(uid), code))!)
  }
  const open = await plans.createPlan(ada, 'ada', input({ groupIds: [gid] }))
  const secret = await plans.createPlan(ada, 'ada', input({ private: true, groupIds: [gid] }))
  return { ada, ben, cat, eve, gid, open, secret }
}
const left = async (name: string) => {
  let found: object[] = []
  await env.withSecurityRulesDisabled(async (c) => {
    found = (await getDocs(collectionGroup(c.firestore() as unknown as Firestore, name))).docs.map((d) => d.data())
  })
  return found
}
const erase = async (uid: string) => {
  await markDeleting(as(uid), uid)
  await eraseAccountData(as(uid), uid)
}

describe('witness', () => {
  beforeAll(() => load())
  beforeEach(() => env.clearFirestore())

  test('one member of a group that sees the plan, never for a private one', async () => {
    const { ada, ben, cat, eve, gid, open, secret } = await world()
    await assertFails(witness.askWitness(ada, 'ada', secret, person('ben'), gid))
    await assertFails(witness.askWitness(ada, 'ada', open, person('eve'), gid))
    await assertFails(witness.askWitness(ada, 'ada', open, person('ada'), gid))
    await assertFails(witness.askWitness(ben, 'ada', open, person('cat'), gid))
    await assertSucceeds(witness.askWitness(ada, 'ada', open, person('ben'), gid))
    await assertFails(witness.answerWitness(cat, 'ada', open, 'yes'))
    await assertFails(witness.confirmDone(ben, 'ada', open))
    await assertSucceeds(witness.answerWitness(ben, 'ada', open, 'yes'))
    await assertFails(witness.answerWitness(ben, 'ada', open, 'no'))
    await assertSucceeds(getDocs(witness.witnessQuery(cat, 'gid', gid)))
    await assertSucceeds(getDocs(witness.witnessQuery(ben, 'witnessId', 'ben')))
    await assertFails(getDocs(witness.witnessQuery(eve, 'gid', gid)))
  })

  test('confirms only a finished plan, and can’t be dropped to hurry it', async () => {
    const { ada, ben, cat, gid, open } = await world()
    await witness.askWitness(ada, 'ada', open, person('ben'), gid)
    await witness.answerWitness(ben, 'ada', open, 'yes')
    await assertFails(witness.confirmDone(ben, 'ada', open))
    await assertFails(witness.talkFirst(ben, 'ada', open, 'ben'))
    await plans.act(ada, 'ada', open, { type: 'done' })
    await assertFails(witness.dismissWitness(ada, 'ada', open))
    await assertFails(updateDoc(witness.witnessRef(ada, 'ada', open), { confirmed: 'yes' }))
    await assertSucceeds(witness.talkFirst(ben, 'ada', open, 'ben'))
    await assertFails(getDoc(witness.witnessRef(cat, 'ada', open, 'talk')))
    expect((await getDocs(witness.witnessQuery(cat, 'gid', gid))).docs.map((d) => d.id)).toEqual(['one'])
    expect((await getDocs(witness.witnessQuery(ada, 'ownerId', 'ada'))).size).toBe(2)
    await assertSucceeds(witness.confirmDone(ben, 'ada', open))
  })

  test('goes when either person deletes their account', async () => {
    for (const who of ['ada', 'ben']) {
      await env.clearFirestore()
      const { ada, ben, gid, open } = await world()
      await witness.askWitness(ada, 'ada', open, person('ben'), gid)
      await witness.answerWitness(ben, 'ada', open, 'yes')
      await plans.act(ada, 'ada', open, { type: 'done' })
      await witness.talkFirst(ben, 'ada', open, 'ben')
      await erase(who)
      expect(await left('witness')).toEqual([])
    }
  })
})

describe('group plan', () => {
  const trip = { title: 'Go to Zanzibar', target: 4, unit: 'passports', finishBy: '2027-10-31' }
  const load1 = async (db: Firestore, gid: string, id: string) =>
    ({ id, ...(await getDoc(doc(db, 'groups', gid, 'together', id))).data() }) as together.Together

  describe('just proposed', () => {
    beforeAll(() => load())
    beforeEach(() => env.clearFirestore())

    test('only those who are in update it, and every change leaves a line', async () => {
      const { ada, ben, eve, gid } = await world()
      await assertFails(together.propose(eve, gid, person('eve'), trip))
      const id = await together.propose(ada, gid, person('ada'), trip)
      const plan = () => load1(ada, gid, id)
      await assertFails(together.move(ben, gid, await plan(), person('ben'), { type: 'progress', current: 1 }))
      await assertSucceeds(together.move(ben, gid, await plan(), person('ben'), { type: 'joined' }))
      await assertSucceeds(together.move(ben, gid, await plan(), person('ben'), { type: 'progress', current: 2 }))
      await assertFails(updateDoc(doc(ada, 'groups', gid, 'together', id), { current: 4 }))
      await assertFails(together.move(ben, gid, await plan(), person('ben'), { type: 'left', reason: '' }))
      await assertSucceeds(together.move(ben, gid, await plan(), person('ben'), { type: 'left', reason: 'No leave' }))
      await assertSucceeds(together.move(ada, gid, await plan(), person('ada'), { type: 'left', reason: 'Me too' }))
      expect((await plan()).inIds).toEqual([])
      await assertSucceeds(together.move(ben, gid, await plan(), person('ben'), { type: 'joined' }))
      await assertSucceeds(together.move(ben, gid, await plan(), person('ben'), { type: 'done' }))
      await assertFails(together.move(ben, gid, await plan(), person('ben'), { type: 'note', note: 'More' }))
      const history = collection(ada, 'groups', gid, 'together', id, 'events')
      for (const line of (await getDocs(history)).docs) await assertFails(deleteDoc(line.ref))
      await assertFails(getDocs(collection(eve, 'groups', gid, 'together')))
    })

    test('deleting an account takes the person off it and their lines out of it', async () => {
      const { ada, ben, gid } = await world()
      const id = await together.propose(ada, gid, person('ada'), trip)
      await together.move(ben, gid, await load1(ben, gid, id), person('ben'), { type: 'joined' })
      await erase('ada')
      expect(await load1(ben, gid, id)).toMatchObject({ inIds: ['ben'], createdBy: null })
      expect((await getDocs(collection(ben, 'groups', gid, 'together', id, 'events'))).docs.map((d) => d.data().name))
        .toEqual(['ben'])
    })

    test('closing a group closes its plans', async () => {
      const { ada, ben, cat, gid } = await world()
      await together.propose(ada, gid, person('ada'), trip)
      await groups.leaveGroup(ben, 'ben', gid)
      await groups.leaveGroup(cat, 'cat', gid)
      await groups.leaveGroup(ada, 'ada', gid)
      expect([await left('together'), (await left('events')).filter((e) => 'name' in e && 'type' in e
        && (e as { type: string }).type === 'proposed')]).toEqual([[], []])
    })
  })

  describe('found in review', () => {
    beforeAll(() => load())
    beforeEach(() => env.clearFirestore())
    const lines = (db: Firestore, gid: string, id: string) => collection(db, 'groups', gid, 'together', id, 'events')

    test('the last one left can’t cut single lines out of a plan’s history', async () => {
      const { ada, ben, cat, gid } = await world()
      const id = await together.propose(ada, gid, person('ada'), trip)
      await together.move(ben, gid, await load1(ben, gid, id), person('ben'), { type: 'joined' })
      await groups.leaveGroup(ben, 'ben', gid)
      await groups.leaveGroup(cat, 'cat', gid)
      for (const one of (await getDocs(lines(ada, gid, id))).docs) await assertFails(deleteDoc(one.ref))
    })

    test('a line can’t be written into the gap a deleted account left', async () => {
      const { ada, ben, cat, gid } = await world()
      const id = await together.propose(ada, gid, person('ada'), trip)
      await together.move(ben, gid, await load1(ben, gid, id), person('ben'), { type: 'joined' })
      const gap = (await getDoc(doc(ada, 'groups', gid, 'together', id))).data()!.lastEventId as string
      await erase('ben')
      await assertFails(setDoc(doc(lines(cat, gid, id), gap),
        { type: 'done', ownerId: 'cat', name: 'cat', at: serverTimestamp() }))
    })

    test('two people can get in at the same moment', async () => {
      const { ada, ben, cat, gid } = await world()
      const id = await together.propose(ada, gid, person('ada'), trip)
      const before = await load1(ada, gid, id)
      await together.move(ben, gid, before, person('ben'), { type: 'joined' })
      await assertSucceeds(together.move(cat, gid, before, person('cat'), { type: 'joined' }))
      await assertSucceeds(together.move(ben, gid, before, person('ben'), { type: 'left', reason: 'Busy' }))
      expect((await load1(ada, gid, id)).inIds).toEqual(['ada', 'cat'])
    })

    test('deleting a plan takes both witness records', async () => {
      const { ada, ben, gid, open } = await world()
      await witness.askWitness(ada, 'ada', open, person('ben'), gid)
      await witness.answerWitness(ben, 'ada', open, 'yes')
      await plans.act(ada, 'ada', open, { type: 'done' })
      await witness.talkFirst(ben, 'ada', open, 'ben')
      await plans.deletePlan(ada, 'ada', open)
      expect(await left('witness')).toEqual([])
    })
  })

  test('can be taken back before it locks', async () => {
    await load()
    const { ada, ben, gid } = await world()
    const id = await together.propose(ada, gid, person('ada'), trip)
    await assertFails(together.withdrawTogether(ben, gid, id))
    await assertSucceeds(together.withdrawTogether(ada, gid, id))
  })

  test('can’t be taken back once locked', async () => {
    await load({ yearLock: 'timestamp.date(2020, 1, 1)', unlocked: 'false' })
    const { ada, gid } = await world()
    const id = await together.propose(ada, gid, person('ada'), trip)
    await assertFails(together.withdrawTogether(ada, gid, id))
  })
})

describe('roll call', () => {
  const month = '2027-01'
  const say = (uid: string, gid: string, text = 'Halfway') => roll.answer(as(uid), gid, month, person(uid), text)

  describe('open', () => {
    beforeAll(() => load({ rollOpens: 'timestamp.date(2020, 1, 1)', rollStays: "duration.value(36500, 'd')" }))
    beforeEach(() => env.clearFirestore())

    test('one answer each, and others’ only after yours', async () => {
      const { ada, ben, eve, gid } = await world()
      await assertSucceeds(say('ada', gid))
      await assertFails(say('ada', gid, 'Changed my mind'))
      await assertFails(getDocs(roll.answersOf(ben, gid, month)))
      await assertFails(getDoc(doc(roll.answersOf(ben, gid, month), 'ada')))
      await assertFails(say('eve', gid))
      await assertFails(say('ben', gid, 'x'.repeat(141)))
      await say('ben', gid)
      expect((await getDocs(roll.answersOf(ben, gid, month))).size).toBe(2)
      await assertFails(getDocs(roll.answersOf(eve, gid, month)))
      expect(await roll.hasAnswered(ada, gid, month, 'ada')).toBe(true)
    })

    test('deleting an account takes its answers', async () => {
      const { gid } = await world()
      await say('ben', gid)
      await erase('ben')
      expect(await left('answers')).toEqual([])
    })
  })

  test('once it closes, everyone in the group can read, and nobody can add', async () => {
    await load({ rollOpens: 'timestamp.date(2020, 1, 1)' })
    const { ben, gid } = await world()
    await assertFails(say('ada', gid))
    await assertSucceeds(getDocs(roll.answersOf(ben, gid, month)))
  })

  test('nobody can answer before it opens', async () => {
    await load()
    const { gid } = await world()
    await assertFails(say('ada', gid))
  })
})
