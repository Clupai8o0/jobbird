type VisaStatus = 'accepts_485' | 'international_supported' | 'citizen_pr_required' | 'unclear'

export default function VisaBadge({ status }: { status: VisaStatus }) {
  switch (status) {
    case 'accepts_485':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-accent-blue-soft text-accent-blue">
          485
        </span>
      )
    case 'international_supported':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-accent-blue-soft text-accent-blue">
          International
        </span>
      )
    case 'citizen_pr_required':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-accent-red-soft text-accent-red">
          AU Only
        </span>
      )
    case 'unclear':
    default:
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-surface-strong text-mute">
          ?
        </span>
      )
  }
}
