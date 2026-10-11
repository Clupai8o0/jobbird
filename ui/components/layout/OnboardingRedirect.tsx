'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { getRoleTargets } from '@/lib/api'
import { ONBOARDING_COMPLETE_KEY } from '@/app/onboarding/types'

const SKIP_ROUTES = ['/onboarding']

// Redirects to /onboarding on first visit. "First visit" = the user has never
// finished the wizard (no marker in localStorage) AND their role_targets look
// empty/default. Subsequent visits are no-ops — re-running onboarding goes
// through scripts/refresh-onboarding (which clears the marker).
export default function OnboardingRedirect() {
  const pathname = usePathname()
  const router = useRouter()

  useEffect(() => {
    if (SKIP_ROUTES.some((r) => pathname === r || pathname.startsWith(r + '/'))) return

    let cancelled = false
    async function check() {
      try {
        const marker = localStorage.getItem(ONBOARDING_COMPLETE_KEY)
        if (marker) return
      } catch {
        return
      }
      try {
        const resp = await getRoleTargets()
        if (cancelled) return
        const empty =
          resp.role_targets.job_titles.length === 0 &&
          resp.role_targets.internship_titles.length === 0
        if (empty) {
          router.push('/onboarding')
        }
      } catch {
        // Server unreachable — don't trap the user on a redirect loop.
      }
    }
    check()
    return () => {
      cancelled = true
    }
  }, [pathname, router])

  return null
}
