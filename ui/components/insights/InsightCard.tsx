import { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import type { InsightItem } from '@/lib/types'
import SectionHeader from '@/components/ui/SectionHeader'

interface InsightCardProps {
  title: string
  icon: ReactNode
  accent: string
  items: InsightItem[]
  emptyHint: string
}

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export default function InsightCard({
  title,
  icon,
  accent,
  items,
  emptyHint,
}: InsightCardProps) {
  return (
    <div
      className="bg-surface border border-hairline rounded-lg p-4 flex flex-col"
      style={{ borderTop: `3px solid ${accent}` }}
    >
      <div className="flex items-center gap-2 mb-3">
        <span
          className="w-6 h-6 rounded-md flex items-center justify-center"
          style={{ background: accent, color: 'var(--on-primary)' }}
        >
          {icon}
        </span>
        <SectionHeader className="mb-0">{title}</SectionHeader>
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-ash italic py-6 text-center">{emptyHint}</p>
      ) : (
        <ul className="space-y-3 flex-1">
          {items.map((item, i) => (
            <li key={i} className="text-sm">
              <p className="font-medium text-ink">{item.title}</p>
              <p className="text-mute text-xs mt-0.5 leading-relaxed">
                {item.detail}
              </p>
              {item.sources.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-1.5">
                  {item.sources.slice(0, 3).map((src, j) => (
                    <a
                      key={j}
                      href={src}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] text-ash hover:text-body transition-colors"
                    >
                      <ExternalLink size={10} />
                      {hostname(src)}
                    </a>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
