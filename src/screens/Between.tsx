// What passes between two friends: an ask to start together, and a guess kept until December.
import { useEffect, useState, type FormEvent } from 'react'
import {
  answerAsk, askFriend, guess, GUESS_LIMIT, hasGuessed, loadGuesses, withdrawAsk, type Ask, type Guess,
} from '../data/extras'
import type { Member } from '../data/groups'
import { db, vault } from '../firebase'
import { SEAL_BY } from '../plan'
import { useMe } from '../session'
import { ErrorText, errorMessage, Field, TextArea, useAction } from '../ui'
import { day } from './PlanRow'
import { useNow } from './useNow'

// A date like 30 February gets past the rules; show it as written rather than crash.
const until = (by: string) => {
  const date = new Date(`${by}T12:00:00Z`)
  return Number.isNaN(date.getTime()) ? by : day.format(date)
}

/** Asks waiting on you, and the ones you've answered. */
export function Incoming({ gid, asks, names }: { gid: string; asks: Ask[]; names: Map<string, string> }) {
  const action = useAction()
  return asks.map((ask) => (
    <div key={ask.id} className="row">
      <span className="row-meta">{names.get(ask.ownerId) ?? 'Someone'} asks you to start with them</span>
      <span className="entry-title">{ask.step}</span>
      <span className="row-meta">By {until(ask.by)}</span>
      {ask.answer ? (
        <span>You said {ask.answer}.</span>
      ) : (
        <div className="head-actions">
          {(['yes', 'no'] as const).map((answer) => (
            <button key={answer} type="button" className="link" disabled={action.busy}
              onClick={() => void action.run(() => answerAsk(db, gid, ask.id, answer))}>
              {answer === 'yes' ? 'Yes' : 'No'}
            </button>
          ))}
        </div>
      )}
      <ErrorText>{action.error}</ErrorText>
    </div>
  ))
}

/** Under one of your own plans: ask a friend to take the first step with you. */
export function AskBox({ gid, planId, members, ask }: {
  gid: string; planId: string; members: Member[]; ask?: Ask
}) {
  const { person } = useMe()
  const friends = members.filter((m) => m.uid !== person.uid)
  const [open, setOpen] = useState(false)
  const [friendId, setFriend] = useState('')
  const [step, setStep] = useState('')
  const [by, setBy] = useState('')
  const action = useAction()

  if (ask) {
    const name = members.find((m) => m.uid === ask.friendId)?.name ?? 'Someone'
    return (
      <div className="between">
        <span className="hint">
          You asked {name}: “{ask.step}” by {until(ask.by)}.{' '}
          {ask.answer ? `${name} said ${ask.answer}.` : 'No answer yet.'}
        </span>
        {!ask.answer && (
          <button type="button" className="link" disabled={action.busy}
            onClick={() => void action.run(async () => { await withdrawAsk(db, gid, ask.id); setOpen(false) })}>
            Take it back
          </button>
        )}
        <ErrorText>{action.error}</ErrorText>
      </div>
    )
  }
  if (!open)
    return (
      <div className="between">
        <button type="button" className="link" onClick={() => setOpen(true)}>Ask a friend to start with you</button>
      </div>
    )

  function send(e: FormEvent) {
    e.preventDefault()
    void action.run(() =>
      askFriend(db, gid, { ownerId: person.uid, planId, friendId: friendId || friends[0].uid, step, by }))
  }
  return (
    <form className="between" onSubmit={send}>
      <div className="stack">
        <div className="field">
          <label htmlFor={`who-${planId}`}>Who</label>
          <select id={`who-${planId}`} value={friendId} onChange={(e) => setFriend(e.target.value)}>
            {friends.map((m) => <option key={m.uid} value={m.uid}>{m.name}</option>)}
          </select>
        </div>
        <Field id={`step-${planId}`} label="The first step" maxLength={140} required value={step}
          onChange={(e) => setStep(e.target.value)} />
        <Field id={`by-${planId}`} label="By" type="date" required min={new Date().toISOString().slice(0, 10)}
          max="2027-12-31" value={by} onChange={(e) => setBy(e.target.value)} />
        <ErrorText>{action.error}</ErrorText>
        <button type="submit" className="btn" disabled={action.busy || !step.trim()}>Ask them</button>
        <button type="button" className="link" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  )
}

/** One secret guess about a friend's year, made before January ends. */
export function GuessBox({ gid, subject }: { gid: string; subject: Member }) {
  const { person } = useMe()
  const now = useNow(60_000)
  const [done, setDone] = useState<boolean>()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const action = useAction()
  const closed = now >= SEAL_BY

  useEffect(() => {
    // If this can't be checked (offline), offer nothing.
    if (!closed) hasGuessed(vault, person.uid, subject.uid).then(setDone, () => {})
  }, [closed, person.uid, subject.uid])

  if (closed || done === undefined) return null
  if (done) return <span className="hint">Your guess about their year is sealed.</span>
  if (!open)
    return (
      <div className="between">
        <button type="button" className="link" onClick={() => setOpen(true)}>Guess something about their year</button>
      </div>
    )
  return (
    <div className="between">
      <div className="stack">
        <TextArea id={`guess-${subject.uid}`} label={`Your guess about ${subject.name}’s year`} rows={3}
          maxLength={GUESS_LIMIT} value={text} onChange={(e) => setText(e.target.value)} />
        <p className="hint">{subject.name} can’t read it until 31 December 2027. You can’t change it.</p>
        <ErrorText>{action.error}</ErrorText>
        <button type="button" className="btn" disabled={action.busy || !text.trim()}
          onClick={() => void action.run(async () => {
            await guess(vault, person, subject.uid, gid, text)
            setDone(true)
          })}>
          Seal my guess
        </button>
        <button type="button" className="link" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  )
}

/** Only shown once the letters are open. */
export function Guesses() {
  const { person } = useMe()
  const [guesses, setGuesses] = useState<Guess[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    loadGuesses(vault, person.uid).then(setGuesses, (e: unknown) => setError(errorMessage(e)))
  }, [person.uid])
  return (
    <>
      <ErrorText>{error}</ErrorText>
      {guesses.length > 0 && (
        <div className="stack">
          <h2>What your friends guessed</h2>
          {guesses.map((g, i) => <p key={i}><strong>{g.authorName}:</strong> {g.text}</p>)}
        </div>
      )}
    </>
  )
}
