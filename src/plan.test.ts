import { Timestamp } from 'firebase/firestore'
import { expect, test } from 'vitest'
import { countdown, fill, isLocked, liveliness, openWeeks, progressText, weeksSoFar, YEAR_LOCK, rollCall } from './plan'

const at = (iso: string) => Date.parse(iso)
const plan = (createdAt: string, replaces: string | null = null) => ({
  replaces,
  createdAt: Timestamp.fromMillis(at(createdAt)),
})

test('one lock moment, or 24 hours after a later plan', () => {
  expect(isLocked(plan('2026-12-27T10:00:00Z'), YEAR_LOCK - 1)).toBe(false)
  expect(isLocked(plan('2026-12-27T10:00:00Z'), YEAR_LOCK)).toBe(true)
  expect(isLocked(plan('2027-01-05T10:00:00Z'), at('2027-01-06T09:59:00Z'))).toBe(false)
  expect(isLocked(plan('2027-01-05T10:00:00Z'), at('2027-01-06T10:00:00Z'))).toBe(true)
  expect(isLocked(plan('2026-12-27T10:00:00Z', 'old'), at('2026-12-27T10:00:00Z'))).toBe(true)
})

test('weeks start Monday 4 January in Lagos', () => {
  expect(weeksSoFar(at('2027-01-03T22:59:00Z'))).toBe(0)
  expect(weeksSoFar(at('2027-01-03T23:00:00Z'))).toBe(1)
  expect(weeksSoFar(at('2027-01-10T23:00:00Z'))).toBe(2)
})

test('the bar', () => {
  const base = { status: 'active', target: null, current: 0 } as const
  expect(fill({ ...base, type: 'number', target: 10, current: 6 }, 0)).toBe(60)
  expect(fill({ ...base, type: 'number', target: 10, current: 15 }, 0)).toBe(100)
  expect(fill({ ...base, type: 'simple', current: 80 }, 0)).toBe(80)
  expect(fill({ ...base, type: 'weekly' }, 0)).toBe(0)
  expect(fill({ ...base, type: 'simple', status: 'done' }, 0)).toBe(100)
  expect(progressText({ type: 'number', current: 6, target: 10, unit: 'km' }, 0)).toBe('6 of 10 km')
})

test('letters thin out at 4, 8, 15 and 21 days', () => {
  const days = (n: number) => liveliness(0, n * 86_400_000)
  expect([3, 4, 8, 15, 21].map(days)).toEqual([0, 1, 2, 3, 4])
})

test('countdown', () => {
  expect(countdown(2_532_000)).toBe('00:42:12')
  expect(countdown(5 * 86_400_000 + 1000)).toBe('5d 00:00:01')
  expect(countdown(-1)).toBe('00:00:00')
})

test('only the last two weeks can be ticked, from 4 January', () => {
  const ids = (iso: string) => openWeeks(at(iso)).map((w) => w.id)
  expect(ids('2027-01-03T12:00:00Z')).toEqual([])
  expect(ids('2027-01-05T12:00:00Z')).toEqual(['week-2027-01-04'])
  expect(ids('2027-01-20T12:00:00Z')).toEqual(['week-2027-01-11', 'week-2027-01-18'])
})

test('the roll call opens at 9:00 Lagos on a month’s last day and stays five days', () => {
  const at = (iso: string) => rollCall(Date.parse(iso))
  expect(at('2027-01-31T07:59:00Z')).toBeNull()
  expect(at('2027-01-31T08:00:00Z')).toMatchObject({ month: '2027-01', open: true })
  expect(at('2027-02-05T07:59:00Z')).toMatchObject({ month: '2027-01', open: true })
  expect(at('2027-02-05T08:00:00Z')).toMatchObject({ month: '2027-01', open: false })
  expect(at('2027-02-28T09:00:00Z')).toMatchObject({ month: '2027-02', open: true })
  expect(at('2028-01-01T00:00:00Z')).toMatchObject({ month: '2027-12', open: true })
})
