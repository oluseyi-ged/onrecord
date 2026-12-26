import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { loadMyGroups, type Group } from '../data/groups'
import { db } from '../firebase'
import { useMe } from '../session'
import { ErrorText, errorMessage } from '../ui'
import { LIMITS } from '../validate'
import { MyRequests } from './Reached'

export function Friends() {
  const { person, profile } = useMe()
  const [groups, setGroups] = useState<Group[]>()
  const [error, setError] = useState<string | null>(null)
  const ids = profile.groupIds.join()

  useEffect(() => {
    let current = true
    loadMyGroups(db, person.uid, ids ? ids.split(',') : []).then(
      (loaded) => current && setGroups(loaded),
      (e: unknown) => current && setError(errorMessage(e)),
    )
    return () => {
      current = false
    }
  }, [person.uid, ids])

  return (
    <main className="screen">
      <header className="head">
        <h1>Friends</h1>
        <Link className="link" to="/">
          Your 2027
        </Link>
      </header>
      <div className="rows">
        {error && <div className="row"><ErrorText>{error}</ErrorText></div>}
        {!groups && !error && <p className="row" role="status">Loading…</p>}
        <MyRequests />
        {groups?.length === 0 && (
          <div className="empty">
            <p>Plans are easier with friends.</p>
          </div>
        )}
        {groups?.map((group) => (
          <Link key={group.id} className="row row-link" to={`/g/${group.id}`}>
            <span className="row-title">{group.name}</span>
            <span className="row-meta">
              {group.memberCount === 1 ? 'Just you' : `${group.memberCount} people`}
            </span>
          </Link>
        ))}
      </div>
      {profile.groupIds.length < LIMITS.groupsPerPerson && (
        <nav className="bar bar-end">
          <Link className="btn" to="/groups/new">
            Create a group
          </Link>
        </nav>
      )}
    </main>
  )
}
