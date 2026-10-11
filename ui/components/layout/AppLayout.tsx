'use client'

import { usePathname } from 'next/navigation'
import Sidebar from './Sidebar'
import OnboardingRedirect from './OnboardingRedirect'
import { SIDEBAR_WIDTH } from '@/lib/constants'

// Routes that take over the full viewport (no sidebar). Onboarding owns its own
// chrome so the wizard reads as a focused, modal-style flow.
const FULLSCREEN_ROUTES = ['/onboarding']

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const fullscreen = FULLSCREEN_ROUTES.some((r) => pathname === r || pathname.startsWith(r + '/'))

  if (fullscreen) {
    return <div className="min-h-screen bg-canvas">{children}</div>
  }

  return (
    <div className="flex min-h-screen bg-canvas">
      <OnboardingRedirect />
      <Sidebar />
      <main
        style={{ marginLeft: SIDEBAR_WIDTH }}
        className="flex-1 min-h-screen overflow-y-auto"
      >
        {children}
      </main>
    </div>
  )
}
