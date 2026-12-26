import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
  type WriteBatch,
  where,
} from 'firebase/firestore'
import { dropCopies, unlistGroup } from './plans'
import { withdrawAsk } from './asks'

export interface Profile {
  name: string
  photo: string | null
  groupIds: string[]
  deleting: boolean
  sealedAt?: Timestamp
  hideSeal?: boolean
  focus?: string | null
}

export interface Group {
  id: string
  name: string
  adminId: string
  memberCount: number
  inviteEpoch: number
  window?: string | null
}

export interface Member {
  uid: string
  name: string
  photo: string | null
  joinedAt: Timestamp
  letterSealed: boolean
  focus?: string | null
}

export interface Invite {
  code: string
  gid: string
  groupName: string
  inviterName: string
  epoch: number
}

export type Person = Pick<Member, 'uid' | 'name' | 'photo'>

/** "Kunle joined" or "Kunle left", written in the same batch as the change itself. */
const membershipEntry = (db: Firestore, batch: WriteBatch, gid: string, type: 'joined' | 'left', uid: string, name: string) =>
  batch.set(doc(collection(db, 'groups', gid, 'events')), { type, at: serverTimestamp(), ownerId: uid, name })

const userRef = (db: Firestore, uid: string) => doc(db, 'users', uid)
const groupRef = (db: Firestore, gid: string) => doc(db, 'groups', gid)
const memberRef = (db: Firestore, gid: string, uid: string) => doc(db, 'groups', gid, 'members', uid)

export const isDenied = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === 'permission-denied'

export const createProfile = (db: Firestore, person: Person) =>
  setDoc(userRef(db, person.uid), {
    name: person.name,
    photo: person.photo,
    groupIds: [],
    deleting: false,
    createdAt: serverTimestamp(),
  })

export async function renameSelf(db: Firestore, uid: string, name: string, listed: string[]) {
  const groupIds = (await loadMyGroups(db, uid, listed)).map((g) => g.id)
  const batch = writeBatch(db)
  batch.update(userRef(db, uid), { name })
  for (const gid of groupIds) batch.update(memberRef(db, gid, uid), { name })
  await batch.commit()
}

const memberData = (person: Person, inviteCode: string | null) => ({
  uid: person.uid,
  name: person.name,
  photo: person.photo,
  joinedAt: serverTimestamp(),
  letterSealed: false,
  inviteCode,
})

export async function createGroup(db: Firestore, person: Person, name: string): Promise<string> {
  const ref = doc(collection(db, 'groups'))
  const batch = writeBatch(db)
  batch.set(ref, {
    name,
    adminId: person.uid,
    memberCount: 1,
    inviteEpoch: 0,
    lastRemoved: null,
    createdAt: serverTimestamp(),
  })
  batch.set(memberRef(db, ref.id, person.uid), memberData(person, null))
  batch.update(userRef(db, person.uid), { groupIds: arrayUnion(ref.id) })
  await batch.commit()
  return ref.id
}

export async function loadGroup(db: Firestore, gid: string): Promise<Group | null> {
  const snap = await getDoc(groupRef(db, gid))
  return snap.exists() ? ({ id: gid, ...snap.data() } as Group) : null
}

/** Groups the person still belongs to. Ids left behind by a removal are pruned. */
export async function loadMyGroups(db: Firestore, uid: string, groupIds: string[]): Promise<Group[]> {
  const loaded = await Promise.all(
    groupIds.map(async (gid) => {
      try {
        const group = await loadGroup(db, gid)
        if (group) return group
      } catch (error: unknown) {
        if (!isDenied(error)) throw error
      }
      // Plans first: if this is interrupted, the id is still listed and it runs again.
      await unlistGroup(db, uid, gid)
      await updateDoc(userRef(db, uid), { groupIds: arrayRemove(gid) })
      return null
    }),
  )
  return loaded.filter((g): g is Group => g !== null)
}

/** Listed by the date they joined. Never by anything that compares people. */
export async function loadMembers(db: Firestore, gid: string): Promise<Member[]> {
  const snap = await getDocs(query(collection(db, 'groups', gid, 'members'), orderBy('joinedAt')))
  return snap.docs.map((d) => d.data() as Member)
}

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export const newInviteCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => CODE_ALPHABET[b % 64]).join('')

export async function createInvite(db: Firestore, person: Person, gid: string) {
  const group = await loadGroup(db, gid)
  if (!group) throw new Error('group gone')
  const code = newInviteCode()
  await setDoc(doc(db, 'invites', code), {
    gid: group.id,
    groupName: group.name,
    inviterId: person.uid,
    inviterName: person.name,
    epoch: group.inviteEpoch,
    createdAt: serverTimestamp(),
  })
  return { code, epoch: group.inviteEpoch }
}

