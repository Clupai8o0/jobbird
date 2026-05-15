interface StatCardProps {
  label: string
  value: string | number
  sub?: string
  accent?: string
}

export default function StatCard({ label, value, sub, accent }: StatCardProps) {
  return (
    <div className="bg-surface border border-hairline rounded-lg p-4 flex flex-col gap-1">
      <span className="text-xs text-mute uppercase tracking-widest font-medium">{label}</span>
      <span
        className="text-2xl font-semibold text-ink"
        style={accent ? { color: accent } : undefined}
      >
        {value}
      </span>
      {sub && <span className="text-xs text-ash">{sub}</span>}
    </div>
  )
}
