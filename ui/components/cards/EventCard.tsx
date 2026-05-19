import { ExternalLink, Calendar } from 'lucide-react'
import type { Event } from '@/lib/types'

export default function EventCard({ event }: { event: Event }) {
  return (
    <div className="bg-surface-card border border-hairline rounded-lg p-4 lift hover:border-brand-lavender anim-fade-up">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-ink leading-snug">{event.title}</p>
          {event.organizer && (
            <p className="text-xs text-mute mt-0.5">{event.organizer}</p>
          )}
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            {(event.date || event.time) && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-accent-blue-soft text-accent-blue">
                <Calendar size={10} />
                {event.date}
                {event.time ? ` · ${event.time}` : ''}
              </span>
            )}
            {event.location && (
              <span className="text-xs text-mute">{event.location}</span>
            )}
          </div>
          {event.description && (
            <p className="text-xs text-ash mt-2 leading-relaxed line-clamp-2">
              {event.description}
            </p>
          )}
        </div>
        {event.url && (
          <a
            href={event.url}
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
