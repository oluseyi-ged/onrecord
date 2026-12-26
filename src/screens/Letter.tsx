import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { loadDraft, openLetter, saveDraft, sealLetter, showSealed } from '../data/letter'
import { db, vault } from '../firebase'
import { Guesses } from './Between'
import { LETTER_LIMIT, LETTER_OPENS, PRIVACY_NOTE, SEAL_BY } from '../plan'
import { useMe } from '../session'
import { Confirm, ErrorText, errorMessage, Loading, TextArea } from '../ui'
import { day } from './PlanRow'
import { useNow } from './useNow'

function Envelope({ pressed }: { pressed: boolean }) {
  return (
    <svg className="envelope" role="img" aria-label="A sealed envelope" viewBox="0 0 346 250">
      <rect width="346" height="250" fill="#F7F5EF" />
      <path d="M0 250 L138 118 M346 250 L208 118" stroke="#1F2A1C" strokeWidth="2.5" />
      <path d="M0 0 L173 150 L346 0" fill="#F7F5EF" stroke="#1F2A1C" strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="1.25" y="1.25" width="343.5" height="247.5" fill="none" stroke="#1F2A1C" strokeWidth="2.5" />
      <g className={pressed ? 'wax press' : 'wax'}>
        <path d="M173 103 C190 99 200 106 209 116 C222 124 220 138 218 150 C221 166 210 175 199 183 C190 195 177 190 166 192 C152 193 145 184 137 175 C125 166 128 152 129 140 C127 125 139 118 148 110 C156 102 164 105 173 103 Z" fill="#E8412C" />
        <circle cx="173" cy="148" r="31" fill="none" stroke="#1F2A1C" strokeWidth="2.5" />
        <path d="M158 148 L169 159 L189 137" fill="none" stroke="#F7F5EF" strokeWidth="6" strokeLinecap="square" />
      </g>
    </svg>
  )
}

function Draft({ onSealed }: { onSealed: () => void }) {
  const { person, profile } = useMe()
  const [text, setText] = useState<string>()
  const [saved, setSaved] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<number>(undefined)
  const pending = useRef<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    loadDraft(vault, person.uid).then(
      (saved) => {
        setError(null)
        setText(saved)
      },
      (e: unknown) => setError(errorMessage(e)),
    )
    // Anything typed in the last second is saved on the way out.
    return () => {
      clearTimeout(timer.current)
      if (pending.current !== null) void saveDraft(vault, person.uid, pending.current)
    }
  }, [person.uid, attempt])

  function type(next: string) {
    setText(next)
    setSaved(false)
    pending.current = next
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      saveDraft(vault, person.uid, next).then(
        () => {
          if (pending.current !== next) return
          pending.current = null
          setSaved(true)
          setError(null)
        },
        (e: unknown) => setError(errorMessage(e)),
      )
    }, 800)
  }

  async function seal() {
    clearTimeout(timer.current)
    pending.current = null
    await sealLetter(vault, person.uid, text ?? '')
    if (!profile.hideSeal) await showSealed(db, person.uid, profile.groupIds, true).catch(() => {})
    onSealed()
  }

  if (text === undefined && !error) return <Loading />
  // Never an empty box over a draft that didn't load: saving from it would replace the letter.
  if (text === undefined)
    return (
      <main className="screen pad sage">
        <Link className="link back" to="/">Your 2027</Link>
        <h1 className="display">Dear December me</h1>
        <ErrorText>{error}</ErrorText>
        <button type="button" className="btn" onClick={() => { setError(null); setAttempt(attempt + 1) }}>
          Try again
        </button>
      </main>
    )
  return (
    <main className="screen pad sage">
      <Link className="link back" to="/">
        Your 2027
      </Link>
      <h1 className="display">Dear December me</h1>
      <div className="stack">
        <TextArea id="letter" label="Your letter" rows={12} maxLength={LETTER_LIMIT} value={text}
          onChange={(e) => type(e.target.value)} />
        <p className="hint" role="status">
          {saved ? 'Saved to your account.' : 'Saving…'} {text.length} of {LETTER_LIMIT}.
        </p>
        <p>{PRIVACY_NOTE}</p>
        <ErrorText>{error}</ErrorText>
        {text.trim() ? (
          <Confirm label="Seal it" action="Seal my letter"
            question="You won’t be able to read or change it until 31 December 2027." onConfirm={seal} />
        ) : (
          <p className="hint">You can seal it until 31 January 2027.</p>
        )}
      </div>
    </main>
  )
}

export function Letter() {
  const { person, profile } = useMe()
  const now = useNow(60_000)
  const [justSealed, setJustSealed] = useState(false)
  const [text, setText] = useState<string>()
  const [error, setError] = useState<string | null>(null)
  const sealedAt = profile.sealedAt
  const open = !!sealedAt && now >= LETTER_OPENS

  useEffect(() => {
    if (open) openLetter(vault, person.uid).then(setText, (e: unknown) => setError(errorMessage(e)))
  }, [open, person.uid])

  if (!sealedAt && !justSealed) {
    if (now >= SEAL_BY)
      return (
        <main className="screen pad sage">
          <Link className="link back" to="/">Your 2027</Link>
          <h1 className="display">Sealing has closed.</h1>
          <p>Letters for 2027 could be sealed until 31 January.</p>
          {now >= LETTER_OPENS && <Guesses />}
        </main>
      )
    return <Draft onSealed={() => setJustSealed(true)} />
  }

  return (
    <main className="screen pad sage letter">
      <Link className="link back" to="/">
        Your 2027
      </Link>
      <h1 className="display">Dear December me</h1>
      {open ? (
        <>
          <ErrorText>{error}</ErrorText>
          <p className="letter-text">{text}</p>
          <Guesses />
        </>
      ) : (
        <>
          <Envelope pressed={justSealed} />
          <div className="stack">
            <p className="days">
              <span>{Math.max(0, Math.ceil((LETTER_OPENS - now) / 86_400_000))}</span>
              days until you can open it
            </p>
            <p>
              You sealed this{sealedAt ? ` on ${day.format(sealedAt.toDate())}` : ''}. It opens on 31 December 2027,
              and not a day earlier.
            </p>
            <Link className="btn btn-big" to="/friends">See who else sealed one</Link>
          </div>
        </>
      )}
    </main>
  )
}
