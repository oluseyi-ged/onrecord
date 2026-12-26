// What reaches past one group. Nothing here can be listed or searched: you need the link, or to know the person.
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type Timestamp,
} from 'firebase/firestore'
import { isDenied, joinGroup, newInviteCode, type Group, type Person } from './groups'

export const LINE_LIMIT = 100
export const GOAL_LIMIT = 80
/** How long a goal link waits for the other admin. */
export const GOAL_DAYS = 14

export interface Request {
  gid: string
  uid: string
  name: string
  groupName: string
  byId: string | null
  byName: string | null
  approved: boolean
}

export interface ShopWindow {
  gid: string
  groupName: string
  line: string
  size: number
}

export interface Goal {
  code: string
  title: string
  by: string
  gidA: string
  nameA: string
  gidB: string | null
  nameB: string | null
  at: Timestamp
}

const requestRef = (db: Firestore, gid: string, uid: string) => doc(db, 'groups', gid, 'requests', uid)
const windowRef = (db: Firestore, code: string) => doc(db, 'windows', code)
const goalRef = (db: Firestore, code: string) => doc(db, 'goals', code)

/** What the link holder may see, or null if the link is off or unknown. */
export async function loadWindow(db: Firestore, code: string): Promise<ShopWindow | null> {
  try {
    const snap = await getDoc(windowRef(db, code))
    return snap.exists() ? (snap.data() as ShopWindow) : null
  } catch (error: unknown) {
    if (isDenied(error)) return null
    throw error
  }
}

export async function openWindow(db: Firestore, group: Group, line: string) {
  // Starts with the group's id, which the rules insist on: no other group can ever use it.
  const code = group.window ?? `${group.id}-${newInviteCode()}`
  const batch = writeBatch(db)
  batch.update(doc(db, 'groups', group.id), { window: code })
  batch.set(windowRef(db, code), {
    gid: group.id,
    groupName: group.name,
    line: line.trim(),
    size: group.memberCount,
    at: serverTimestamp(),
  })
  await batch.commit()
  return code
}

export async function closeWindow(db: Firestore, gid: string, code: string) {
  const batch = writeBatch(db)
  batch.update(doc(db, 'groups', gid), { window: null })
  batch.delete(windowRef(db, code))
  await batch.commit()
}

/** The size and name on the window can't follow by themselves, so a member's visit brings them up to date. */
export async function refreshWindow(db: Firestore, group: Group) {
  if (!group.window) return
  const shown = await loadWindow(db, group.window)
  if (shown && (shown.size !== group.memberCount || shown.groupName !== group.name))
    await updateDoc(windowRef(db, group.window), { size: group.memberCount, groupName: group.name })
}

export async function askToJoin(db: Firestore, person: Person, offer: ShopWindow, code: string) {
  // Someone may have suggested them already. Asking for themselves takes its place.
  await removeRequest(db, offer.gid, person.uid)
  await setDoc(requestRef(db, offer.gid, person.uid), {
    uid: person.uid,
    name: person.name,
    groupName: offer.groupName,
    code,
    from: null,
    byId: null,
    byName: null,
    approved: false,
    at: serverTimestamp(),
  })
}

/** Suggests someone you share another group with. They hear nothing unless the admin agrees. */
export const suggest = (
  db: Firestore,
  by: Person,
  group: Group,
  them: { uid: string; name: string },
  from: string,
) =>
  setDoc(requestRef(db, group.id, them.uid), {
    uid: them.uid,
    name: them.name,
    groupName: group.name,
    code: null,
    from,
    byId: by.uid,
    byName: by.name,
    approved: false,
    at: serverTimestamp(),
  })

export const approve = (db: Firestore, gid: string, uid: string) =>
  updateDoc(requestRef(db, gid, uid), { approved: true })

/** The admin saying no, or the person themselves changing their mind. */
export const removeRequest = (db: Firestore, gid: string, uid: string) => deleteDoc(requestRef(db, gid, uid))

export async function loadRequest(db: Firestore, gid: string, uid: string): Promise<Request | null> {
  const snap = await getDoc(requestRef(db, gid, uid))
  return snap.exists() ? ({ gid, ...snap.data() } as Request) : null
}

export async function loadMyRequests(db: Firestore, uid: string): Promise<Request[]> {
  const snap = await getDocs(query(collectionGroup(db, 'requests'), where('uid', '==', uid)))
  return snap.docs.map((d) => ({ gid: d.ref.parent.parent!.id, ...d.data() }) as Request)
}

export const joinApproved = (db: Firestore, person: Person, gid: string) => joinGroup(db, person, { gid, code: null })

export async function proposeGoal(db: Firestore, group: Group, title: string, by: string) {
  const code = newInviteCode()
  await setDoc(goalRef(db, code), {
    title: title.trim(),
    by,
    gidA: group.id,
    nameA: group.name,
    gidB: null,
    nameB: null,
    at: serverTimestamp(),
  })
  return code
}

export async function loadGoal(db: Firestore, code: string): Promise<Goal | null> {
  try {
    const snap = await getDoc(goalRef(db, code))
    return snap.exists() ? ({ code, ...snap.data() } as Goal) : null
  } catch (error: unknown) {
    if (isDenied(error)) return null
    throw error
  }
}

export const agreeGoal = (db: Firestore, code: string, group: Group) =>
  updateDoc(goalRef(db, code), { gidB: group.id, nameB: group.name })

export const endGoal = (db: Firestore, code: string) => deleteDoc(goalRef(db, code))

/** The two queries that between them find every goal a group is part of. */
export const goalQueries = (db: Firestore, gid: string) =>
  (['gidA', 'gidB'] as const).map((side) => query(collection(db, 'goals'), where(side, '==', gid)))
