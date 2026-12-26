import { signOut } from 'firebase/auth'
import { doc, getDocFromServer } from 'firebase/firestore'
import { useEffect, useState, type FormEvent } from 'react'
import { createProfile } from '../data/groups'
import { auth, db } from '../firebase'
import { useSession } from '../session'
import { ErrorText, Field, useAction } from '../ui'
import { displayNameError, googlePhoto, LIMITS } from '../validate'
import { Deleting } from './Deleting'

export function NameStep() {
  const { user } = useSession()
  const [name, setName] = useState(() => (user?.displayName ?? '').slice(0, LIMITS.displayName))
  const [tried, setTried] = useState(false)
  const { busy, error, run } = useAction()

  // A deletion stopped just short of removing the sign-in. Finish it.
  const [deleted, setDeleted] = useState(false)
  useEffect(() => {
    if (user) getDocFromServer(doc(db, 'deletedUsers', user.uid)).then((s) => setDeleted(s.exists()), () => {})
  }, [user])

  function submit(event: FormEvent) {
    event.preventDefault()
    setTried(true)
    if (!user || displayNameError(name)) return
    void run(() => createProfile(db, { uid: user.uid, name: name.trim(), photo: googlePhoto(user.photoURL) }))
  }

  if (deleted) return <Deleting />

  return (
    <main className="screen pad">
      <h1 className="display">What should friends call you?</h1>
      <form className="stack" onSubmit={submit} noValidate>
        <Field id="name" label="Your name" autoComplete="name" maxLength={LIMITS.displayName} value={name}
          onChange={(e) => setName(e.target.value)} error={tried ? displayNameError(name) : null} />
        <ErrorText>{error}</ErrorText>
        <button className="btn btn-big" disabled={busy}>
          Continue
        </button>
        <button type="button" className="link" onClick={() => void signOut(auth)}>
          Use a different account
        </button>
      </form>
    </main>
  )
}
