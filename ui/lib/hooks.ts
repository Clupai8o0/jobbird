'use client'

import { useCallback, useEffect, useState } from 'react'

export interface ApiData<T> {
  data: T | null
  loading: boolean
  error: string | null
  refreshing: boolean
  /** Re-run the fetch. Pass true to show the refreshing (not loading) state. */
  reload: (isRefresh?: boolean) => Promise<void>
}

/**
 * Standard load / loading / error / refresh lifecycle for a single API call.
 *
 * `fetcher` must be referentially stable — pass a module-level API function
 * directly, or wrap an inline closure in `useCallback`.
 */
export function useApiData<T>(fetcher: () => Promise<T>): ApiData<T> {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true)
      else setLoading(true)
      setError(null)
      try {
        setData(await fetcher())
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load')
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [fetcher]
  )

  useEffect(() => {
    reload()
  }, [reload])

  return { data, loading, error, refreshing, reload }
}
