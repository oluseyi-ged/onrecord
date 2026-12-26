import { useState } from 'react'
import { createInvite, inviteUrl, type Group } from '../data/groups'
import { db } from '../firebase'
import { useMe } from '../session'
import { ErrorText, useAction } from '../ui'
import { LIMITS } from '../validate'
import { ShareLink } from './ShareLink'

export function InvitePanel({ group }: { group: Group }) {
  const { person } = useMe()
  const [link, setLink] = useState<{ url: string; epoch: number }>()
  const { busy, error, run } = useAction()
  const live = link?.epoch === group.inviteEpoch ? link.url : null

  const make = () =>
    run(async () => {
      const { code, epoch } = await createInvite(db, person, group.id)
      setLink({ url: inviteUrl(location.origin, code), epoch })
    })

  return (
    <div className="row stack">
      {live ? (
        <ShareLink url={live} text={`Join ${group.name} on OnRecord`}
          note={`Anyone with this link can join for ${LIMITS.inviteDays} days.`} />
      ) : (
        <button type="button" className="btn" disabled={busy} onClick={() => void make()}>
          Make an invite link
        </button>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
