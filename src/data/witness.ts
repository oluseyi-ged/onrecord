import {
  collectionGroup, deleteDoc, doc, query, serverTimestamp, setDoc, updateDoc, where, type Firestore, type Timestamp,
} from 'firebase/firestore'

export interface Witness {
  ownerId: string
  witnessId: string
  witnessName: string
  gid: string
  answer: 'yes' | 'no' | null
  confirmed: 'yes' | null
  at: Timestamp
}

/** How long a finished plan waits for its witness before it simply shows as done. */
export const WITNESS_DAYS = 7

export const witnessRef = (db: Firestore, ownerId: string, planId: string, id: 'one' | 'talk' = 'one') =>
  doc(db, 'users', ownerId, 'plans', planId, 'witness', id)

export const askWitness = (
  db: Firestore,
  ownerId: string,
  planId: string,
  friend: { uid: string; name: string },
  gid: string,
) =>
  setDoc(witnessRef(db, ownerId, planId), {
    ownerId,
    witnessId: friend.uid,
    witnessName: friend.name,
    gid,
    answer: null,
    confirmed: null,
    at: serverTimestamp(),
  })

export const dismissWitness = (db: Firestore, ownerId: string, planId: string) =>
  deleteDoc(witnessRef(db, ownerId, planId))

export const answerWitness = (db: Firestore, ownerId: string, planId: string, answer: 'yes' | 'no') =>
  updateDoc(witnessRef(db, ownerId, planId), { answer })

export const confirmDone = (db: Firestore, ownerId: string, planId: string) =>
  updateDoc(witnessRef(db, ownerId, planId), { confirmed: 'yes' })

/** "Let's talk first." Only the owner and the witness can ever see it. */
export const talkFirst = (db: Firestore, ownerId: string, planId: string, witnessId: string) =>
  setDoc(witnessRef(db, ownerId, planId, 'talk'), { ownerId, witnessId, at: serverTimestamp() })

/** Your plans' witnesses, the plans you witness, or those asked for in one group. */
export const witnessQuery = (db: Firestore, field: 'ownerId' | 'witnessId' | 'gid', value: string) =>
  query(collectionGroup(db, 'witness'), where(field, '==', value))
