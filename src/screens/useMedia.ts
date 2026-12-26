import { useSyncExternalStore } from 'react'

export function useWide() {
  return useSyncExternalStore(
    (change) => {
      const query = matchMedia('(min-width: 900px)')
      query.addEventListener('change', change)
      return () => query.removeEventListener('change', change)
    },
    () => matchMedia('(min-width: 900px)').matches,
  )
}

export function useOnline() {
  return useSyncExternalStore(
    (change) => {
      addEventListener('online', change)
      addEventListener('offline', change)
      return () => {
        removeEventListener('online', change)
        removeEventListener('offline', change)
      }
    },
    () => navigator.onLine,
  )
}