/** null when the link is unknown, expired or switched off. The rules decide which. */
export async function loadInvite(db: Firestore, code: string): Promise<Invite | null> {
  try {
    const snap = await getDoc(doc(db, 'invites', code))
    return snap.exists() ? ({ code, ...snap.data() } as Invite) : null
  } catch (error: unknown) {
    if (isDenied(error)) return null
    throw error
  }
}

export const isMember = async (db: Firestore, gid: string, uid: string) =>
  (await getDoc(memberRef(db, gid, uid))).exists()

/** By invite link, or with no code once an admin has approved a request, which the join uses up. */
export async function joinGroup(db: Firestore, person: Person, invite: Invite | { gid: string; code: null }) {
  // A plan can still list this group from before you were removed.
  await unlistGroup(db, person.uid, invite.gid)
  const batch = writeBatch(db)
  batch.set(memberRef(db, invite.gid, person.uid), memberData(person, invite.code))
  batch.update(groupRef(db, invite.gid), { memberCount: increment(1) })
  batch.update(userRef(db, person.uid), { groupIds: arrayUnion(invite.gid) })
  membershipEntry(db, batch, invite.gid, 'joined', person.uid, person.name)
  // Any request or approval is used up, however they got here.
  batch.delete(doc(db, 'groups', invite.gid, 'requests', person.uid))
  await batch.commit()
}

export const renameGroup = (db: Firestore, gid: string, name: string) =>
  updateDoc(groupRef(db, gid), { name })

export const turnOffLinks = (db: Firestore, gid: string) =>
  updateDoc(groupRef(db, gid), { inviteEpoch: increment(1) })

/** Removing someone also turns off every invite link, so they can't walk back in. */
export async function removeMember(db: Firestore, gid: string, uid: string) {
  const batch = writeBatch(db)
  batch.delete(memberRef(db, gid, uid))
  await dropCopies(db, batch, gid, uid)
  batch.update(groupRef(db, gid), {
    memberCount: increment(-1),
    inviteEpoch: increment(1),
    lastRemoved: uid,
  })
  await batch.commit()
}

/** Requests to join, goals shared with other groups, and group plans with their history. */
async function closeOutside(db: Firestore, gid: string) {
  for (const plan of (await getDocs(collection(db, 'groups', gid, 'together'))).docs) {
    // The plan goes first: its lines can't be removed while it stands.
    await deleteDoc(plan.ref)
    for (const event of (await getDocs(collection(plan.ref, 'events'))).docs) await deleteDoc(event.ref)
  }
  const found = await Promise.all([
    getDocs(collection(db, 'groups', gid, 'requests')),
    getDocs(query(collection(db, 'goals'), where('gidA', '==', gid))),
    getDocs(query(collection(db, 'goals'), where('gidB', '==', gid))),
  ])
  for (const snap of found) for (const one of snap.docs) await deleteDoc(one.ref)
}

/** `erasing` is account deletion: no "left" entry, and the plans are removed afterwards. */
export async function leaveGroup(db: Firestore, uid: string, gid: string, erasing = false) {
  const group = await loadGroup(db, gid)
  if (!group) return
  // What closes with the last member goes first and one at a time: one batch could look up too many groups.
  if (group.memberCount === 1) await closeOutside(db, group.id)
  const batch = writeBatch(db)
  batch.delete(memberRef(db, group.id, uid))
  batch.update(userRef(db, uid), { groupIds: arrayRemove(group.id) })
  if (!erasing) await dropCopies(db, batch, gid, uid)
  // Read while still a member. Account deletion finds these itself.
  const asks = erasing ? [] : (await getDocs(query(collection(db, 'groups', gid, 'asks'), where('ownerId', '==', uid)))).docs
  if (group.memberCount === 1) {
    if (group.window) batch.delete(doc(db, 'windows', group.window))
    batch.delete(groupRef(db, group.id))
    batch.set(doc(db, 'deletedGroups', group.id), { at: serverTimestamp() })
  } else {
    const change: Record<string, unknown> = { memberCount: increment(-1), lastRemoved: uid }
    if (group.adminId === uid) {
      const next = (await loadMembers(db, group.id)).find((m) => m.uid !== uid)
      if (next) change.adminId = next.uid
    }
    if (!erasing) membershipEntry(db, batch, gid, 'left', uid, (await getDoc(userRef(db, uid))).data()?.name)
    batch.update(groupRef(db, group.id), change)
  }
  await batch.commit()
  for (const ask of asks) await withdrawAsk(db, gid, ask.id)
  if (!erasing) await unlistGroup(db, uid, gid)
}

export const inviteUrl = (origin: string, code: string) => `${origin}/join/${code}`
