'use client'

import { Calendar } from 'lucide-react'
import { getLatestBrief } from '@/lib/api'
import { useApiData } from '@/lib/hooks'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import EmptyState from '@/components/ui/EmptyState'
import SectionHeader from '@/components/ui/SectionHeader'
import EventCard from '@/components/cards/EventCard'
import HackathonCard from '@/components/cards/HackathonCard'

export default function EventsPage() {
  const { data, loading, error } = useApiData(getLatestBrief)
  const events = data?.events ?? []
  const hackathons = data?.hackathons ?? []

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <LoadingSpinner size={32} />
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-8">
        <EmptyState
          icon={<Calendar size={48} />}
          title="Could not load events"
          description={error}
        />
      </div>
    )
  }

  return (
    <div className="p-6">
      <h1 className="text-xl font-semibold text-ink mb-6">Events &amp; Hackathons</h1>

      <div className="grid grid-cols-2 gap-6 max-w-5xl">
        {/* Events Column */}
        <div>
          <SectionHeader>Events ({events.length})</SectionHeader>
          {events.length === 0 ? (
            <EmptyState
              icon={<Calendar size={36} />}
              title="No events found"
              description="Run the scraper to discover events"
            />
          ) : (
            <div className="space-y-3">
              {events.map((ev, i) => (
                <EventCard key={i} event={ev} />
              ))}
            </div>
          )}
        </div>

        {/* Hackathons Column */}
        <div>
          <SectionHeader>Hackathons ({hackathons.length})</SectionHeader>
          {hackathons.length === 0 ? (
            <EmptyState
              icon={<Calendar size={36} />}
              title="No hackathons found"
              description="Run the scraper to discover hackathons"
            />
          ) : (
            <div className="space-y-3">
              {hackathons.map((hk, i) => (
                <HackathonCard key={i} hackathon={hk} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
