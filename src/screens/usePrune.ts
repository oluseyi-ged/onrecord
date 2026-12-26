import { useEffect } from 'react'
import { loadMyGroups } from '../data/groups'
import { db } from '../firebase'
import { useMe } from '../session'

/** Drops ids of groups you were removed from, so they don't count against the cap. */
export function usePrune() {
  const { person, profile } = useMe()
  const ids = profile.groupIds.join()
  useEffect(() => {
    // Home prunes again and shows errors, so a failure here can be left to it.
    if (ids) loadMyGroups(db, person.uid, ids.split(',')).catch(() => {})
  }, [person.uid, ids])
}
