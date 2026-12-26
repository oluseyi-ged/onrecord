// "How far?" once a month. You see the others only after posting yours, until it closes.
import { collection, doc, getDoc, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore'

export interface Answer {
  ownerId: string
  name: string
  text: string
}

export const ANSWER_LIMIT = 140

export const answersOf = (db: Firestore, gid: string, month: string) =>
  collection(db, 'groups', gid, 'rollcalls', month, 'answers')

export const answer = (db: Firestore, gid: string, month: string, by: { uid: string; name: string }, text: string) =>
  setDoc(doc(answersOf(db, gid, month), by.uid), {
    ownerId: by.uid,
    name: by.name,
    text: text.trim(),
    at: serverTimestamp(),
  })

export const hasAnswered = async (db: Firestore, gid: string, month: string, uid: string) =>
  (await getDoc(doc(answersOf(db, gid, month), uid))).exists()
