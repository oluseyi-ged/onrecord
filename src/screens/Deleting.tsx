import { deleteUser } from 'firebase/auth'
import { useCallback, useEffect, useState } from 'react'
import { eraseAccountData } from '../data/account'
import { auth, db } from '../firebase'
import { ErrorText, errorCode, errorMessage } from '../ui'
import { SignInAgain } from './reauth'

// Shared, so a screen that remounts joins the run in progress instead of starting another.
let running: Promise<void> | null = null

function finish() {
  running ??= (async () => {
    const user = auth.currentUser
    if (!user) return
    // Another device doing the same thing can get in the way once.
    await eraseAccountData(db, user.uid).catch(() => eraseAccountData(db, user.uid))
    await deleteUser(user)
  })().finally(() => {
    running = null
  })
  return running
}

export function Deleting() {
  const [error, setError] = useState<unknown>(null)
  const start = useCallback(() => {
    setError(null)
    return finish().catch(setError)
  }, [])
  useEffect(() => void start(), [start])

  return (
    <main className="screen pad">
      <h1 className="display">Deleting your account</h1>
      {error === null ? (
        <p role="status">Keep this open until it finishes.</p>
      ) : errorCode(error) === 'auth/requires-recent-login' ? (
        <>
          <p>Sign in again to finish.</p>
          <SignInAgain action="Finish deleting" then={start} />
        </>
      ) : (
        <div className="stack">
          <ErrorText>{errorMessage(error)}</ErrorText>
          <button type="button" className="btn" onClick={() => void start()}>Try again</button>
        </div>
      )}
    </main>
  )
}
