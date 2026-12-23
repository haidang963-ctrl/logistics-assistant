// Biểu đồ trang Reports (Dang duyệt 23/12, mẫu docs/mock/shipment/3-reports). SVG thuần, không thêm thư viện.
// Chữ dùng màu chữ, chỉ vạch / cột mang màu; rê chuột hoặc chạm vào cột thì hiện số.
import { useEffect, useRef, useState, type ReactNode } from 'react'

export const BLUE = '#257de0'
export const ORANGE = '#f47230'
export interface Serie { name: string; color: string; values: number[] }

const fmt = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 1 })

/** Vạch chia tròn số: 0, 10, 20… phủ hết giá trị (kể cả lãi âm) */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const lo = Math.min(0, min), hi = Math.max(0, max)
  const raw = (hi - lo) / count || 0.25
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = Math.max(1, ([1, 2, 5, 10].find((m) => m * pow >= raw) ?? 10) * pow)
  const out: number[] = []
  for (let i = Math.floor(lo / step); i <= Math.max(1, Math.ceil(hi / step)); i++) out.push(i * step)
  return out
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    setW(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

/** Cột bo 4px ở đầu, chân phẳng nằm trên đường 0 (số âm thì quay xuống) */
function bar(x: number, y0: number, y1: number, w: number) {
  const r = Math.min(4, Math.abs(y0 - y1), w / 2), s = y1 < y0 ? 1 : -1
  return `M${x},${y0}V${y1 + s * r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + s * r}V${y0}Z`
}

export function ChartCard({ title, legend, children }: { title: string; legend?: Serie[]; children: ReactNode }) {
  return (
    <div className="card ch">
      <div className="ch-h"><h2>{title}</h2>
        {legend && <span className="ch-l">{legend.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</span>}</div>
      {children}
    </div>
  )
}

export function Columns({ labels, tips, series, unit = '', name }: { labels: string[]; tips?: string[]; series: Serie[]; unit?: string; name: string }) {
  const [ref, w] = useWidth()
  const [hot, setHot] = useState<number | null>(null)
  const H = 218, top = 20, bottom = 26, n = labels.length
  const all = series.flatMap((s) => s.values)
  const ticks = niceTicks(Math.min(...all, 0), Math.max(...all, 0))
  const lo = ticks[0], hi = ticks[ticks.length - 1]
  const left = Math.max(...ticks.map((t) => fmt(t).length)) * 7.5 + 10
  const y = (v: number) => top + (H - top - bottom) * (1 - (v - lo) / (hi - lo))
  const slot = Math.max(0, w - left) / n
  const bw = Math.max(3, Math.min(series.length > 1 ? 18 : 22, (slot * 0.7) / series.length - 2))
  const group = bw * series.length + 2 * (series.length - 1)
  const every = Math.ceil(n / Math.max(1, Math.floor((w - left) / 46)))
  // Số trên đầu cột: một chuỗi và đủ chỗ thì ghi hết; hai chuỗi chỉ ghi 2 kỳ cuối
  const labelled = (i: number) => slot >= 30 && (series.length === 1 || i >= n - 2)
  return (
    <div className="ch-box" ref={ref} onPointerLeave={() => setHot(null)}>
      {w > 0 && <svg width={w} height={H} role="img" aria-label={`${name}: ${labels.map((l, i) => `${l} ${series.map((s) => fmt(s.values[i])).join(' / ')}`).join('; ')}`}>
        {ticks.map((t) => <g key={t}><line x1={left} x2={w} y1={y(t)} y2={y(t)} className={t === 0 ? 'ch-0' : 'ch-g'} /><text x={left - 8} y={y(t) + 4} textAnchor="end" className="ch-t">{fmt(t)}</text></g>)}
        {labels.map((l, i) => {
          const cx = left + slot * (i + 0.5)
          return (
            <g key={i}>
              {hot === i && <rect x={left + slot * i} y={top - 6} width={slot} height={H - top - bottom + 6} className="ch-hot" />}
              {series.map((s, k) => {
                const v = s.values[i], x = cx - group / 2 + k * (bw + 2)
                return v === 0 ? null : <g key={s.name}><path d={bar(x, y(0), y(v), bw)} fill={s.color} />
                  {labelled(i) && <text x={x + bw / 2} y={v < 0 ? y(v) + 14 : y(v) - 6} textAnchor="middle" className="ch-v">{fmt(Math.round(v))}</text>}</g>
              })}
              {(n - 1 - i) % every === 0 && <text x={cx} y={H - 7} textAnchor="middle" className="ch-t">{l}</text>}
              <rect x={left + slot * i} y={0} width={slot} height={H} fill="transparent" onPointerEnter={() => setHot(i)} onPointerDown={() => setHot(i)} />
            </g>)
        })}
      </svg>}
      {hot !== null && hot < n && <div className="ch-tip" style={{ left: Math.min(Math.max(left + slot * (hot + 0.5), 80), Math.max(80, w - 80)) }}>
        <b>{tips?.[hot] ?? labels[hot]}</b>{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}: {fmt(s.values[hot])}{unit}</span>)}</div>}
    </div>
  )
}

export function Bars({ rows, max, unit = '' }: { rows: { label: string; value: number; tip: string }[]; max?: number; unit?: string }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value))
  if (!rows.length) return <p className="muted">Không có dữ liệu trong khoảng này.</p>
  return (
    <ul className="ch-bars">
      {rows.map((r) => (
        <li key={r.label} tabIndex={0}>
          <span className="n">{r.label}</span>
          <span className="p"><i style={{ width: `calc((100% - 52px) * ${r.value / top})`, background: BLUE }} /><b>{fmt(r.value)}{unit}</b></span>
          <span className="ch-tip" role="note">{r.tip}</span>
        </li>
      ))}
    </ul>
  )
}
