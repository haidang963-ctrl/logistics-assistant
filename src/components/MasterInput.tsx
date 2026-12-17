import { useId } from 'react'
import { inMaster, type MasterItem } from '../lib/master'

interface Props {
  label: string
  value: string
  onChange: (v: string) => void
  list: MasterItem[]
  required?: boolean
  disabled?: boolean
  /** null = don't offer saving (e.g. value already in master data) */
  save?: boolean
  onSaveChange?: (v: boolean) => void
}

/** Text input with suggestions from master data. New values can optionally be saved to master data. */
export default function MasterInput({ label, value, onChange, list, required, disabled, save, onSaveChange }: Props) {
  const id = useId()
  const isNew = !inMaster(list, value)
  return (
    <label>
      <span>{label}{required && <span className="req"> *</span>}</span>
      <input list={id} value={value} onChange={(e) => onChange(e.target.value)} required={required} disabled={disabled}
        autoComplete="off" />
      <datalist id={id}>
        {list.filter((i) => i.active).map((i) => <option key={i.id} value={i.name} />)}
      </datalist>
      {isNew && onSaveChange && (
        <span className="check-inline">
          <input type="checkbox" checked={!!save} onChange={(e) => onSaveChange(e.target.checked)} />
          Lưu “{value.trim()}” vào danh mục
        </span>
      )}
    </label>
  )
}
