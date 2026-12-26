import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useMe } from '../session'
import { ErrorText, Loading } from '../ui'
import { wallEntries, type WallEntry } from '../wall'
import { useNow } from './useNow'
import { usePlans } from './usePlans'

const WIDTH = 1080
const SIDE = 72
const FONT = "'Archivo Variable', system-ui, sans-serif"

/** Draws the picture on the device; nothing is sent anywhere. */
function draw(name: string, entries: WallEntry[]): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const font = (weight: number, size: number) => (ctx.font = `${weight} ${size}px ${FONT}`)

  const wrap = (text: string) => {
    const lines: string[] = []
    for (const word of text.split(/\s+/)) {
      const last = lines.at(-1)
      if (last !== undefined && ctx.measureText(`${last} ${word}`).width <= WIDTH - SIDE * 2)
        lines[lines.length - 1] = `${last} ${word}`
      else lines.push(word)
    }
    return lines
  }
  font(850, 68)
  const rows = entries.map((entry) => ({ entry, lines: wrap(entry.title) }))
  const heights = rows.map((r) => 120 + r.lines.length * 74 + (r.entry.was ? 46 : 0))

  canvas.width = WIDTH
  canvas.height = Math.max(1350, 300 + heights.reduce((a, b) => a + b, 0) + 130)
  ctx.fillStyle = '#F7F5EF'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const ink = '#1F2A1C'
  const strike = (x: number, y: number, width: number) => {
    ctx.fillStyle = '#E8412C'
    ctx.fillRect(x, y, width, 8)
    ctx.fillStyle = ink
  }
  ctx.fillStyle = ink
  font(900, 120)
  ctx.fillText('My 2027', SIDE, 170, WIDTH - SIDE * 2)
  font(650, 36)
  ctx.fillText(name, SIDE, 232)

  let y = 300
  rows.forEach(({ entry, lines }, i) => {
    ctx.fillRect(0, y, WIDTH, 4)
    let line = y + 40
    if (entry.was) {
      font(600, 34)
      ctx.fillText(entry.was, SIDE, line + 20, WIDTH - SIDE * 2)
      strike(SIDE, line + 8, Math.min(ctx.measureText(entry.was).width, WIDTH - SIDE * 2))
      line += 46
    }
    font(850, 68)
    for (const text of lines) {
      ctx.fillText(text, SIDE, line + 56, WIDTH - SIDE * 2)
      if (entry.struck) strike(SIDE, line + 32, Math.min(ctx.measureText(text).width, WIDTH - SIDE * 2))
      line += 74
    }
    font(650, 34)
    ctx.fillText(entry.status, SIDE, line + 44)
    y += heights[i]
  })
  ctx.fillRect(0, y, WIDTH, 4)
  font(700, 32)
  ctx.fillText('OnRecord', SIDE, canvas.height - 56)
  return canvas
}

/** Your year as an image, made on this device, with buttons to share or save it. */
export function YearPicture() {
  const { person } = useMe()
  const { plans, error } = usePlans(person.uid)
  const now = useNow(60_000)
  const [picture, setPicture] = useState<{ url: string; file: File }>()
  const [failed, setFailed] = useState(false)
  const entries = plans && wallEntries(plans, now)
  const drawn = entries && JSON.stringify(entries)

  useEffect(() => {
    if (!drawn) return
    let current = true
    // The font has to be in before the canvas measures with it.
    Promise.all([600, 850, 900].map((w) => document.fonts.load(`${w} 40px 'Archivo Variable'`))).then(() => {
      if (!current) return
      draw(person.name, JSON.parse(drawn) as WallEntry[]).toBlob((blob) => {
        if (!current) return
        if (!blob) return setFailed(true)
        setPicture({ url: URL.createObjectURL(blob), file: new File([blob], 'my-2027.png', { type: 'image/png' }) })
      })
    }, () => setFailed(true))
    return () => {
      current = false
    }
  }, [drawn, person.name])

  useEffect(() => () => void (picture && URL.revokeObjectURL(picture.url)), [picture])

  if (!plans && !error) return <Loading />
  const canShare = !!picture && !!navigator.canShare?.({ files: [picture.file] })

  return (
    <>
      <ErrorText>{error ?? (failed ? 'Couldn’t make the picture. Try again.' : null)}</ErrorText>
      {entries?.length === 0 ? (
        <p>There’s nothing to draw yet. Add a plan that isn’t private.</p>
      ) : (
        picture && (
          <>
            <img className="wall" src={picture.url}
              alt={entries?.map((e) => `${e.title}, ${e.status}`).join('. ')} />
            {canShare && (
              // Closing the share sheet rejects, which isn't an error worth showing.
              <button type="button" className="btn btn-big"
                onClick={() => void navigator.share({ files: [picture.file] }).catch(() => {})}>
                Share picture
              </button>
            )}
            <a className={canShare ? 'link' : 'btn btn-big'} href={picture.url} download="my-2027.png">
              Save picture
            </a>
          </>
        )
      )}
    </>
  )
}

export function Wall() {
  return (
    <main className="screen pad">
      <Link className="link back" to="/">Your 2027</Link>
      <h1 className="display">Your year as a picture</h1>
      <p>Private plans and your reasons are left off.</p>
      <YearPicture />
    </main>
  )
}
