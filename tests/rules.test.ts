import { readFileSync } from 'node:fs'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import * as data from '../src/data/groups'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-onrecord',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  })
})
beforeEach(() => env.clearFirestore())
afterAll(() => env.cleanup())

const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore
const anon = () => env.unauthenticatedContext().firestore() as unknown as Firestore
const person = (uid: string): data.Person => ({ uid, name: uid, photo: null })

const signUp = async (uid: string) => {
  await data.createProfile(as(uid), person(uid))
  return as(uid)
}

/** ada is admin of a new group. */
const setup = async () => {
  const ada = await signUp('ada')
  const gid = await data.createGroup(ada, person('ada'), 'The usual four')
  const { code } = await data.createInvite(ada, person('ada'), gid)
  return { ada, gid, code }
}

const join = async (uid: string, code: string) => {
  const db = await signUp(uid)
  const invite = (await data.loadInvite(db, code))!
  await data.joinGroup(db, person(uid), invite)
  return db
}

const groupOf = async (db: Firestore, gid: string) => (await data.loadGroup(db, gid))!
const admin = (fn: (db: Firestore) => Promise<unknown>) =>
  env.withSecurityRulesDisabled((c) => fn(c.firestore() as unknown as Firestore).then(() => undefined))

describe('profiles', () => {
  test('only the owner reads or writes a profile', async () => {
    await signUp('ada')
    await assertFails(getDoc(doc(as('ben'), 'users/ada')))
    await assertFails(getDoc(doc(anon(), 'users/ada')))
    await assertFails(updateDoc(doc(as('ben'), 'users/ada'), { name: 'x' }))
  })

  test('names, extra fields and client clocks are refused', async () => {
    const good = { name: 'ada', photo: null, groupIds: [], deleting: false, createdAt: serverTimestamp() }
    const ref = doc(as('ada'), 'users/ada')
    await assertFails(setDoc(ref, { ...good, name: '' }))
    await assertFails(setDoc(ref, { ...good, name: ' padded ' }))
    await assertFails(setDoc(ref, { ...good, name: 'a'.repeat(41) }))
    await assertFails(setDoc(ref, { ...good, isAdmin: true }))
    await assertFails(setDoc(ref, { ...good, photo: 'https://tracker.example/p.gif' }))
    await assertFails(setDoc(ref, { ...good, createdAt: Timestamp.fromMillis(0) }))
    await assertSucceeds(setDoc(ref, good))
  })

  test('deleting can never be switched back off, and blocks new groups', async () => {
    const ada = await signUp('ada')
    await updateDoc(doc(ada, 'users/ada'), { deleting: true })
    await assertFails(updateDoc(doc(ada, 'users/ada'), { deleting: false }))
    await assertFails(data.createGroup(ada, person('ada'), 'New'))
  })
})

describe('groups', () => {
  test('a stranger can read nothing about a group', async () => {
    const { gid } = await setup()
    const eve = await signUp('eve')
    await assertFails(getDoc(doc(eve, 'groups', gid)))
    await assertFails(getDocs(collection(eve, 'groups', gid, 'members')))
    await assertFails(getDoc(doc(eve, 'groups', gid, 'members', 'ada')))
    await assertFails(getDoc(doc(anon(), 'groups', gid)))
  })

  test('nobody can slip in without an invitation', async () => {
    const { gid } = await setup()
    const eve = await signUp('eve')
    const batch = writeBatch(eve)
    batch.set(doc(eve, 'groups', gid, 'members', 'eve'), {
      uid: 'eve', name: 'eve', photo: null, joinedAt: serverTimestamp(), letterSealed: false, inviteCode: null,
    })
    batch.update(doc(eve, 'groups', gid), { memberCount: increment(1) })
    batch.update(doc(eve, 'users/eve'), { groupIds: arrayUnion(gid) })
    await assertFails(batch.commit())
  })

  test('the count cannot be changed on its own', async () => {
    const { ada, gid } = await setup()
    await assertFails(updateDoc(doc(ada, 'groups', gid), { memberCount: 0 }))
    await assertFails(updateDoc(doc(as('eve'), 'groups', gid), { memberCount: increment(1) }))
    await assertFails(deleteDoc(doc(ada, 'groups', gid, 'members', 'ada')))
  })

  test('only the admin renames and turns off links', async () => {
    const { ada, gid, code } = await setup()
    const ben = await join('ben', code)
    await assertFails(data.renameGroup(ben, gid, 'Mine now'))
    await assertFails(data.turnOffLinks(ben, gid))
    await assertFails(data.renameGroup(ada, gid, 'a'.repeat(41)))
    await assertSucceeds(data.renameGroup(ada, gid, 'The four'))
  })

  test('a person can be in at most 5 groups', async () => {
    const ada = await signUp('ada')
    for (let i = 0; i < 5; i++) await data.createGroup(ada, person('ada'), `Group ${i}`)
    await assertFails(data.createGroup(ada, person('ada'), 'Sixth'))
  })

  test('the group list cannot be edited to dodge the cap', async () => {
    const { ada, gid } = await setup()
    await assertFails(updateDoc(doc(ada, 'users/ada'), { groupIds: arrayRemove(gid) }))
    await assertFails(updateDoc(doc(ada, 'users/ada'), { groupIds: arrayUnion('made-up') }))
  })

  test('a group cannot be created without listing it on the profile', async () => {
    const ada = await signUp('ada')
    const batch = writeBatch(ada)
    batch.set(doc(ada, 'groups/g1'), {
      name: 'G', adminId: 'ada', memberCount: 1, inviteEpoch: 0, lastRemoved: null, createdAt: serverTimestamp(),
    })
    batch.set(doc(ada, 'groups/g1/members/ada'), {
      uid: 'ada', name: 'ada', photo: null, joinedAt: serverTimestamp(), letterSealed: false, inviteCode: null,
    })
    await assertFails(batch.commit())
  })
})

