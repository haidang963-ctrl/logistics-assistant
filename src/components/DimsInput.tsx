import type { ReactNode } from 'react'
import { cbmText, dimLive, DIMS, type DimText } from '../lib/cbm'
import { decimalText } from '../lib/rates'
import { Field } from './ui'

/** Dài · Rộng · Cao (m) + CBM tự tính */
export default function DimsInput({ value, onChange, hint }: { value: DimText; onChange: (v: DimText) => void; hint?: ReactNode }) {
  return (
    <div className="dims span-all" data-testid="dims">
      {DIMS.map((x) => (
        <Field key={x.key} label={`${x.label} (m)`}>
          <input aria-label={`${x.label} (m)`} inputMode="decimal" value={value[x.key]} placeholder="—"
            onChange={(e) => onChange({ ...value, [x.key]: decimalText(e.target.value) })} />
        </Field>
      ))}
      <div className="field"><span className="field-label">CBM (tự tính)</span><output className="dims-cbm" data-testid="cbm">{cbmText(dimLive(value)) || '—'}</output></div>
      {hint && <div className="dims-hint muted small">{hint}</div>}
    </div>
  )
}
