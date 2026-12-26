import { doc, getDoc, updateDoc, type Firestore } from 'firebase/firestore'
// The words themselves only go through the Lite client, which keeps nothing on the device.
import * as lite from 'firebase/firestore/lite'

const draftRef = (vault: lite.Firestore, uid: string) => lite.doc(vault, 'users', uid, 'drafts', 'letter-2027')
const letterRef = (vault: lite.Firestore, uid: string) => lite.doc(vault, 'letters', `${uid}_2027`)
const memberRef = (db: Firestore, gid: string, uid: string) => doc(db, 'groups', gid, 'members', uid)

export const loadDraft = async (vault: lite.Firestore, uid: string): Promise<string> =>
  (await lite.getDoc(draftRef(vault, uid))).data()?.text ?? ''

export const saveDraft = (vault: lite.Firestore, uid: string, text: string) =>
  lite.setDoc(draftRef(vault, uid), { text, updatedAt: lite.serverTimestamp() })

/** Sealing moves the words out of reach and records that it happened. */
export async function sealLetter(vault: lite.Firestore, uid: string, text: string) {
  const at = lite.serverTimestamp()
  const batch = lite.writeBatch(vault)
  batch.set(letterRef(vault, uid), { ownerId: uid, text, sealedAt: at })
  batch.delete(draftRef(vault, uid))
  batch.update(lite.doc(vault, 'users', uid), { sealedAt: at })
  await batch.commit()
}

/** Refused by the rules until it opens. */
export const openLetter = async (vault: lite.Firestore, uid: string): Promise<string> =>
  (await lite.getDoc(letterRef(vault, uid))).data()?.text ?? ''

/** Shows friends who has sealed one, or hides it. Safe to run again. */
export async function showSealed(db: Firestore, uid: string, groupIds: string[], show: boolean) {
  for (const gid of groupIds) {
    const member = await getDoc(memberRef(db, gid, uid))
    if (member.exists() && member.data().letterSealed !== show) await updateDoc(member.ref, { letterSealed: show })
  }
}

export const setHideSeal = (db: Firestore, uid: string, hideSeal: boolean) =>
  updateDoc(doc(db, 'users', uid), { hideSeal })
