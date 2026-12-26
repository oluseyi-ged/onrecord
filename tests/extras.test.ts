import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import {
  collection, deleteDoc, doc, getDoc, getDocs, query, updateDoc, where, type Firestore,
} from 'firebase/firestore'
import * as lite from 'firebase/firestore/lite'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { eraseAccountData, markDeleting } from '../src/data/account'
import * as extras from '../src/data/extras'
import * as groups from '../src/data/groups'
import * as plans from '../src/data/plans'
import type { PlanInput } from '../src/plan'
import { vault } from './vault'

const RULES = readFileSync('firestore.rules', 'utf8')
let env: RulesTestEnvironment
const load = async (dates: Record<string, string> = {}) => {
  const rules = Object.entries(dates).reduce(
    (r, [name, date]) => r.replace(new RegExp(`function ${name}\\(\\) \\{.*\\}`), `function ${name}() { return ${date}; }`),
    RULES,
  )
  env = await initializeTestEnvironment({ projectId: 'demo-onrecord', firestore: { rules } })
  await env.clearFirestore()
}
afterAll(() => env.cleanup())

const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore
const person = (uid: string): groups.Person => ({ uid, name: uid, photo: null })
const signUp = async (uid: string) => {
  await groups.createProfile(as(uid), person(uid))
  return as(uid)
}
const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  title: 'Run a 10k', why: '', type: 'simple', target: null, unit: null, current: 0,
  finishBy: '2027-06-30', private: false, groupIds: [], ...over,
})
/** ada and ben share a group; eve is outside it. */
async function world() {
  const ada = await signUp('ada')
  const ben = await signUp('ben')
  const eve = await signUp('eve')
  const gid = await groups.createGroup(ada, person('ada'), 'G')
  const { code } = await groups.createInvite(ada, person('ada'), gid)
  await groups.joinGroup(ben, person('ben'), (await groups.loadInvite(ben, code))!)
  const open = await plans.createPlan(ada, 'ada', input({ groupIds: [gid] }))
  const secret = await plans.createPlan(ada, 'ada', input({ private: true, groupIds: [gid] }))
  const entry = { id: `ada_${open}_created`, ownerId: 'ada' }
  return { ada, ben, eve, gid, open, secret, entry }
}
const now = Date.parse('2027-01-15T12:00:00Z')

describe('focus, cheers and asks', () => {
  beforeAll(() => load())
  beforeEach(() => env.clearFirestore())

  test('a group sees your focus, but never a private one', async () => {
    const { ada, ben, gid, open, secret } = await world()
    await extras.setFocus(ada, 'ada', open, now, [gid])
    expect((await getDoc(doc(ben, 'groups', gid, 'members', 'ada'))).data()?.focus).toBe(`2027-01:${open}`)
    await extras.setFocus(ada, 'ada', secret, now, [gid])
    expect((await getDoc(doc(ben, 'groups', gid, 'members', 'ada'))).data()?.focus).toBeNull()
    await assertFails(updateDoc(doc(ada, 'groups', gid, 'members', 'ada'), { focus: `2027-01:${secret}` }))
    await assertFails(updateDoc(doc(ada, 'users/ada'), { focus: 'x'.repeat(500) }))
    await assertFails(updateDoc(doc(ben, 'groups', gid, 'members', 'ada'), { focus: null }))
  })

  test('only a member can say they saw a friend’s entry, once, as themselves', async () => {
    const { ada, ben, eve, gid, entry } = await world()
    await assertSucceeds(extras.cheer(ben, gid, 'ben', entry))
    await assertFails(extras.cheer(ben, gid, 'ben', entry))
    await assertFails(extras.cheer(ada, gid, 'ada', entry))
    await assertFails(extras.cheer(eve, gid, 'eve', entry))
    await assertFails(extras.cheer(ben, gid, 'ada', entry))
    await assertFails(extras.cheer(ben, gid, 'ben', { id: 'no-such-entry', ownerId: 'ada' }))
    await assertFails(getDocs(collection(eve, 'groups', gid, 'cheers')))
  })

  test('an ask goes to one friend, and only they can answer it, once', async () => {
    const { ada, ben, eve, gid, open, secret } = await world()
    const ask = { ownerId: 'ada', planId: open, friendId: 'ben', step: 'Walk on Saturday', by: '2027-01-20' }
    await assertFails(extras.askFriend(ada, gid, { ...ask, planId: secret }))
    await assertFails(extras.askFriend(ada, gid, { ...ask, friendId: 'eve' }))
    await assertFails(extras.askFriend(ada, gid, { ...ask, friendId: 'ada' }))
    await assertFails(extras.askFriend(ada, gid, { ...ask, step: 'x'.repeat(141) }))
    await assertFails(extras.askFriend(ben, gid, ask))
    await assertSucceeds(extras.askFriend(ada, gid, ask))
    const id = `ada_${open}`
    await assertFails(extras.answerAsk(ada, gid, id, 'yes'))
    await assertFails(updateDoc(doc(ben, 'groups', gid, 'asks', id), { step: 'Something else' }))
    await assertSucceeds(extras.answerAsk(ben, gid, id, 'yes'))
    await assertFails(extras.answerAsk(ben, gid, id, 'no'))
    await assertFails(getDoc(doc(eve, 'groups', gid, 'asks', id)))
    await assertSucceeds(getDocs(query(collection(ben, 'groups', gid, 'asks'), where('friendId', '==', 'ben'))))
    await assertFails(deleteDoc(doc(ben, 'groups', gid, 'asks', id)))
    await assertFails(extras.withdrawAsk(ada, gid, id))
    const other = await plans.createPlan(ada, 'ada', input({ groupIds: [gid] }))
    await extras.askFriend(ada, gid, { ...ask, planId: other })
    await assertFails(deleteDoc(doc(ben, 'groups', gid, 'asks', `ada_${other}`)))
    await assertSucceeds(extras.withdrawAsk(ada, gid, `ada_${other}`))
  })
})

