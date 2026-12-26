import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { loadStory } from '../data/plans'
import { db } from '../firebase'
import { REVIEW_OPENS, yearStory } from '../review'
import { useMe } from '../session'
import { ErrorText, errorMessage, Loading } from '../ui'
import { useNow } from './useNow'
import { YearPicture } from './Wall'

const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' })

function Story() {
  const { person, profile } = useMe()
  const [months, setMonths] = useState<ReturnType<typeof yearStory>>()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadStory(db, person.uid).then(
      ({ plans, events }) => setMonths(yearStory(plans, events)),
      (e: unknown) => setError(errorMessage(e)),
    )
  }, [person.uid])

  if (!months && !error) return <Loading />
  return (
    <>
      <div className="history">
        <ErrorText>{error}</ErrorText>
        {months?.length === 0 && <p>Nothing went on record in 2027.</p>}
        {months?.map((month) => (
          <section key={month.name} className="stack">
            <h2>{month.name}</h2>
            {month.lines.map((line) => (
              <div key={line.key} className="entry">
                <span className="entry-date">{short.format(line.at)}</span>
                <span>
                  {line.dropped ? <s className="dropped">{line.text}</s> : <strong>{line.text}</strong>}
                  {line.words && ` “${line.words}”`}
                </span>
              </div>
            ))}
          </section>
        ))}
      </div>
      {months && (
        <div className="pad stack">
          {profile.sealedAt && <Link className="btn btn-big" to="/letter">Read your letter</Link>}
          <h2>To share</h2>
          <p className="hint">Private plans and your reasons are left off the picture.</p>
          <YearPicture />
        </div>
      )}
    </>
  )
}

export function Review() {
  const open = useNow(60_000) >= REVIEW_OPENS
  return (
    <main className="screen">
      <div className="pad stack">
        <Link className="link back" to="/">Your 2027</Link>
        <h1 className="display">Your year on record</h1>
        {!open && <p>It opens on 31 December 2027, with your letter.</p>}
      </div>
      {open && <Story />}
    </main>
  )
}
