import {
  arrayRemove,
  collection,
  collectionGroup,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Firestore,
  type Query,
} from 'firebase/firestore'
import { isMember, leaveGroup } from './groups'

/** The one way out. The rules allow none of this until it is set, and it can't be unset. */
export const markDeleting = (db: Firestore, uid: string) => updateDoc(doc(db, 'users', uid), { deleting: true })

async function deleteAll(db: Firestore, refs: DocumentReference[]) {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db)
    for (const ref of refs.slice(i, i + 400)) batch.delete(ref)
    await batch.commit()
  }
}

const found = async (q: Query) => (await getDocsFromServer(q)).docs.map((d) => d.ref)

/** Removes all of a person's data. Safe to run again after an interruption. */
export async function eraseAccountData(db: Firestore, uid: string) {
  const user = doc(db, 'users', uid)
  const profile = await getDocFromServer(user)
  if (!profile.exists()) return
  // The screen can get here before the server has heard. This waits until it has.
  await markDeleting(db, uid)
  for (const gid of profile.data().groupIds as string[]) {
    if (await isMember(db, gid, uid)) await leaveGroup(db, uid, gid, true)
    else await updateDoc(user, { groupIds: arrayRemove(gid) })
  }
  // Across every path, so groups left or removed from long ago are included.
  for (const name of ['events', 'plans', 'cheers', 'asks', 'knocks', 'witness', 'answers'])
    await deleteAll(db, await found(query(collectionGroup(db, name), where('ownerId', '==', uid))))
  await deleteAll(db, await found(query(collectionGroup(db, 'asks'), where('friendId', '==', uid))))
  await deleteAll(db, await found(query(collectionGroup(db, 'cheers'), where('entryOwnerId', '==', uid))))
  await deleteAll(db, await found(query(collectionGroup(db, 'knocks'), where('knockerId', '==', uid))))
  await deleteAll(db, await found(query(collectionGroup(db, 'witness'), where('witnessId', '==', uid))))
  // Off every group plan. The plan itself belongs to the group.
  for (const q of [where('inIds', 'array-contains', uid), where('createdBy', '==', uid)])
    for (const plan of (await getDocsFromServer(query(collectionGroup(db, 'together'), q))).docs)
      await updateDoc(plan.ref, {
        inIds: arrayRemove(uid),
        ...(plan.data().createdBy === uid && { createdBy: null }),
      })
  // Requests to join a group, and suggestions they made about others.
  for (const side of ['uid', 'byId'])
    await deleteAll(db, await found(query(collectionGroup(db, 'requests'), where(side, '==', uid))))
  // Guesses they made and guesses about them. The words go without ever being read.
  for (const side of ['authorId', 'subjectId']) {
    const guesses = await found(query(collection(db, 'predictions'), where(side, '==', uid)))
    await deleteAll(db, guesses.flatMap((ref) => [doc(ref, 'sealed', 'guess'), ref]))
  }
  await deleteAll(db, await found(query(collection(db, 'invites'), where('inviterId', '==', uid))))
  await deleteAll(db, [doc(db, 'letters', `${uid}_2027`), doc(db, 'users', uid, 'drafts', 'letter-2027')])
  const last = writeBatch(db)
  last.delete(user)
  // Stops the same sign-in starting over after removing only what it wanted gone.
  last.set(doc(db, 'deletedUsers', uid), { at: serverTimestamp() })
  await last.commit()
}
