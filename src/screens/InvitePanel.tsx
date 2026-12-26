import { useState } from 'react'
import { createInvite, inviteUrl, type Group } from '../data/groups'
import { db } from '../firebase'
import { useMe } from '../session'
import { ErrorText, useAction } from '../ui'
import { LIMITS } from '../validate'

export function InvitePanel({ group }: { group: Group }) {
  const { person } = useMe()
  const [link, setLink] = useState<{ url: string; epoch: number }>()
  const [copied, setCopied] = useState(false)
  const { busy, error, run } = useAction()
  const live = link?.epoch === group.inviteEpoch ? link.url : null

  const make = () =>
    run(async () => {
      const { code, epoch } = await createInvite(db, person, group.id)
      setCopied(false)
      setLink({ url: inviteUrl(location.origin, code), epoch })
    })

  const copy = (url: string) =>
    run(async () => {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    }, () => 'Couldn’t copy. Press and hold the link instead.')

  // Closing the share sheet rejects, which isn't an error worth showing.
  const share = (url: string) =>
    void navigator.share({ title: 'OnRecord', text: `Join ${group.name} on OnRecord`, url }).catch(() => {})

  return (
    <div className="row stack">
      {live ? (
        <>
          <p className="url" data-testid="invite-link">{live}</p>
          <p>Anyone with this link can join for {LIMITS.inviteDays} days.</p>
          {'share' in navigator && (
            <button type="button" className="btn" onClick={() => share(live)}>
              Share link
            </button>
          )}
          <button type="button" className={'share' in navigator ? 'link' : 'btn'} onClick={() => void copy(live)}>
            {copied ? 'Link copied' : 'Copy link'}
          </button>
        </>
      ) : (
        <button type="button" className="btn" disabled={busy} onClick={() => void make()}>
          Make an invite link
        </button>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
