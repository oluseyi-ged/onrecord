import { useState, type ReactNode } from 'react'

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'That email and password don’t match.',
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
  'auth/weak-password': 'Choose a longer password.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/popup-closed-by-user': 'Sign-in was closed before it finished.',
  'auth/unauthorized-domain': 'Sign-in isn’t set up for this address yet.',
  'permission-denied': 'That isn’t allowed. Reload the page and try again.',
  unavailable: 'No connection. Check your internet and try again.',
}

export const errorCode = (error: unknown) => (error as { code?: string } | null)?.code ?? ''
export const errorMessage = (error: unknown) => MESSAGES[errorCode(error)] ?? 'Something went wrong. Try again.'

/** Runs one write at a time and keeps its error on screen. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run(action: () => Promise<unknown>, describe = errorMessage) {
    setError(null)
    if (!navigator.onLine) return setError('You’re offline. This needs a connection.')
    setBusy(true)
    try {
      await action()
    } catch (e: unknown) {
      setError(describe(e))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

export function ErrorText({ children, id }: { children: ReactNode; id?: string }) {
  if (!children) return null
  return (
    <p className="error" role="alert" id={id}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="8.75" fill="none" stroke="currentColor" strokeWidth="2.5" />
        <path d="M10 5.5v5.5M10 13.5v1.5" stroke="currentColor" strokeWidth="2.5" />
      </svg>
      <span>{children}</span>
    </p>
  )
}

export function Field({
  label,
  id,
  error,
  ...input
}: { label: string; id: string; error?: string | null } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} {...input} />
      <ErrorText id={`${id}-error`}>{error}</ErrorText>
    </div>
  )
}

export function TextArea({
  label,
  id,
  error,
  ...input
}: { label: string; id: string; error?: string | null } & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} {...input} />
      <ErrorText id={`${id}-error`}>{error}</ErrorText>
    </div>
  )
}

export const Loading = () => (
  <main className="screen pad">
    <p role="status">Loading…</p>
  </main>
)

/** A second tap before anything that can't be taken back with one. */
export function Confirm({ label, question, action, onConfirm }: {
  label: ReactNode
  question: string
  action: string
  onConfirm: () => Promise<unknown>
}) {
  const [asking, setAsking] = useState(false)
  const { busy, error, run } = useAction()
  if (!asking)
    return (
      <button type="button" className="link" onClick={() => setAsking(true)}>
        {label}
      </button>
    )
  return (
    <div className="stack confirm">
      <p>{question}</p>
      <ErrorText>{error}</ErrorText>
      <button type="button" className="btn" disabled={busy}
        onClick={() => void run(async () => { await onConfirm(); setAsking(false) })}>
        {action}
      </button>
      <button type="button" className="link" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </div>
  )
}
