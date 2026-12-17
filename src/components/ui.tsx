// Shared UI building blocks. Visual style lives in index.css (design tokens at the top).
import type { ReactNode } from 'react'
import Icon, { type IconName } from './Icon'

export function PageHeader({ title, subtitle, actions, back }: {
  title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: ReactNode
}) {
  return (
    <div className="page-header">
      <div className="page-header-main">
        {back}
        <div>
          <h1>{title}</h1>
          {subtitle && <div className="page-subtitle">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  )
}

/** Label above control, optional hint/error below */
export function Field({ label, required, hint, className = '', children }: {
  label: string; required?: boolean; hint?: ReactNode; className?: string; children: ReactNode
}) {
  return (
    <div className={`field ${className}`}>
      <label className="field-inner">
        <span className="field-label">{label}{required && <span className="req"> *</span>}</span>
        {children}
      </label>
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  )
}

/** Form section; collapsible (native details/summary, works without JS state) */
export function Section({ title, number, summary, defaultOpen = true, children, actions }: {
  title: string; number?: number; summary?: ReactNode; defaultOpen?: boolean; children: ReactNode; actions?: ReactNode
}) {
  return (
    <details className="section" open={defaultOpen}>
      <summary>
        {number !== undefined && <span className="section-no">{number}</span>}
        <span className="section-title">{title}</span>
        {summary && <span className="section-summary">{summary}</span>}
        {actions && <span className="section-actions" onClick={(e) => e.preventDefault()}>{actions}</span>}
        <span className="section-chevron" aria-hidden="true" />
      </summary>
      <div className="section-body">{children}</div>
    </details>
  )
}

export function Card({ title, actions, children, flush, className = '' }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean; className?: string
}) {
  return (
    <section className={`card ${flush ? 'flush' : ''} ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}

export function EmptyState({ icon = 'list', title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={28} />
      <div className="empty-title">{title}</div>
      {children && <div className="empty-text">{children}</div>}
    </div>
  )
}

export function Loading({ text = 'Đang tải…' }: { text?: string }) {
  return <div className="loading" role="status"><span className="spinner" />{text}</div>
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return children ? <div className="alert error" role="alert">{children}</div> : null
}

export function ConfirmDialog({ title, children, confirmLabel = 'Đồng ý', cancelLabel = 'Huỷ', danger, onConfirm, onCancel }: {
  title: string; children?: ReactNode; confirmLabel?: string; cancelLabel?: string; danger?: boolean
  onConfirm: () => void; onCancel: () => void
}) {
  return (
    <Dialog title={title} onClose={onCancel}
      footer={<>
        <button type="button" className="btn" onClick={onCancel}>{cancelLabel}</button>
        <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>{confirmLabel}</button>
      </>}>
      {children}
    </Dialog>
  )
}

export function Dialog({ title, children, footer, onClose }: {
  title: string; children: ReactNode; footer?: ReactNode; onClose: () => void
}) {
  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <header className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng"><Icon name="close" /></button>
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-foot">{footer}</footer>}
      </div>
    </div>
  )
}

/** Small "key: value" grid used on detail screens */
export function InfoGrid({ items }: { items: { label: string; value: ReactNode; wide?: boolean }[] }) {
  return (
    <dl className="info-grid">
      {items.map((i) => (
        <div key={i.label} className={i.wide ? 'wide' : ''}>
          <dt>{i.label}</dt>
          <dd>{i.value === '' || i.value === null || i.value === undefined ? <span className="muted">—</span> : i.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Segmented quick filter (e.g. Hôm nay / Ngày mai / 7 ngày) */
export function Segmented<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[]; value: T | null; onChange: (v: T) => void
}) {
  return (
    <div className="segmented" role="group">
      {options.map((o) => (
        <button key={o.value} type="button" className={o.value === value ? 'active' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
