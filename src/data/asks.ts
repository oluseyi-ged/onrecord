// Kept apart so plans and groups can clear an ask without importing the rest of the extras.
import { deleteDoc, doc, type Firestore } from 'firebase/firestore'

export const withdrawAsk = (db: Firestore, gid: string, id: string) => deleteDoc(doc(db, 'groups', gid, 'asks', id))
