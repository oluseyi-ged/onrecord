import { useState, useSyncExternalStore } from 'react'
import { isInAppBrowser } from '../browser'

interface InstallEvent extends Event {
  prompt: () => Promise<unknown>
}

// Chrome offers this once, often before the screen that shows it exists, so it is kept here.
let offer: InstallEvent | null = null
const watchers = new Set<() => void>()
const keep = (next: InstallEvent | null) => {
  offer = next
  watchers.forEach((tell) => tell())
}
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  keep(event as InstallEvent)
})
addEventListener('appinstalled', () => keep(null))

const watch = (tell: () => void) => {
  watchers.add(tell)
  return () => void watchers.delete(tell)
}

const HIDDEN = 'onrecord-install-hidden'

/** iPadOS calls itself a Mac, so touch gives it away. */
const isApple = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

/** Android gets a button. Apple allows none, so iPhones get the steps. */
export function InstallApp({ className }: { className: string }) {
  const install = useSyncExternalStore(watch, () => offer)
  const [hidden, setHidden] = useState(() => !!localStorage.getItem(HIDDEN))
  const installed = matchMedia('(display-mode: standalone)').matches || 'standalone' in navigator && !!navigator.standalone
  if (hidden || installed || isInAppBrowser(navigator.userAgent) || (!install && !isApple())) return null

  return (
    <div className={`stack ${className}`}>
      {install ? (
        <button type="button" className="btn"
          onClick={() => {
            // The browser's offer works once.
            keep(null)
            void install.prompt()
          }}>
          Install the app
        </button>
      ) : (
        <p>Install the app: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>
      )}
      <button type="button" className="link"
        onClick={() => {
          localStorage.setItem(HIDDEN, '1')
          setHidden(true)
        }}>
        Not now
      </button>
    </div>
  )
}
