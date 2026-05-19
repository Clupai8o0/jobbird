interface RateLimitIndicatorProps {
  remaining: number
}

export default function RateLimitIndicator({ remaining }: RateLimitIndicatorProps) {
  const pct = Math.max(0, Math.min(100, (remaining / 30) * 100))
  const low = remaining <= 5
  const med = remaining <= 15
  const color = low
    ? 'var(--brand-coral)'
    : med
    ? 'var(--brand-ochre)'
    : 'var(--brand-mint)'

  return (
    <div className="flex items-center justify-between text-xs text-mute mb-2">
      <span>
        Tool calls remaining{' '}
        <span className="font-semibold text-ink tabular-nums">{remaining}/30</span>
      </span>
      <span
        className="relative w-24 h-1 rounded-full overflow-hidden bg-hairline"
        aria-hidden
      >
        <span
          className="absolute left-0 top-0 bottom-0 transition-[width] duration-500"
          style={{ width: `${pct}%`, background: color }}
        />
      </span>
    </div>
  )
}
