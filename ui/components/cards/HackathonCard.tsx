import { ExternalLink, Calendar } from 'lucide-react'
import type { Hackathon } from '@/lib/types'

export default function HackathonCard({ hackathon }: { hackathon: Hackathon }) {
  const dateRange =
    hackathon.start_date && hackathon.end_date
      ? `${hackathon.start_date} – ${hackathon.end_date}`
      : hackathon.start_date || ''

  return (
    <div className="bg-surface-card border border-hairline rounded-lg p-4 lift hover:border-brand-ochre anim-fade-up">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-ink leading-snug">{hackathon.title}</p>
          {hackathon.organizer && (
            <p className="text-xs text-mute mt-0.5">{hackathon.organizer}</p>
          )}
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            {dateRange && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-accent-yellow-soft text-accent-yellow">
                <Calendar size={10} />
                {dateRange}
              </span>
            )}
            {hackathon.location && (
              <span className="text-xs text-mute">{hackathon.location}</span>
            )}
          </div>
          {hackathon.description && (
            <p className="text-xs text-ash mt-2 leading-relaxed line-clamp-2">
              {hackathon.description}
            </p>
          )}
        </div>
        {hackathon.url && (
          <a
            href={hackathon.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-ash hover:text-mute transition-colors flex-shrink-0 mt-0.5"
          >
            <ExternalLink size={14} />
          </a>
        )}
      </div>
    </div>
  )
}