describe('invitations', () => {
  test('anyone with the exact code can read it, nobody can list', async () => {
    const { code } = await setup()
    await assertSucceeds(getDoc(doc(anon(), 'invites', code)))
    await assertFails(getDocs(collection(anon(), 'invites')))
    await assertFails(getDocs(collection(as('ada'), 'invites')))
  })

  test('outsiders cannot make invitations', async () => {
    const { gid } = await setup()
    const eve = await signUp('eve')
    await assertFails(data.createInvite(eve, person('eve'), gid))
    await assertFails(
      setDoc(doc(eve, 'invites', data.newInviteCode()), {
        gid, groupName: 'The usual four', inviterId: 'eve', inviterName: 'eve', epoch: 0, createdAt: serverTimestamp(),
      }),
    )
  })

  test('joining works and raises the count by one', async () => {
    const { gid, code } = await setup()
    const ben = await join('ben', code)
    expect((await groupOf(ben, gid)).memberCount).toBe(2)
    expect((await data.loadMembers(ben, gid)).map((m) => m.uid)).toEqual(['ada', 'ben'])
  })

  test('an expired code is refused', async () => {
    const { gid, code } = await setup()
    await admin((db) =>
      updateDoc(doc(db, 'invites', code), { createdAt: Timestamp.fromMillis(Date.now() - 15 * 86400_000) }),
    )
    const ben = await signUp('ben')
    expect(await data.loadInvite(ben, code)).toBeNull()
    await assertFails(data.joinGroup(ben, person('ben'), { code, gid, groupName: '', inviterName: '', epoch: 0 }))
  })

  test('a switched-off code is refused', async () => {
    const { ada, gid, code } = await setup()
    await data.turnOffLinks(ada, gid)
    const ben = await signUp('ben')
    expect(await data.loadInvite(ben, code)).toBeNull()
    await assertFails(data.joinGroup(ben, person('ben'), { code, gid, groupName: '', inviterName: '', epoch: 0 }))
  })

  test("another group's code is refused", async () => {
    const { ada, code } = await setup()
    const other = await data.createGroup(ada, person('ada'), 'Other')
    const ben = await signUp('ben')
    await assertFails(data.joinGroup(ben, person('ben'), { code, gid: other, groupName: '', inviterName: '', epoch: 0 }))
  })

  test('the 21st person is refused', async () => {
    const { gid, code } = await setup()
    await admin((db) => updateDoc(doc(db, 'groups', gid), { memberCount: 19 }))
    await assertSucceeds(join('ben', code))
    await assertFails(join('cy', code))
  })
})

