import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
  type Firestore, } from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { eraseAccountData, markDeleting } from '../src/data/account'
import * as groups from '../src/data/groups'
import * as reach from '../src/data/reach'

let env: RulesTestEnvironment
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-onrecord', firestore: { rules: readFileSync('firestore.rules', 'utf8') } })
})
beforeEach(() => env.clearFirestore())
afterAll(() => env.cleanup())

const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore
const nobody = () => env.unauthenticatedContext().firestore() as unknown as Firestore
const person = (uid: string): groups.Person => ({ uid, name: uid, photo: null })
const signUp = async (uid: string) => {
  await groups.createProfile(as(uid), person(uid))
  return as(uid)
}
const join = async (admin: string, uid: string, gid: string) => {
  const { code } = await groups.createInvite(as(admin), person(admin), gid)
  await groups.joinGroup(as(uid), person(uid), (await groups.loadInvite(as(uid), code))!)
}
const all = async (path: string) => {
  let size = 0
  await env.withSecurityRulesDisabled(async (c) => {
    size = (await getDocs(collection(c.firestore() as unknown as Firestore, path))).size
  })
  return size
}
/** ada runs G with ben. ben and cat share another group. eve knows nobody. */
async function world() {
  const [ada, ben, cat, eve] = await Promise.all(['ada', 'ben', 'cat', 'eve'].map(signUp))
  const gid = await groups.createGroup(ada, person('ada'), 'G')
  await join('ada', 'ben', gid)
  const other = await groups.createGroup(ben, person('ben'), 'Other')
  await join('ben', 'cat', other)
  const group = async () => (await groups.loadGroup(ada, gid))!
  return { ada, ben, cat, eve, gid, other, group }
}

describe('shop window', () => {
  test('shows name, size and one line to the link holder only, until turned off', async () => {
    const { ada, ben, eve, gid, group } = await world()
    await assertFails(reach.openWindow(ben, await group(), 'We run'))
    const code = await reach.openWindow(ada, await group(), 'We run')
    expect(await reach.loadWindow(nobody(), code)).toMatchObject({ groupName: 'G', size: 2, line: 'We run' })
    await assertFails(getDocs(collection(eve, 'windows')))
    await assertFails(getDoc(doc(eve, 'groups', gid)))
    await assertFails(updateDoc(doc(ben, 'windows', code), { line: 'Changed' }))
    await assertFails(updateDoc(doc(ada, 'windows', code), { size: 20 }))
    await assertFails(updateDoc(doc(ada, 'windows', code), { adminName: 'ada' }))
    await reach.closeWindow(ada, gid, code)
    expect(await reach.loadWindow(nobody(), code)).toBeNull()
  })

  test('asking needs the live link, and joining needs the admin’s yes, once', async () => {
    const { ada, ben, eve, gid, group } = await world()
    const code = await reach.openWindow(ada, await group(), 'We run')
    const shown = (await reach.loadWindow(eve, code))!
    await assertFails(reach.askToJoin(eve, person('eve'), shown, 'a-made-up-code-1234'))
    await assertFails(reach.askToJoin(eve, { ...person('eve'), name: 'ada' }, shown, code))
    await assertSucceeds(reach.askToJoin(eve, person('eve'), shown, code))
    await assertFails(reach.joinApproved(eve, person('eve'), gid))
    await assertFails(reach.approve(eve, gid, 'eve'))
    await assertFails(reach.approve(ben, gid, 'eve'))
    await assertFails(getDoc(doc(ben, 'groups', gid, 'requests', 'eve')))
    await assertSucceeds(reach.approve(ada, gid, 'eve'))
    await assertSucceeds(reach.joinApproved(eve, person('eve'), gid))
    expect(await all(`groups/${gid}/requests`)).toBe(0)
    await groups.removeMember(ada, gid, 'eve')
    await assertFails(reach.joinApproved(eve, person('eve'), gid))
  })

  test('a member’s visit brings the size up to date', async () => {
    const { ada, ben, cat, gid, group } = await world()
    const code = await reach.openWindow(ada, await group(), 'We run')
    await join('ada', 'cat', gid)
    await reach.refreshWindow(ben, await group())
    expect((await reach.loadWindow(cat, code))?.size).toBe(3)
  })
})

describe('friend of a friend', () => {
  test('a member suggests someone they share another group with, and the admin decides', async () => {
    const { ada, ben, cat, gid, other, group } = await world()
    const theirs = await group()
    await assertFails(reach.suggest(ada, person('ada'), theirs, person('cat'), other))
    await assertFails(reach.suggest(ben, person('ben'), theirs, person('eve'), other))
    await assertFails(reach.suggest(ben, person('ben'), theirs, { uid: 'cat', name: 'Someone else' }, other))
    await assertSucceeds(reach.suggest(ben, person('ben'), theirs, person('cat'), other))
    await assertFails(reach.joinApproved(cat, person('cat'), gid))
    await assertSucceeds(reach.approve(ada, gid, 'cat'))
    expect(await reach.loadMyRequests(cat, 'cat')).toMatchObject([{ gid, groupName: 'G', byName: 'ben', approved: true }])
    await assertFails(getDocs(query(collectionGroup(ada, 'requests'), where('uid', '==', 'cat'))))
    await assertSucceeds(reach.joinApproved(cat, person('cat'), gid))
  })

  test('deleting an account takes its requests and the suggestions it made', async () => {
    const { ada, ben, eve, gid, other, group } = await world()
    await reach.suggest(ben, person('ben'), await group(), person('cat'), other)
    const code = await reach.openWindow(ada, await group(), 'We run')
    await reach.askToJoin(eve, person('eve'), (await reach.loadWindow(eve, code))!, code)
    for (const [db, uid] of [[ben, 'ben'], [eve, 'eve']] as const) {
      await markDeleting(db, uid)
      await eraseAccountData(db, uid)
    }
    expect(await all(`groups/${gid}/requests`)).toBe(0)
  })
})

