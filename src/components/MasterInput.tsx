import { useId } from 'react'
import { inMaster, type MasterItem } from '../lib/master'
import { Field } from './ui'
import { combo } from '../lib/combo'

interface Props {
  label: string
  value: string
  onChange: (v: string) => void
  list: MasterItem[]
  required?: boolean
  save?: boolean
  onSaveChange?: (v: boolean) => void
  className?: string
}

/** Text input with suggestions from master data. A value not yet in master data can be saved there. */
export default function MasterInput({ label, value, onChange, list, required, save, onSaveChange, className }: Props) {
  const id = useId()
  const isNew = !inMaster(list, value)
  return (
    <Field label={label} required={required} className={className}
      hint={isNew && onSaveChange ? (
        <label className="check save-new">
          <input type="checkbox" checked={!!save} onChange={(e) => onSaveChange(e.target.checked)} />
          Lưu “{value.trim()}” vào danh mục
        </label>
      ) : undefined}>
      <input {...combo(id)} value={value} onChange={(e) => onChange(e.target.value)} required={required}
        enterKeyHint="next" />
      <datalist id={id}>
        {list.filter((i) => i.active).map((i) => <option key={i.id} value={i.name} />)}
      </datalist>
    </Field>
  )
}