describe('asks over time', () => {
  beforeAll(() => load())
  beforeEach(() => env.clearFirestore())

  const askBen = (planId: string, by = '2027-01-20') =>
    ({ ownerId: 'ada', planId, friendId: 'ben', step: 'Walk', by })
  const stored = async (gid: string, planId: string) => {
    let found = false
    await env.withSecurityRulesDisabled(async (c) => {
      found = (await getDoc(doc(c.firestore() as unknown as Firestore, 'groups', gid, 'asks', `ada_${planId}`))).exists()
    })
    return found
  }

  test('a date that isn’t one is refused', async () => {
    const { ada, gid, open } = await world()
    await assertFails(extras.askFriend(ada, gid, askBen(open, '2027-99-99')))
  })

  test('an answer can’t be wiped by taking the ask back', async () => {
    const { ada, ben, gid, open } = await world()
    await extras.askFriend(ada, gid, askBen(open))
    await extras.answerAsk(ben, gid, `ada_${open}`, 'no')
    await assertFails(extras.withdrawAsk(ada, gid, `ada_${open}`))
  })

  test('an answered ask goes with its plan', async () => {
    const { ada, ben, gid, open } = await world()
    await extras.askFriend(ada, gid, askBen(open))
    await extras.answerAsk(ben, gid, `ada_${open}`, 'yes')
    await plans.deletePlan(ada, 'ada', open)
    expect(await stored(gid, open)).toBe(false)
  })

  test('an ask goes when its plan is taken out of the group', async () => {
    const { ada, gid, open } = await world()
    await extras.askFriend(ada, gid, askBen(open))
    await plans.updatePlan(ada, 'ada', open, input({ groupIds: [] }))
    expect(await stored(gid, open)).toBe(false)
  })

  test('an ask goes when the person who asked leaves', async () => {
    const { ada, ben, gid } = await world()
    const planId = await plans.createPlan(ben, 'ben', input({ groupIds: [gid] }))
    await extras.askFriend(ben, gid, { ownerId: 'ben', planId, friendId: 'ada', step: 'Walk', by: '2027-01-20' })
    await extras.answerAsk(ada, gid, `ben_${planId}`, 'yes')
    await groups.leaveGroup(ben, 'ben', gid)
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore() as unknown as Firestore
      expect((await getDocs(collection(db, 'groups', gid, 'asks'))).size).toBe(0)
    })
  })

  test('deleting an account takes what others saw on its entries', async () => {
    const { ada, ben, gid, entry } = await world()
    await extras.cheer(ben, gid, 'ben', entry)
    await markDeleting(ada, 'ada')
    await eraseAccountData(ada, 'ada')
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore() as unknown as Firestore
      expect((await getDocs(collection(db, 'groups', gid, 'cheers'))).size).toBe(0)
    })
  })
})

