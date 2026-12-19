// Phase 3C: one suggestion line in the booking form – the price already quoted to this customer for this route, and
// (only for people allowed to see buy prices) the cheapest carrier price. Suggestion only: nothing is filled in.
import { useEffect, useState } from 'react'
import { useOrg } from '../lib/auth'
import { cheapestBuy, findQuotedPrice, type QuotedPrice } from '../lib/pricing'
import { fmtMoney, type SupplierRate } from '../lib/rates'

export default function PriceHint({ customer, from, to, type }: { customer: string; from: string; to: string; type: string }) {
  const org = useOrg()
  const [res, setRes] = useState<{ key: string; quoted: QuotedPrice | null; buy: SupplierRate | null } | null>(null)
  const key = [customer, from, to, type].map((x) => x.trim().toLowerCase()).join('|')
  const ready = Boolean(from.trim() && to.trim())
  useEffect(() => {
    if (!ready) return
    let alive = true
    const t = setTimeout(() => {
      Promise.all([findQuotedPrice(org.orgId, customer, from, to, type).catch(() => null), cheapestBuy(org.orgId, from, to, type).catch(() => null)])
        .then(([quoted, buy]) => { if (alive) setRes({ key, quoted, buy }) })
    }, 400)
    return () => { alive = false; clearTimeout(t) }
  }, [org.orgId, key, ready, customer, from, to, type])
  if (!ready || !res || res.key !== key || (!res.quoted && !res.buy)) return null
  const { quoted, buy } = res
  return (
    <div className="price-hint" data-testid="price-hint">
      {quoted && <span>Giá đã báo khách: <strong>{fmtMoney(quoted.price)}</strong> ({quoted.quote_code}{quoted.accepted ? ', khách đã đồng ý' : ''})</span>}
      {buy && <span>Giá NVT rẻ nhất: <strong>{fmtMoney(buy.base_price)}</strong> ({buy.supplier_name})</span>}
      {quoted && buy && <span>Lãi dự kiến: <strong>{fmtMoney(quoted.price - Number(buy.base_price))}</strong> / xe</span>}
    </div>
  )
}
