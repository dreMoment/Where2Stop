import type { StopType } from '../types'
import { BigButton } from './BigButton'

export type StopFilter = 'all' | StopType

const FILTERS: Array<{ value: StopFilter; label: string; tone: 'dark' | 'water' | 'grocery' }> = [
  { value: 'all', label: 'ALL', tone: 'dark' },
  { value: 'water', label: 'WATER', tone: 'water' },
  { value: 'grocery', label: 'GROCERY', tone: 'grocery' },
]

export function StopFilters({
  value,
  onChange,
}: {
  value: StopFilter
  onChange: (filter: StopFilter) => void
}) {
  return (
    <div className="grid grid-cols-3 gap-2" aria-label="Filter stops">
      {FILTERS.map((filter) => (
        <BigButton
          key={filter.value}
          size="md"
          align="center"
          className="!px-1 tracking-tight"
          tone={value === filter.value ? filter.tone : 'plain'}
          aria-pressed={value === filter.value}
          onClick={() => onChange(filter.value)}
        >
          {filter.label}
        </BigButton>
      ))}
    </div>
  )
}
