import type { Opt } from '../lib/quoteExcel'

/** Ô lọc: luôn giữ giá trị đang chọn trong danh sách dù bộ lọc khác đã loại nó */
export default function OptSelect({ label, all, value, list, every, onChange }: {
  label: string; all: string; value: string; list: Opt[]; every: Opt[]; onChange: (v: string) => void
}) {
  const kept = value && !list.some((o) => o.key === value) ? every.find((o) => o.key === value) : undefined
  return (
    <select aria-label={label} title={every.find((o) => o.key === value)?.label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{all}</option>
      {kept && <option value={kept.key}>{kept.label}</option>}
      {list.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
    </select>
  )
}
