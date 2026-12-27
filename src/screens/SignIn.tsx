import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth'
import { useState, type FormEvent } from 'react'
import { isInAppBrowser } from '../browser'
import { auth } from '../firebase'
import { useSession } from '../session'
import { ErrorText, errorCode, Field, useAction } from '../ui'
import { emailError, passwordError } from '../validate'
import { InstallApp } from './InstallApp'

export const REDIRECT_INSTEAD = ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment']

async function google() {
  const provider = new GoogleAuthProvider()
  try {
    await signInWithPopup(auth, provider)
  } catch (error: unknown) {
    if (!REDIRECT_INSTEAD.includes(errorCode(error))) throw error
    await signInWithRedirect(auth, provider)
  }
}

function OpenInBrowser() {
  const [copied, setCopied] = useState<boolean | null>(null)
  const copy = () =>
    navigator.clipboard.writeText(location.href).then(
      () => setCopied(true),
      () => setCopied(false),
    )
  return (
    <div className="stack notice">
      <p>Google sign-in doesn’t work inside this app. Open this page in Chrome or Safari.</p>
      <button type="button" className="btn" onClick={copy}>
        {copied ? 'Link copied' : 'Copy link'}
      </button>
      {copied === false && <p className="url">{location.href}</p>}
    </div>
  )
}

export function SignInForm() {
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  const [resetSent, setResetSent] = useState(false)
  const { busy, error, run } = useAction()
  const session = useSession()

  function submit(event: FormEvent) {
    event.preventDefault()
    setTried(true)
    if (emailError(email) || passwordError(password)) return
    const call = mode === 'signIn' ? signInWithEmailAndPassword : createUserWithEmailAndPassword
    void run(() => call(auth, email.trim(), password))
  }

  function reset() {
    setTried(true)
    setResetSent(false)
    if (emailError(email)) return
    void run(async () => {
      await sendPasswordResetEmail(auth, email.trim())
      setResetSent(true)
    })
  }

  return (
    <div className="stack">
      {isInAppBrowser(navigator.userAgent) ? (
        <OpenInBrowser />
      ) : (
        <button type="button" className="btn btn-big" disabled={busy} onClick={() => void run(google)}>
          Continue with Google
        </button>
      )}
      <form className="stack" onSubmit={submit} noValidate>
        <h2>{mode === 'signIn' ? 'Sign in with email' : 'Create an account'}</h2>
        <Field id="email" label="Email" type="email" autoComplete="email" value={email}
          onChange={(e) => setEmail(e.target.value)} error={tried ? emailError(email) : null} />
        <Field id="password" label="Password" type="password" value={password}
          autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
          onChange={(e) => setPassword(e.target.value)} error={tried ? passwordError(password) : null} />
        <ErrorText>{error ?? session.error}</ErrorText>
        {resetSent && <p role="status">If that email has an account, a reset link is on its way.</p>}
        <button className="btn" disabled={busy}>
          {mode === 'signIn' ? 'Sign in' : 'Create account'}
        </button>
        <div className="split">
          <button type="button" className="link" onClick={() => setMode(mode === 'signIn' ? 'signUp' : 'signIn')}>
            {mode === 'signIn' ? 'Create an account' : 'I have an account'}
          </button>
          {mode === 'signIn' && (
            <button type="button" className="link" onClick={reset}>
              Forgot password
            </button>
          )}
        </div>
      </form>
    </div>
  )
}

export function SignIn() {
  return (
    <main className="screen pad">
      <p className="wordmark">OnRecord</p>
      <h1 className="display">Put your 2027 on record.</h1>
      <SignInForm />
      <InstallApp className="notice" />
    </main>
  )
}