describe('leaving and removing', () => {
  test('a removed member loses access at once and the old link dies', async () => {
    const { ada, gid, code } = await setup()
    const ben = await join('ben', code)
    await data.removeMember(ada, gid, 'ben')
    await assertFails(getDoc(doc(ben, 'groups', gid)))
    await assertFails(getDocs(collection(ben, 'groups', gid, 'members')))
    expect(await data.loadInvite(ben, code)).toBeNull()
    await assertFails(data.joinGroup(ben, person('ben'), { code, gid, groupName: '', inviterName: '', epoch: 0 }))
    expect(await data.loadMyGroups(ben, 'ben', [gid])).toEqual([])
    expect((await getDoc(doc(ben, 'users/ben'))).data()?.groupIds).toEqual([])
  })

  test('only the admin can remove someone', async () => {
    const { gid, code } = await setup()
    const ben = await join('ben', code)
    await assertFails(data.removeMember(ben, gid, 'ada'))
  })

  test('one decrement cannot remove two people', async () => {
    const { ada, gid, code } = await setup()
    await join('ben', code)
    await join('cy', code)
    const batch = writeBatch(ada)
    batch.delete(doc(ada, 'groups', gid, 'members', 'ben'))
    batch.delete(doc(ada, 'groups', gid, 'members', 'cy'))
    batch.update(doc(ada, 'groups', gid), { memberCount: increment(-1), inviteEpoch: increment(1), lastRemoved: 'ben' })
    await assertFails(batch.commit())
  })

  test('a member can leave', async () => {
    const { ada, gid, code } = await setup()
    const ben = await join('ben', code)
    await data.leaveGroup(ben, 'ben', gid)
    expect((await groupOf(ada, gid)).memberCount).toBe(1)
    await assertFails(getDoc(doc(ben, 'groups', gid)))
  })

  test('when the admin leaves, the earliest member takes over', async () => {
    const { ada, gid, code } = await setup()
    const ben = await join('ben', code)
    await join('cy', code)
    await data.leaveGroup(ada, 'ada', gid)
    expect((await groupOf(ben, gid)).adminId).toBe('ben')
  })

  test('the admin cannot leave without handing over', async () => {
    const { ada, gid, code } = await setup()
    await join('ben', code)
    const batch = writeBatch(ada)
    batch.delete(doc(ada, 'groups', gid, 'members', 'ada'))
    batch.update(doc(ada, 'users/ada'), { groupIds: arrayRemove(gid) })
    batch.update(doc(ada, 'groups', gid), { memberCount: increment(-1), lastRemoved: 'ada' })
    await assertFails(batch.commit())
  })

  test('the last person leaving deletes the group', async () => {
    const { ada, gid, code } = await setup()
    await data.leaveGroup(ada, 'ada', gid)
    await admin(async (db) => expect((await getDoc(doc(db, 'groups', gid))).exists()).toBe(false))
    expect(await data.loadInvite(anon(), code)).toBeNull()
  })

  test('renaming yourself updates your membership', async () => {
    const { ada, gid } = await setup()
    await data.renameSelf(ada, 'ada', 'Ada L', [gid])
    expect((await data.loadMembers(ada, gid))[0].name).toBe('Ada L')
    await assertFails(updateDoc(doc(ada, 'groups', gid, 'members', 'ada'), { name: 'Someone else' }))
  })
})

describe('found in review', () => {
  test('an old link cannot reach a group recreated under the same id', async () => {
    const { ada, gid, code } = await setup()
    await data.leaveGroup(ada, 'ada', gid)
    const eve = await signUp('eve')
    const batch = writeBatch(eve)
    batch.set(doc(eve, 'groups', gid), {
      name: 'Evil', adminId: 'eve', memberCount: 1, inviteEpoch: 0, lastRemoved: null, createdAt: serverTimestamp(),
    })
    batch.set(doc(eve, 'groups', gid, 'members', 'eve'), {
      uid: 'eve', name: 'eve', photo: null, joinedAt: serverTimestamp(), letterSealed: false, inviteCode: null,
    })
    batch.update(doc(eve, 'users/eve'), { groupIds: arrayUnion(gid) })
    await batch.commit()
    const ben = await signUp('ben')
    expect(await data.loadInvite(ben, code)).toBeNull()
    await assertFails(data.joinGroup(ben, person('ben'), { code, gid, groupName: '', inviterName: '', epoch: 0 }))
  })

  test('only Google photos are accepted, and a changed picture does not lock anyone out', async () => {
    const tracker = 'https://tracker.example/p.gif'
    const google = 'https://lh3.googleusercontent.com/a/old'
    const withPicture = (picture: string) =>
      env.authenticatedContext('gia', { picture }).firestore() as unknown as Firestore
    await assertFails(data.createProfile(withPicture(tracker), { uid: 'gia', name: 'gia', photo: tracker }))
    await data.createProfile(withPicture(google), { uid: 'gia', name: 'gia', photo: google })
    await assertSucceeds(
      data.createGroup(withPicture(`${google}-new`), { uid: 'gia', name: 'gia', photo: google }, 'G'),
    )
  })

  test('invisible names are refused', async () => {
    for (const name of ['\u00a0', '\u200b', '\u200b\u200b'])
      await assertFails(data.createProfile(as('ada'), { uid: 'ada', name, photo: null }))
    await assertSucceeds(data.createProfile(as('ada'), { uid: 'ada', name: 'Àbíkẹ́ 🌱', photo: null }))
  })

  test('renaming and creating still work after being removed from a group', async () => {
    const { ada, gid, code } = await setup()
    const ben = await join('ben', code)
    for (let i = 0; i < 4; i++) await data.createGroup(ben, person('ben'), `Group ${i}`)
    await data.removeMember(ada, gid, 'ben')
    const listed = (await getDoc(doc(ben, 'users/ben'))).data()!.groupIds
    await assertSucceeds(data.renameSelf(ben, 'ben', 'Benny', listed))
    await assertSucceeds(data.createGroup(ben, { ...person('ben'), name: 'Benny' }, 'Fifth'))
  })
})
