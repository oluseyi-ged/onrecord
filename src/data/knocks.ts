import { collectionGroup, doc, query, serverTimestamp, setDoc, where, type Firestore, type Timestamp } from 'firebase/firestore'
import type { Person } from './groups'

export interface Knock {
  ownerId: string
  knockerId: string
  name: string
  at: Timestamp
}

/** A nudge on a friend's quiet plan, seen in one group. It sits with the plan, so it is one per friend per plan. */
export const knock = (db: Firestore, by: Person, ownerId: string, planId: string, gid: string) =>
  setDoc(doc(db, 'users', ownerId, 'plans', planId, 'knocks', by.uid), {
    ownerId,
    knockerId: by.uid,
    name: by.name,
    gid,
    at: serverTimestamp(),
  })

/** Knocks on your plans, or the ones you've made. */
export const knocksQuery = (db: Firestore, side: 'ownerId' | 'knockerId', uid: string) =>
  query(collectionGroup(db, 'knocks'), where(side, '==', uid))
