import { useState } from 'react';
import { CalendarRange } from 'lucide-react';
import { Select } from './Field';

export const PRESETS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'thisWeek', label: 'This week' },
  { value: 'thisMonth', label: 'This month' },
  { value: 'prevMonth', label: 'Previous month' },
  { value: 'last30', label: 'Last 30 days' },
  { value: 'thisQuarter', label: 'This quarter' },
  { value: 'thisYear', label: 'This financial year' },
  { value: 'custom', label: 'Custom range…' },
];

/** Hook holding a date-range filter: { preset, from, to } → params for analytics APIs. */
export function useDateRange(initial = 'thisMonth') {
  const [range, setRange] = useState({ preset: initial, from: '', to: '' });
  const params = range.preset === 'custom' ? { preset: 'custom', from: range.from, to: range.to } : { preset: range.preset };
  return { range, setRange, params };
}

export function DateRangePicker({ range, onChange, presets = PRESETS }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative">
        <CalendarRange className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <Select className="h-8 w-44 pl-8 text-[13px]" value={range.preset} onChange={(e) => onChange({ ...range, preset: e.target.value })} options={presets} />
      </div>
      {range.preset === 'custom' && (
        <>
          <input type="date" className="input h-8 w-36 text-[13px]" value={range.from} onChange={(e) => onChange({ ...range, from: e.target.value })} />
          <span className="text-xs text-slate-400">to</span>
          <input type="date" className="input h-8 w-36 text-[13px]" value={range.to} onChange={(e) => onChange({ ...range, to: e.target.value })} />
        </>
      )}
    </div>
  );
}
