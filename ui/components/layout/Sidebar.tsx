'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import Image from 'next/image'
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
  TrendingUp,
} from 'lucide-react'
import { getHealth } from '@/lib/api'
import { SIDEBAR_WIDTH } from '@/lib/constants'
import { features } from '@/lib/features'
import ThemeToggle from '@/components/ui/ThemeToggle'

// Each item is gated by a flag in @/lib/features. Hidden items stay listed here
// so the rollout order is visible — flip the flag to surface one.
const navItems = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard, accent: 'var(--brand-pink)', show: features.dashboard },
  { href: '/jobs', label: 'Jobs', icon: Briefcase, accent: 'var(--brand-peach)', show: features.jobs },
  { href: '/tracker', label: 'Tracker', icon: ListChecks, accent: 'var(--brand-mint)', show: features.tracker },
  { href: '/events', label: 'Events', icon: Calendar, accent: 'var(--brand-lavender)', show: features.events },
  { href: '/sources', label: 'Sources', icon: Plug, accent: 'var(--brand-coral)', show: features.sources },
  { href: '/parameters', label: 'Parameters', icon: SlidersHorizontal, accent: 'var(--brand-ochre)', show: features.parameters },
  { href: '/history', label: 'History', icon: BarChart2, accent: 'var(--brand-lavender)', show: features.history },
  { href: '/run', label: 'Run', icon: Play, accent: 'var(--brand-pink)', show: features.run },
  { href: '/chat', label: 'Chat', icon: MessageSquare, accent: 'var(--brand-mint)', show: features.chat },
  { href: '/insights', label: 'Insights', icon: TrendingUp, accent: 'var(--brand-peach)', show: features.insights },
].filter((item) => item.show)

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
      {/* Brand */}
      <div className="flex items-center justify-between px-4 py-4 border-b border-hairline">
        <Link href="/" className="flex items-center gap-2.5">
          <Image
            src="/logo-bird.webp"
            alt=""
            width={32}
            height={32}
            className="rounded-md"
            priority
          />
          <span className="text-ink font-semibold text-base tracking-tight">jobbird</span>
        </Link>
        <ThemeToggle compact />
      </div>

      {/* Nav */}
      <nav className="flex-1 py-3 overflow-y-auto">
        {navItems.map(({ href, label, icon: Icon, accent }) => {
          const isActive = pathname === href
          return (
            <Link
              key={href}
              href={href}
              className={`group flex items-center gap-3 px-3 mx-2 py-2 rounded-md text-sm transition-all duration-150 ${
                isActive
                  ? 'bg-surface-card text-ink shadow-clay'
                  : 'text-mute hover:text-body hover:bg-surface-card'
              }`}
            >
              <span
                className="flex items-center justify-center w-6 h-6 rounded-md transition-colors"
                style={{
                  background: isActive ? accent : 'transparent',
                  color: isActive ? 'var(--on-primary)' : undefined,
                }}
              >
                <Icon
                  size={14}
                  className={isActive ? '' : 'text-ash group-hover:text-body'}
                  strokeWidth={isActive ? 2.25 : 1.75}
                />
              </span>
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
            ? 'Checking…'
            : connected
            ? 'Server connected'
            : 'Server offline'}
        </span>
      </div>
    </aside>
  )
}
