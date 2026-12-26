import { collection, doc, getDoc, serverTimestamp, setDoc, updateDoc, type Firestore } from 'firebase/firestore'
// Guesses are secret until December, so like the letter they are never kept on the device.
import * as lite from 'firebase/firestore/lite'

/** Today in Lagos, as "2027-01-20". */
export const lagosDay = (now: number) => new Date(now + 3_600_000).toISOString().slice(0, 10)

/** The month in Lagos, as "2027-01". A focus lasts until it changes. */
export const lagosMonth = (now: number) => lagosDay(now).slice(0, 7)

/** The plan in focus this month, if any. */
export const focusedPlan = (focus: string | null | undefined, now: number) =>
  focus?.startsWith(`${lagosMonth(now)}:`) ? focus.slice(8) : null

/** Shows each group the focus only where it can already see that plan. */
export async function shareFocus(db: Firestore, uid: string, focus: string | null, groupIds: string[]) {
  const planId = focus?.slice(8)
  for (const gid of groupIds) {
    const member = await getDoc(doc(db, 'groups', gid, 'members', uid))
    if (!member.exists()) continue
    const copy = planId ? await getDoc(doc(db, 'groups', gid, 'plans', `${uid}_${planId}`)) : null
    const next = copy?.exists() && !copy.data().private ? focus : null
    if ((member.data().focus ?? null) !== next) await updateDoc(member.ref, { focus: next })
  }
}

export async function setFocus(db: Firestore, uid: string, planId: string | null, now: number, groupIds: string[]) {
  const focus = planId ? `${lagosMonth(now)}:${planId}` : null
  await updateDoc(doc(db, 'users', uid), { focus })
  await shareFocus(db, uid, focus, groupIds)
}

export interface Cheer {
  eventId: string
  ownerId: string
}

/** "I saw this." One per person per entry, and never counted. */
export const cheer = (db: Firestore, gid: string, uid: string, entry: { id: string; ownerId: string }) =>
  setDoc(doc(db, 'groups', gid, 'cheers', `${entry.id}_${uid}`), {
    eventId: entry.id,
    ownerId: uid,
    entryOwnerId: entry.ownerId,
    at: serverTimestamp(),
  })

export { withdrawAsk } from './asks'

export interface Ask {
  id: string
  ownerId: string
  planId: string
  friendId: string
  step: string
  by: string
  answer: 'yes' | 'no' | null
}

export const askFriend = (db: Firestore, gid: string, ask: Pick<Ask, 'ownerId' | 'planId' | 'friendId' | 'step' | 'by'>) =>
  setDoc(doc(db, 'groups', gid, 'asks', `${ask.ownerId}_${ask.planId}`), {
    ...ask,
    step: ask.step.trim(),
    answer: null,
    at: serverTimestamp(),
  })

export const answerAsk = (db: Firestore, gid: string, id: string, answer: 'yes' | 'no') =>
  updateDoc(doc(collection(db, 'groups', gid, 'asks'), id), { answer })

export interface Guess {
  authorName: string
  text: string
}

export const GUESS_LIMIT = 200

export async function guess(
  vault: lite.Firestore,
  author: { uid: string; name: string },
  subjectId: string,
  gid: string,
  text: string,
) {
  const id = `${subjectId}_${author.uid}`
  const batch = lite.writeBatch(vault)
  batch.set(lite.doc(vault, 'predictions', id), { subjectId, authorId: author.uid, gid, at: lite.serverTimestamp() })
  batch.set(lite.doc(vault, 'predictions', id, 'sealed', 'guess'), { authorName: author.name, text: text.trim() })
  await batch.commit()
}

export const hasGuessed = async (vault: lite.Firestore, authorId: string, subjectId: string) =>
  (await lite.getDoc(lite.doc(vault, 'predictions', `${subjectId}_${authorId}`))).exists()

/** Refused by the rules until the letters open. */
export async function loadGuesses(vault: lite.Firestore, uid: string): Promise<Guess[]> {
  const about = await lite.getDocs(lite.query(lite.collection(vault, 'predictions'), lite.where('subjectId', '==', uid)))
  const opened = await Promise.all(about.docs.map((d) => lite.getDoc(lite.doc(d.ref, 'sealed', 'guess'))))
  return opened.flatMap((d) => (d.exists() ? [d.data() as Guess] : []))
}
