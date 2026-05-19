'use client'

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import { getHistory } from '@/lib/api'
import { useApiData } from '@/lib/hooks'
import StatCard from '@/components/ui/StatCard'
import LoadingSpinner from '@/components/ui/LoadingSpinner'
import EmptyState from '@/components/ui/EmptyState'
import SectionHeader from '@/components/ui/SectionHeader'
import { BarChart2 } from 'lucide-react'

const CustomTooltip = ({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Array<{ value: number; name: string }>
  label?: string
}) => {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-surface border border-hairline rounded-lg px-3 py-2 text-xs shadow-lg">
      <p className="text-mute mb-1">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="text-ink">
          <span className="text-accent-blue">{p.name}: </span>
          {p.value}
        </p>
      ))}
    </div>
  )
}

export default function HistoryPage() {
  const { data, loading, error } = useApiData(getHistory)
  const history = data ?? []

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
          icon={<BarChart2 size={48} />}
          title="Could not load history"
          description={error}
        />
      </div>
    )
  }

  const totalRuns = history.length
  const avgJobsFound =
    totalRuns > 0
      ? Math.round(history.reduce((s, h) => s + h.roles_found, 0) / totalRuns)
      : 0
  const avgFilterRate =
    totalRuns > 0
      ? Math.round(
          (history.reduce((s, h) => {
            return s + (h.roles_found > 0 ? h.roles_after_filter / h.roles_found : 0)
          }, 0) /
            totalRuns) *
            100
        )
      : 0
  const avgRuntime =
    totalRuns > 0
      ? (history.reduce((s, h) => s + h.runtime_seconds, 0) / totalRuns).toFixed(1)
      : '0'

  const chartData = [...history]
    .slice(-20)
    .reverse()
    .map((h) => ({
      date: h.date.slice(5), // MM-DD
      'Jobs Found': h.roles_found,
      'After Filter': h.roles_after_filter,
    }))

  const recent = history.slice(0, 20)

  return (
    <div className="p-6 max-w-5xl">
      <h1 className="text-xl font-semibold text-ink mb-6">History</h1>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-3 mb-6">
        <StatCard label="Total Runs" value={totalRuns} />
        <StatCard label="Avg Jobs Found" value={avgJobsFound} />
        <StatCard label="Avg Filter Pass" value={`${avgFilterRate}%`} />
        <StatCard label="Avg Runtime" value={`${avgRuntime}s`} />
      </div>

      {/* Chart */}
      {chartData.length > 0 ? (
        <div className="bg-surface border border-hairline rounded-lg p-5 mb-6">
          <SectionHeader className="mb-4">Jobs Found Over Time</SectionHeader>
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={chartData}>
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="var(--hairline)"
                vertical={false}
              />
              <XAxis
                dataKey="date"
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
                axisLine={{ stroke: 'var(--hairline)' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={32}
              />
              <Tooltip content={<CustomTooltip />} />
              <Line
                type="monotone"
                dataKey="Jobs Found"
                stroke="var(--brand-lavender)"
                strokeWidth={2}
                dot={{ fill: 'var(--brand-lavender)', r: 3, strokeWidth: 0 }}
                activeDot={{ r: 5, fill: 'var(--brand-lavender)' }}
              />
              <Line
                type="monotone"
                dataKey="After Filter"
                stroke="var(--brand-mint)"
                strokeWidth={2}
                dot={{ fill: 'var(--brand-mint)', r: 3, strokeWidth: 0 }}
                activeDot={{ r: 5, fill: 'var(--brand-mint)' }}
              />
            </LineChart>
          </ResponsiveContainer>
          <div className="flex items-center gap-4 mt-3 justify-center">
            <div className="flex items-center gap-1.5">
              <div className="w-3 h-0.5 bg-accent-blue rounded-full" />
              <span className="text-xs text-mute">Jobs Found</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-3 h-0.5 bg-accent-green rounded-full" />
              <span className="text-xs text-mute">After Filter</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-surface border border-hairline rounded-lg p-8 mb-6 flex items-center justify-center">
          <EmptyState
            icon={<BarChart2 size={36} />}
            title="No history yet"
            description="Run the scraper to see data here"
          />
        </div>
      )}

      {/* Table */}
      {recent.length > 0 && (
        <div className="bg-surface border border-hairline rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-hairline">
            <SectionHeader className="mb-0">Recent Runs</SectionHeader>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-hairline">
                  {['Date', 'Sources OK', 'Failed', 'Found', 'After Filter', 'Top Score', 'Runtime'].map(
                    (h) => (
                      <th
                        key={h}
                        className="px-4 py-2.5 text-left text-xs text-mute font-medium uppercase tracking-wide whitespace-nowrap"
                      >
                        {h}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {recent.map((entry, i) => (
                  <tr
                    key={i}
                    className="border-b border-hairline last:border-0 hover:bg-surface-card transition-colors"
                  >
                    <td className="px-4 py-3 text-xs text-ink font-mono whitespace-nowrap">
                      {entry.date}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {entry.sources_ok.slice(0, 3).map((s) => (
                          <span
                            key={s}
                            className="inline-flex items-center px-1.5 py-0.5 rounded text-xs bg-accent-green-soft text-accent-green"
                          >
                            {s}
                          </span>
                        ))}
                        {entry.sources_ok.length > 3 && (
                          <span className="text-xs text-mute">
                            +{entry.sources_ok.length - 3}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {entry.sources_failed.slice(0, 2).map((s) => (
                          <span
                            key={s}
                            className="inline-flex items-center px-1.5 py-0.5 rounded text-xs bg-accent-red-soft text-accent-red"
                          >
                            {s}
                          </span>
                        ))}
                        {entry.sources_failed.length === 0 && (
                          <span className="text-xs text-ash">—</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink font-mono">
                      {entry.roles_found}
                    </td>
                    <td className="px-4 py-3 text-xs text-ink font-mono">
                      {entry.roles_after_filter}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-semibold font-mono ${
                          entry.top_score >= 50
                            ? 'text-accent-green'
                            : entry.top_score >= 30
                            ? 'text-accent-yellow'
                            : 'text-accent-red'
                        }`}
                      >
                        {entry.top_score}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-mute font-mono">
                      {entry.runtime_seconds.toFixed(1)}s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
