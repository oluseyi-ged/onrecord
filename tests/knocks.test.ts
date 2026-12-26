import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collectionGroup, deleteDoc, doc, getDocs, updateDoc, type Firestore } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { eraseAccountData, markDeleting } from '../src/data/account'
import * as groups from '../src/data/groups'
import { knock, knocksQuery } from '../src/data/knocks'
import * as plans from '../src/data/plans'
import type { PlanInput } from '../src/plan'

const RULES = readFileSync('firestore.rules', 'utf8')
let env: RulesTestEnvironment
const load = async (days: Record<string, number> = {}) => {
  const rules = Object.entries(days).reduce(
    (r, [name, n]) => r.replace(new RegExp(`function ${name}\\(\\) \\{.*\\}`), `function ${name}() { return duration.value(${n}, 'd'); }`),
    RULES,
  )
  env = await initializeTestEnvironment({ projectId: 'demo-onrecord', firestore: { rules } })
  await env.clearFirestore()
}
afterAll(() => env.cleanup())

const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore
const person = (uid: string): groups.Person => ({ uid, name: uid, photo: null })
const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  title: 'Post every week', why: '', type: 'simple', target: null, unit: null, current: 0,
  finishBy: '2027-06-30', private: false, groupIds: [], ...over,
})
async function world() {
  const [ada, ben, eve] = ['ada', 'ben', 'eve'].map(as)
  for (const uid of ['ada', 'ben', 'eve']) await groups.createProfile(as(uid), person(uid))
  const gid = await groups.createGroup(ada, person('ada'), 'G')
  const { code } = await groups.createInvite(ada, person('ada'), gid)
  await groups.joinGroup(ben, person('ben'), (await groups.loadInvite(ben, code))!)
  const open = await plans.createPlan(ada, 'ada', input({ groupIds: [gid] }))
  const secret = await plans.createPlan(ada, 'ada', input({ private: true, groupIds: [gid] }))
  return { ada, ben, eve, gid, open, secret }
}
const count = async () => {
  let size = 0
  await env.withSecurityRulesDisabled(async (c) => {
    size = (await getDocs(collectionGroup(c.firestore() as unknown as Firestore, 'knocks'))).size
  })
  return size
}

describe('a plan that has just moved', () => {
  beforeAll(() => load())
  beforeEach(() => env.clearFirestore())

  test('can’t be knocked until it has been quiet for 21 days', async () => {
    const { ben, gid, open } = await world()
    await assertFails(knock(ben, person('ben'), 'ada', open, gid))
  })
})

describe('a quiet plan', () => {
  beforeAll(() => load({ quietAfter: 0 }))
  beforeEach(() => env.clearFirestore())

  test('takes one knock a week from a friend in the group, and never a private one', async () => {
    const { ada, ben, eve, gid, open, secret } = await world()
    await assertFails(knock(eve, person('eve'), 'ada', open, gid))
    await assertFails(knock(ada, person('ada'), 'ada', open, gid))
    await assertFails(knock(ben, person('ben'), 'ada', secret, gid))
    await assertFails(knock(ben, { ...person('ben'), name: 'ada' }, 'ada', open, gid))
    await assertSucceeds(knock(ben, person('ben'), 'ada', open, gid))
    await assertFails(knock(ben, person('ben'), 'ada', open, gid))
    await assertSucceeds(getDocs(knocksQuery(ada, 'ownerId', 'ada')))
    await assertSucceeds(getDocs(knocksQuery(ben, 'knockerId', 'ben')))
    await assertFails(getDocs(knocksQuery(eve, 'ownerId', 'ada')))
    const mine = doc(ben, 'users', 'ada', 'plans', open, 'knocks', 'ben')
    await assertFails(updateDoc(mine, { name: 'eve' }))
    await assertFails(deleteDoc(mine))
  })

  test('can’t be knocked once it’s finished', async () => {
    const { ada, ben, gid, open } = await world()
    await plans.act(ada, 'ada', open, { type: 'done' })
    await assertFails(knock(ben, person('ben'), 'ada', open, gid))
  })

  test('its knocks go when either person deletes their account', async () => {
    for (const who of ['ada', 'ben']) {
      await env.clearFirestore()
      const { ben, gid, open } = await world()
      await knock(ben, person('ben'), 'ada', open, gid)
      await markDeleting(as(who), who)
      await eraseAccountData(as(who), who)
      expect(await count()).toBe(0)
    }
  })
})

describe('a week later', () => {
  beforeAll(() => load({ quietAfter: 0, knockEvery: 0 }))
  test('the same friend can knock again', async () => {
    const { ben, gid, open } = await world()
    await knock(ben, person('ben'), 'ada', open, gid)
    await assertSucceeds(knock(ben, person('ben'), 'ada', open, gid))
  })
})
