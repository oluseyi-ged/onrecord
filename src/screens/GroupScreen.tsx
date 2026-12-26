import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useMe } from '../session'
import { ErrorText, Loading } from '../ui'
import { InvitePanel } from './InvitePanel'
import { NotInGroup } from './NotInGroup'
import { useGroup } from './useGroup'

const joined = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })

export function GroupScreen() {
  const { gid = '' } = useParams()
  const { person } = useMe()
  const { group, members, error } = useGroup(gid)
  const [inviting, setInviting] = useState(false)

  if (group === null) return <NotInGroup />
  if (error) return <main className="screen pad"><ErrorText>{error}</ErrorText></main>
  if (!group || !members) return <Loading />
  const alone = members.length === 1

  return (
    <main className="screen">
      <header className="head">
        <h1>{group.name}</h1>
        {!alone && (
          <button type="button" className="link" aria-expanded={inviting} onClick={() => setInviting(!inviting)}>
            Invite
          </button>
        )}
      </header>
      <div className="rows">
        {(alone || inviting) && <InvitePanel group={group} />}
        <ul className="members">
          {members.map((member) => (
            <li key={member.uid} className="row">
              <span className="row-title">{member.name}</span>
              <span className="row-meta">
                {member.uid === person.uid && 'You, '}
                {member.uid === group.adminId && 'admin, '}
                joined {joined.format(member.joinedAt.toDate())}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <nav className="bar">
        <Link className="link" to="/friends">
          Friends
        </Link>
        <Link className="link" to={`/g/${gid}/settings`}>
          Group settings
        </Link>
      </nav>
    </main>
  )
}
