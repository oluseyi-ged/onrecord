import { useState } from 'react'
import { ErrorText, useAction } from '../ui'

/** A link to hand to someone: share sheet where there is one, copy everywhere. */
export function ShareLink({ url, text, note }: { url: string; text: string; note: string }) {
  const [copied, setCopied] = useState<string>()
  const { error, run } = useAction()
  const canShare = 'share' in navigator

  const copy = () =>
    run(async () => {
      await navigator.clipboard.writeText(url)
      setCopied(url)
    }, () => 'Couldn’t copy. Press and hold the link instead.')

  // Closing the share sheet rejects, which isn't an error worth showing.
  const share = () => void navigator.share({ title: 'OnRecord', text, url }).catch(() => {})

  return (
    <>
      <p className="url" data-testid="invite-link">{url}</p>
      <p>{note}</p>
      {canShare && <button type="button" className="btn" onClick={share}>Share link</button>}
      <button type="button" className={canShare ? 'link' : 'btn'} onClick={() => void copy()}>
        {copied === url ? 'Link copied' : 'Copy link'}
      </button>
      <ErrorText>{error}</ErrorText>
    </>
  )
}
