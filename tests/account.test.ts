import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import {
  collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc,
  where, writeBatch, type Firestore,
} from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { eraseAccountData } from '../src/data/account'
import * as groups from '../src/data/groups'
import * as letter from '../src/data/letter'
import * as plans from '../src/data/plans'
import type { PlanInput } from '../src/plan'
import { vault } from './vault'

let env: RulesTestEnvironment
// Everything is locked, so only the way out can remove it.
const rules = readFileSync('firestore.rules', 'utf8')
  .replace(/function yearLock\(\) \{.*\}/, 'function yearLock() { return timestamp.date(2000, 1, 1); }')
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-onrecord', firestore: { rules } })
})
beforeEach(() => env.clearFirestore())
afterAll(() => env.cleanup())

const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore
const person = (uid: string): groups.Person => ({ uid, name: uid, photo: null })
const signUp = async (uid: string) => {
  await groups.createProfile(as(uid), person(uid))
  return as(uid)
}
const admin = async <T>(fn: (db: Firestore) => Promise<T>) => {
  let out!: T
  await env.withSecurityRulesDisabled(async (c) => void (out = await fn(c.firestore() as unknown as Firestore)))
  return out
}
const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  title: 'Run a 10k', why: 'Stairs', type: 'number', target: 10, unit: 'km', current: 0,
  finishBy: '2027-06-30', private: false, groupIds: [], ...over,
})
const join = async (owner: string, gid: string, uid: string) => {
  const { code } = await groups.createInvite(as(owner), person(owner), gid)
  await groups.joinGroup(as(uid), person(uid), (await groups.loadInvite(as(uid), code))!)
}

/** ben has something everywhere: two live groups, one left, one removed from, and a letter. */
async function busyBen() {
  const ada = await signUp('ada')
  const ben = await signUp('ben')
  const gids: string[] = []
  for (const name of ['Stays', 'Left', 'Removed']) {
    const gid = await groups.createGroup(ada, person('ada'), name)
    await join('ada', gid, 'ben')
    gids.push(gid)
  }
  const own = await groups.createGroup(ben, person('ben'), 'Own')
  const all = [...gids, own]
  await groups.createInvite(ben, person('ben'), gids[0])
  const id = await plans.createPlan(ben, 'ben', input({ groupIds: [gids[0], gids[1], gids[2]] }))
  await plans.act(ben, 'ben', id, { type: 'dropped', reason: 'Ben reason' })
  const secret = await plans.createPlan(ben, 'ben', input({ private: true }))
  await groups.leaveGroup(ben, 'ben', gids[1])
  await groups.removeMember(ada, gids[2], 'ben')
  await letter.sealLetter(vault('ben'), 'ben', 'Ben letter')
  const adas = await plans.createPlan(ada, 'ada', input({ title: 'Ada plan', groupIds: [gids[0]] }))
  return { ada, ben, gids, own, all, id, secret, adas }
}

/** Every document that names ben, anywhere. */
const traces = (gids: string[], planIds: string[]) =>
  admin(async (db) => {
    const found: string[] = []
    const paths = ['users', 'letters', 'invites', 'users/ben/plans', 'users/ben/drafts',
      ...planIds.map((id) => `users/ben/plans/${id}/events`),
      ...gids.flatMap((g) => [`groups/${g}/members`, `groups/${g}/plans`, `groups/${g}/events`])]
    for (const path of paths)
      for (const d of (await getDocs(collection(db, path))).docs)
        if (/(^|[^a-z])[Bb]en([^a-z]|$)/.test(`${d.ref.path} ${JSON.stringify(d.data())}`.replaceAll('_', ' ')))
          found.push(d.ref.path)
    return found
  })

const startDeleting = (db: Firestore, uid = 'ben') => updateDoc(doc(db, 'users', uid), { deleting: true })

test('deleting an account removes everything of theirs, wherever it is', async () => {
  const { ben, ada, all, gids, own, id, secret, adas } = await busyBen()
  expect((await traces(all, [id, secret])).length).toBeGreaterThan(10)
  await startDeleting(ben)
  await eraseAccountData(ben, 'ben')
  // lastRemoved is a bare account id on a group, which names nobody once the account is gone.
  expect(await traces(all, [id, secret])).toEqual([])
  expect((await getDoc(doc(ada, 'users/ada/plans', adas))).exists()).toBe(true)
  expect((await getDoc(doc(ada, 'groups', gids[0], 'plans', `ada_${adas}`))).exists()).toBe(true)
  expect((await admin((db) => getDoc(doc(db, 'groups', own)))).exists()).toBe(false)
  expect((await getDoc(doc(ada, 'groups', gids[0]))).data()?.memberCount).toBe(1)
})

