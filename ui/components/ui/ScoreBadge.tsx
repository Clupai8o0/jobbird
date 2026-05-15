export default function ScoreBadge({ score }: { score: number }) {
  let colorClass = ''
  if (score >= 50) {
    colorClass = 'bg-accent-green-soft text-accent-green'
  } else if (score >= 30) {
    colorClass = 'bg-accent-yellow-soft text-accent-yellow'
  } else {
    colorClass = 'bg-accent-red-soft text-accent-red'
  }

  return (
    <span
      className={`inline-flex items-center justify-center w-10 h-6 rounded text-xs font-semibold font-mono ${colorClass}`}
    >
      {score}
    </span>
  )
}
