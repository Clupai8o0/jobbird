'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import {
  LayoutDashboard,
  Briefcase,
  ListChecks,
  Calendar,
  Plug,
  SlidersHorizontal,
  BarChart2,
  Play,
  MessageSquare,
} from 'lucide-react'
import { getHealth } from '@/lib/api'
import { SIDEBAR_WIDTH } from '@/lib/constants'

const navItems = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/jobs', label: 'Jobs', icon: Briefcase },
  { href: '/tracker', label: 'Tracker', icon: ListChecks },
  { href: '/events', label: 'Events', icon: Calendar },
  { href: '/sources', label: 'Sources', icon: Plug },
  { href: '/parameters', label: 'Parameters', icon: SlidersHorizontal },
  { href: '/history', label: 'History', icon: BarChart2 },
  { href: '/run', label: 'Run', icon: Play },
  { href: '/chat', label: 'Chat', icon: MessageSquare },
]

export default function Sidebar() {
  const pathname = usePathname()
  const [connected, setConnected] = useState<boolean | null>(null)

  useEffect(() => {
    let cancelled = false
    async function check() {
      try {
        await getHealth()
        if (!cancelled) setConnected(true)
      } catch {
        if (!cancelled) setConnected(false)
      }
    }
    check()
    const interval = setInterval(check, 10000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  return (
    <aside
      style={{ width: SIDEBAR_WIDTH }}
      className="fixed left-0 top-0 h-screen bg-surface border-r border-hairline flex flex-col z-40"
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-4 py-4 border-b border-hairline">
        <span
          className="w-2 h-2 rounded-full bg-accent-red flex-shrink-0"
          style={{ boxShadow: '0 0 6px rgba(255,97,97,0.6)' }}
        />
        <span className="text-ink font-semibold text-base tracking-tight">Jobbird</span>
      </div>

      {/* Nav */}
      <nav className="flex-1 py-2 overflow-y-auto">
        {navItems.map(({ href, label, icon: Icon }) => {
          const isActive = pathname === href
          return (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 px-3 mx-2 py-2 rounded-md text-sm transition-colors duration-150 ${
                isActive
                  ? 'bg-surface-card text-ink'
                  : 'text-mute hover:text-body hover:bg-surface-card'
              }`}
            >
              <Icon
                size={15}
                className={isActive ? 'text-ink' : 'text-ash'}
                strokeWidth={isActive ? 2 : 1.5}
              />
              <span className={`font-medium ${isActive ? 'text-ink' : ''}`}>{label}</span>
            </Link>
          )
        })}
      </nav>

      {/* Footer / Status */}
      <div className="px-4 py-3 border-t border-hairline flex items-center gap-2">
        <span
          className={`w-2 h-2 rounded-full flex-shrink-0 transition-colors ${
            connected === null
              ? 'bg-ash'
              : connected
              ? 'bg-accent-green'
              : 'bg-accent-red'
          }`}
        />
        <span className="text-xs text-mute">
          {connected === null
            ? 'Checking...'
            : connected
            ? 'Server connected'
            : 'Server offline'}
        </span>
      </div>
    </aside>
  )
}
