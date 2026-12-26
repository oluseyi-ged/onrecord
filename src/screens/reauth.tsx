import { EmailAuthProvider, GoogleAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup } from 'firebase/auth'
import { useState, type FormEvent } from 'react'
import { auth } from '../firebase'
import { ErrorText, Field, useAction } from '../ui'

const hasPassword = () => !!auth.currentUser?.providerData.some((p) => p.providerId === 'password')

/** Signing in again proves it's really you before anything is removed. */
export function SignInAgain({ action, then }: { action: string; then: () => Promise<unknown> }) {
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAction()

  function submit(event: FormEvent) {
    event.preventDefault()
    const user = auth.currentUser
    if (!user) return
    void run(async () => {
      if (hasPassword())
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email ?? '', password))
      else await reauthenticateWithPopup(user, new GoogleAuthProvider())
      await then()
    })
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      {hasPassword() && (
        <Field id="again" label="Your password" type="password" autoComplete="current-password"
          value={password} onChange={(e) => setPassword(e.target.value)} />
      )}
      <ErrorText>{error}</ErrorText>
      <button className="btn" disabled={busy || (hasPassword() && !password)}>
        {busy ? 'Working…' : action}
      </button>
    </form>
  )
}
