import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'

const draftRef = (db: Firestore, uid: string) => doc(db, 'users', uid, 'drafts', 'letter-2027')
const letterRef = (db: Firestore, uid: string) => doc(db, 'letters', `${uid}_2027`)
const memberRef = (db: Firestore, gid: string, uid: string) => doc(db, 'groups', gid, 'members', uid)

export const loadDraft = async (db: Firestore, uid: string): Promise<string> =>
  (await getDoc(draftRef(db, uid))).data()?.text ?? ''

export const saveDraft = (db: Firestore, uid: string, text: string) =>
  setDoc(draftRef(db, uid), { text, updatedAt: serverTimestamp() })

/** Sealing moves the words out of reach and records that it happened. */
export async function sealLetter(db: Firestore, uid: string, text: string) {
  const at = serverTimestamp()
  const batch = writeBatch(db)
  batch.set(letterRef(db, uid), { ownerId: uid, text, sealedAt: at })
  batch.delete(draftRef(db, uid))
  batch.update(doc(db, 'users', uid), { sealedAt: at })
  await batch.commit()
}

/** Refused by the rules until it opens. */
export const openLetter = async (db: Firestore, uid: string): Promise<string> =>
  (await getDoc(letterRef(db, uid))).data()?.text ?? ''

/** Shows friends who has sealed one, or hides it. Safe to run again. */
export async function showSealed(db: Firestore, uid: string, groupIds: string[], show: boolean) {
  for (const gid of groupIds) {
    const member = await getDoc(memberRef(db, gid, uid))
    if (member.exists() && member.data().letterSealed !== show) await updateDoc(member.ref, { letterSealed: show })
  }
}

export const setHideSeal = (db: Firestore, uid: string, hideSeal: boolean) =>
  updateDoc(doc(db, 'users', uid), { hideSeal })
