import { onSnapshot } from 'firebase/firestore'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { answer, ANSWER_LIMIT, answersOf, hasAnswered, type Answer } from '../data/rollcall'
import { db } from '../firebase'
import { rollCall } from '../plan'
import { useMe } from '../session'
import { ErrorText, errorMessage, Field, useAction } from '../ui'

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' })
const closing = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })

function Answers({ gid, month }: { gid: string; month: string }) {
  const [answers, setAnswers] = useState<Answer[]>()
  const [error, setError] = useState<string | null>(null)
  useEffect(
    () =>
      onSnapshot(
        answersOf(db, gid, month),
        (snap) => setAnswers(snap.docs.map((d) => d.data() as Answer).sort((a, b) => a.name.localeCompare(b.name))),
        (e) => setError(errorMessage(e)),
      ),
    [gid, month],
  )
  return (
    <>
      <ErrorText>{error}</ErrorText>
      {answers?.length === 0 && <p>Nothing was said this time.</p>}
      {answers?.map((a) => <p key={a.ownerId}><strong>{a.name}:</strong> {a.text}</p>)}
    </>
  )
}

function Call({ gid, month, closes, open }: { gid: string; month: string; closes: number; open: boolean }) {
  const { person } = useMe()
  const [answered, setAnswered] = useState<boolean>()
  const [looking, setLooking] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const action = useAction()
  const name = monthName.format(new Date(`${month}-01`))

  useEffect(() => {
    if (open) hasAnswered(db, gid, month, person.uid).then(setAnswered, (e: unknown) => setError(errorMessage(e)))
  }, [open, gid, month, person.uid])

  if (!open)
    return (
      <div className="row">
        {looking ? (
          <>
            <h2>How far, {name}</h2>
            <Answers gid={gid} month={month} />
          </>
        ) : (
          <button type="button" className="link" onClick={() => setLooking(true)}>See {name}’s roll call</button>
        )}
      </div>
    )

  function submit(e: FormEvent) {
    e.preventDefault()
    void action.run(async () => {
      await answer(db, gid, month, person, text)
      setAnswered(true)
    })
  }
  return (
    <div className="row stack roll">
      <h2>Roll call: how far?</h2>
      <ErrorText>{error}</ErrorText>
      {answered === false && (
        <form className="stack" onSubmit={submit}>
          <Field id="how-far" label={`Your ${name} in one line`} maxLength={ANSWER_LIMIT} required value={text}
            onChange={(e) => setText(e.target.value)} />
          <p className="hint">You see the others after you post. Open until {closing.format(closes)}.</p>
          <ErrorText>{action.error}</ErrorText>
          <button className="btn" disabled={action.busy || !text.trim()}>Post</button>
        </form>
      )}
      {answered && <Answers gid={gid} month={month} />}
    </div>
  )
}

/** Home's reminder: shown until you've answered in every group. */
export function RollCallStrip({ now }: { now: number }) {
  const { person, profile } = useMe()
  const current = rollCall(now)
  const month = current?.open ? current.month : null
  const groups = profile.groupIds.join()
  const [due, setDue] = useState(false)

  useEffect(() => {
    if (!month || !groups) return
    Promise.all(groups.split(',').map((gid) => hasAnswered(db, gid, month, person.uid))).then(
      (answered) => setDue(answered.includes(false)),
      // It's only a reminder; the group screen shows its own errors.
      () => setDue(true),
    )
  }, [month, groups, person.uid])

  return month && groups && due ? (
    <Link className="lock-strip" to="/friends">
      <span>Roll call is open</span>
      <span>How far?</span>
    </Link>
  ) : null
}

export function RollCall({ gid, now }: { gid: string; now: number }) {
  const current = rollCall(now)
  return current && <Call key={current.month} gid={gid} {...current} />
}
