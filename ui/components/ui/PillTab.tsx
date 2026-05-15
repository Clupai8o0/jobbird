'use client'

interface PillTabProps {
  tabs: string[]
  active: string
  onChange: (tab: string) => void
}

export default function PillTab({ tabs, active, onChange }: PillTabProps) {
  return (
    <div className="flex items-center gap-1 p-1 bg-surface border border-hairline rounded-full">
      {tabs.map((tab) => (
        <button
          key={tab}
          onClick={() => onChange(tab)}
          className={`px-3 py-1 rounded-full text-sm font-medium transition-colors duration-150 ${
            active === tab
              ? 'bg-surface-elevated text-ink'
              : 'text-mute hover:text-body'
          }`}
        >
          {tab}
        </button>
      ))}
    </div>
  )
}