describe('a goal between two groups', () => {
  test('one admin proposes, the other agrees, and each group sees only the goal', async () => {
    const { ada, ben, cat, eve, gid, other, group } = await world()
    await assertFails(reach.proposeGoal(ben, await group(), 'Plant 100 trees', '2027-06-30'))
    const code = await reach.proposeGoal(ada, await group(), 'Plant 100 trees', '2027-06-30')
    const theirs = (await groups.loadGroup(ben, other))!
    await assertFails(reach.agreeGoal(cat, code, theirs))
    await assertFails(reach.agreeGoal(ada, code, await group()))
    expect((await reach.loadGoal(eve, code))?.title).toBe('Plant 100 trees')
    await assertSucceeds(reach.agreeGoal(ben, code, theirs))
    await assertFails(reach.agreeGoal(ben, code, theirs))
    expect(await reach.loadGoal(eve, code)).toBeNull()
    for (const q of reach.goalQueries(cat, other)) await assertSucceeds(getDocs(q))
    for (const q of reach.goalQueries(eve, other)) await assertFails(getDocs(q))
    await assertFails(getDocs(collection(cat, 'goals')))
    await assertFails(getDoc(doc(cat, 'groups', gid)))
    await assertFails(reach.endGoal(cat, code))
    await assertFails(setDoc(doc(ben, 'goals', code), { title: 'Mine now' }))
    await assertSucceeds(reach.endGoal(ben, code))
  })

  test('closing a group closes its window and goals', async () => {
    const { ada, ben, gid, group } = await world()
    await reach.openWindow(ada, await group(), 'We run')
    await reach.proposeGoal(ada, await group(), 'Plant trees', '2027-06-30')
    await groups.leaveGroup(ben, 'ben', gid)
    await groups.leaveGroup(ada, 'ada', gid)
    expect([await all('windows'), await all('goals')]).toEqual([0, 0])
  })
})

describe('found in review', () => {
  /** Puts someone else's window code on your own group and writes it as yours. */
  const grab = (db: Firestore, gid: string, code: string, size: number) => {
    const batch = writeBatch(db)
    batch.update(doc(db, 'groups', gid), { window: code })
    batch.set(doc(db, 'windows', code), { gid, groupName: 'G', line: 'Mine', size, at: serverTimestamp() })
    return batch.commit()
  }

  test('a window can’t be taken over, or brought back by someone else once closed', async () => {
    const { ada, eve, gid, group } = await world()
    const code = await reach.openWindow(ada, await group(), 'We run')
    const theirs = await groups.createGroup(eve, person('eve'), 'G')
    await assertFails(grab(eve, theirs, code, 1))
    await reach.closeWindow(ada, gid, code)
    await assertFails(grab(eve, theirs, code, 1))
  })

  test('a missing window document doesn’t stop the group closing', async () => {
    const { ada, ben, gid, group } = await world()
    const code = await reach.openWindow(ada, await group(), 'We run')
    await assertSucceeds(deleteDoc(doc(ada, 'windows', code)))
    await groups.leaveGroup(ben, 'ben', gid)
    await assertSucceeds(groups.leaveGroup(ada, 'ada', gid))
  })

  test('nothing extra can be tucked into a window', async () => {
    const { ada, group } = await world()
    const code = await reach.openWindow(ada, await group(), 'We run')
    await assertFails(updateDoc(doc(ada, 'windows', code), { at: { members: ['ben'] } }))
  })

  test('joining by invite uses up an approval, so removal still means removal', async () => {
    const { ada, eve, gid, group } = await world()
    const code = await reach.openWindow(ada, await group(), 'We run')
    await reach.askToJoin(eve, person('eve'), (await reach.loadWindow(eve, code))!, code)
    await reach.approve(ada, gid, 'eve')
    await join('ada', 'eve', gid)
    expect(await all(`groups/${gid}/requests`)).toBe(0)
    await groups.removeMember(ada, gid, 'eve')
    await assertFails(reach.joinApproved(eve, person('eve'), gid))
  })

  test('closing a group takes its requests with it', async () => {
    const { ada, ben, gid, other, group } = await world()
    await reach.suggest(ben, person('ben'), await group(), person('cat'), other)
    await groups.leaveGroup(ben, 'ben', gid)
    await groups.leaveGroup(ada, 'ada', gid)
    expect(await all(`groups/${gid}/requests`)).toBe(0)
  })

  test('someone suggested can still ask for themselves', async () => {
    const { ada, ben, cat, gid, other, group } = await world()
    await reach.suggest(ben, person('ben'), await group(), person('cat'), other)
    const code = await reach.openWindow(ada, await group(), 'We run')
    await assertSucceeds(reach.askToJoin(cat, person('cat'), (await reach.loadWindow(cat, code))!, code))
    expect(await reach.loadRequest(cat, gid, 'cat')).toMatchObject({ byId: null })
  })
})