test('an interrupted deletion can be run again', async () => {
  const { ben, all, id, secret } = await busyBen()
  await startDeleting(ben)
  await deleteDoc(doc(ben, 'users/ben/plans', id))
  await eraseAccountData(ben, 'ben')
  await assertSucceeds(eraseAccountData(ben, 'ben'))
  expect(await traces(all, [id, secret])).toEqual([])
})

test('deleting is one way, and nothing new can be added', async () => {
  const { ben, gids, id, secret } = await busyBen()
  await startDeleting(ben)
  await assertFails(updateDoc(doc(ben, 'users/ben'), { deleting: false }))
  await assertFails(plans.createPlan(ben, 'ben', input()))
  await assertFails(plans.act(ben, 'ben', secret, { type: 'update', current: 2 }))
  await assertFails(plans.act(ben, 'ben', id, { type: 'revived' }))
  await assertFails(groups.createGroup(ben, person('ben'), 'New'))
  await assertFails(groups.createInvite(ben, person('ben'), gids[0]))
  await assertFails(letter.saveDraft(vault('ben'), 'ben', 'Again'))
  // An event can't be removed and then written again with other words.
  await deleteDoc(doc(ben, 'users/ben/plans', secret, 'events', 'created'))
  await assertFails(setDoc(doc(ben, 'users/ben/plans', secret, 'events', 'created'),
    { type: 'created', at: serverTimestamp(), ownerId: 'ben' }))
})

test('a deleted account cannot be set up again to carry on', async () => {
  const { ben } = await busyBen()
  await assertFails(deleteDoc(doc(ben, 'users/ben')))
  await startDeleting(ben)
  await assertFails(deleteDoc(doc(ben, 'users/ben')))
  await eraseAccountData(ben, 'ben')
  await assertFails(groups.createProfile(ben, person('ben')))
})

test('nobody gets these powers without deleting, or over someone else', async () => {
  const { ada, ben, gids, id, adas } = await busyBen()
  const cg = (db: Firestore, name: string, uid: string) =>
    getDocs(query(collectionGroup(db, name), where('ownerId', '==', uid)))
  const mine = (db: Firestore, uid: string) =>
    getDocs(query(collection(db, 'invites'), where('inviterId', '==', uid)))
  await assertFails(cg(ben, 'events', 'ben'))
  await assertFails(cg(ben, 'plans', 'ben'))
  await assertFails(mine(ben, 'ben'))
  await assertFails(deleteDoc(doc(ben, 'letters/ben_2027')))
  await assertFails(deleteDoc(doc(ben, 'users/ben/plans', id)))
  await assertFails(deleteDoc(doc(ben, 'users/ben/plans', id, 'events', 'created')))
  await assertFails(deleteDoc(doc(ben, 'groups', gids[0], 'events', `ben_${id}_created`)))
  const fake = writeBatch(ben)
  fake.delete(doc(ben, 'users/ben'))
  fake.set(doc(ben, 'deletedUsers/ben'), { at: serverTimestamp() })
  await assertFails(fake.commit())

  await startDeleting(ben)
  await assertFails(cg(ben, 'events', 'ada'))
  await assertFails(mine(ben, 'ada'))
  await assertFails(getDocs(collection(ben, 'invites')))
  await assertFails(deleteDoc(doc(ben, 'users/ada/plans', adas)))
  await assertFails(deleteDoc(doc(ben, 'groups', gids[0], 'plans', `ada_${adas}`)))
  await assertFails(deleteDoc(doc(ben, 'groups', gids[0], 'events', `ada_${adas}_created`)))
  await assertFails(deleteDoc(doc(ada, 'letters/ben_2027')))
  await assertFails(setDoc(doc(ada, 'deletedUsers/ben'), { at: serverTimestamp() }))
})

test('a deleting admin loses admin powers, and cannot stay on as a member with no account', async () => {
  const ada = await signUp('ada')
  const ben = await signUp('ben')
  const gid = await groups.createGroup(ben, person('ben'), 'Ben group')
  await join('ben', gid, 'ada')
  await startDeleting(ben)
  await assertFails(groups.renameGroup(ben, gid, 'Still mine'))
  await assertFails(groups.turnOffLinks(ben, gid))
  await assertFails(groups.removeMember(ben, gid, 'ada'))
  const ghost = writeBatch(ben)
  ghost.delete(doc(ben, 'users/ben'))
  ghost.set(doc(ben, 'deletedUsers/ben'), { at: serverTimestamp() })
  await assertFails(ghost.commit())
  await eraseAccountData(ben, 'ben')
  expect((await getDoc(doc(ada, 'groups', gid))).data()?.adminId).toBe('ada')
})
