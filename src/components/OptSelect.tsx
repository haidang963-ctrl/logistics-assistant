import type { Opt } from '../lib/quoteExcel'

const UP = '@xuoi', DOWN = '@nguoc', OFF = '@bo'

/** Ô lọc: luôn giữ giá trị đang chọn trong danh sách dù bộ lọc khác đã loại nó.
 *  Có onSort thì trên cùng ô có thêm Sắp xếp A → Z / Z → A (Dang 28/12), chọn xếp không đổi giá trị đang lọc. */
export default function OptSelect({ label, all, value, list, every, onChange, sort, onSort }: {
  label: string; all: string; value: string; list: Opt[]; every: Opt[]; onChange: (v: string) => void
  /** null = không xếp theo ô này, false = A → Z, true = Z → A */
  sort?: boolean | null; onSort?: (desc: boolean | null) => void
}) {
  const kept = value && !list.some((o) => o.key === value) ? every.find((o) => o.key === value) : undefined
  const on = onSort && typeof sort === 'boolean'
  const name = all.replace(/^Mọi (.)/, (_, c: string) => c.toUpperCase()) // "Mọi loại xe" → "Loại xe"
  const pick = (v: string) => (v === UP ? onSort?.(false) : v === DOWN ? onSort?.(true) : v === OFF ? onSort?.(null) : onChange(v))
  const items = <>
    <option value="">{on ? `${name} ${sort ? 'Z→A' : 'A→Z'}` : all}</option>
    {kept && <option value={kept.key}>{kept.label}</option>}
    {list.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
  </>
  return (
    <select aria-label={label} title={every.find((o) => o.key === value)?.label} value={value} className={on ? 'xep' : undefined} onChange={(e) => pick(e.target.value)}>
      {onSort ? <>
        <optgroup label="Sắp xếp">
          <option value={UP}>{sort === false ? '✓ ' : ''}A → Z</option>
          <option value={DOWN}>{sort === true ? '✓ ' : ''}Z → A</option>
          {on && <option value={OFF}>Bỏ sắp xếp</option>}
        </optgroup>
        <optgroup label="Lọc">{items}</optgroup>
      </> : items}
    </select>
  )
}
