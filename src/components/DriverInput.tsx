import { useId } from 'react'
import { Field } from './ui'
import { driverHint, findDriver, type Driver } from '../lib/drivers'
import { combo } from '../lib/combo'

/** "Tài xế" with suggestions from the driver list. Picking a listed driver calls onPick (fills phone + plate). */
export default function DriverInput({ value, onChange, onPick, drivers, label = 'Tài xế', className }: {
  value: string; onChange: (v: string) => void; onPick: (d: Driver) => void; drivers: Driver[]; label?: string; className?: string
}) {
  const id = useId()
  return (
    <>
    <Field label={label} className={className}>
      <input {...combo(id)} value={value}
        onChange={(e) => {
          onChange(e.target.value)
          const d = findDriver(drivers, e.target.value)
          if (d) onPick(d)
        }} />
    </Field>
    {/* outside the label, so the suggestions are not part of the field's name */}
    <datalist id={id}>
      {drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.name}>{driverHint(d)}</option>)}
    </datalist>
    </>
  )
}
