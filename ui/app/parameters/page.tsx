'use client'

import { useState } from 'react'
import PillTab from '@/components/ui/PillTab'
import ConfigTab from './ConfigTab'
import RolesTab from './RolesTab'
import ScoringTab from './ScoringTab'
import FiltersTab from './FiltersTab'

const TABS = ['Configuration', 'Roles', 'Scoring', 'Filters']

export default function ParametersPage() {
  const [tab, setTab] = useState('Configuration')

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-semibold text-ink">Parameters</h1>
        <PillTab tabs={TABS} active={tab} onChange={setTab} />
      </div>

      {tab === 'Configuration' && <ConfigTab />}
      {tab === 'Roles' && <RolesTab />}
      {tab === 'Scoring' && <ScoringTab />}
      {tab === 'Filters' && <FiltersTab />}
    </div>
  )
}