describe('guesses', () => {
  const about = (db: lite.Firestore, uid: string) => lite.getDoc(lite.doc(db, 'predictions', `${uid}_ben`, 'sealed', 'guess'))

  describe('before the letters open', () => {
    beforeAll(() => load())
    beforeEach(() => env.clearFirestore())

    test('one per friend, never changed, and read by nobody', async () => {
      const { gid } = await world()
      await assertSucceeds(extras.guess(vault('ben'), person('ben'), 'ada', gid, 'You will move house.'))
      await assertFails(extras.guess(vault('ben'), person('ben'), 'ada', gid, 'Something else'))
      await assertFails(about(vault('ada'), 'ada'))
      await assertFails(about(vault('ben'), 'ada'))
      await assertFails(extras.loadGuesses(vault('ada'), 'ada'))
      await assertFails(lite.setDoc(lite.doc(vault('ben'), 'predictions/ada_ben/sealed/guess'),
        { authorName: 'ben', text: 'Changed' }))
      await assertFails(extras.guess(vault('eve'), person('eve'), 'ada', gid, 'Outsider'))
      await assertFails(extras.guess(vault('ada'), person('ada'), 'ada', gid, 'About myself'))
      await assertFails(extras.guess(vault('ada'), { uid: 'ada', name: 'ben' }, 'ben', gid, 'Wrong name'))
      expect(await extras.hasGuessed(vault('ben'), 'ben', 'ada')).toBe(true)
    })
  })

  test('the person can read them once they open', async () => {
    await load({ letterOpens: 'timestamp.date(2020, 1, 1)' })
    const { gid } = await world()
    await extras.guess(vault('ben'), person('ben'), 'ada', gid, 'You will move house.')
    expect(await extras.loadGuesses(vault('ada'), 'ada')).toEqual([{ authorName: 'ben', text: 'You will move house.' }])
    await assertFails(extras.loadGuesses(vault('eve'), 'ada'))
  })

  test('none can be made after January', async () => {
    await load({ sealBy: 'timestamp.date(2020, 1, 1)' })
    const { gid } = await world()
    await assertFails(extras.guess(vault('ben'), person('ben'), 'ada', gid, 'Too late'))
  })
})

describe('deleting an account', () => {
  beforeAll(() => load())
  beforeEach(() => env.clearFirestore())

  test('takes its cheers, asks and guesses, from groups it has left too', async () => {
    const { ada, ben, gid, open, entry } = await world()
    await extras.cheer(ben, gid, 'ben', entry)
    await extras.askFriend(ada, gid, { ownerId: 'ada', planId: open, friendId: 'ben', step: 'Walk', by: '2027-01-20' })
    await extras.guess(vault('ben'), person('ben'), 'ada', gid, 'About ada')
    await extras.guess(vault('ada'), person('ada'), 'ben', gid, 'About ben')
    await groups.leaveGroup(ben, 'ben', gid)
    await markDeleting(ben, 'ben')
    await eraseAccountData(ben, 'ben')
    const left: string[] = []
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore() as unknown as Firestore
      for (const path of [`groups/${gid}/cheers`, `groups/${gid}/asks`, 'predictions'])
        left.push(...(await getDocs(collection(db, path))).docs.map((d) => d.ref.path))
      for (const id of ['ada_ben', 'ben_ada'])
        if ((await getDoc(doc(db, 'predictions', id, 'sealed', 'guess'))).exists()) left.push(id)
    })
    expect(left).toEqual([])
  })

  test('gives no way to read a guess early', async () => {
    const { ada, gid } = await world()
    await extras.guess(vault('ben'), person('ben'), 'ada', gid, 'About ada')
    await markDeleting(ada, 'ada')
    await assertFails(lite.getDoc(lite.doc(vault('ada'), 'predictions/ada_ben/sealed/guess')))
  })
})
