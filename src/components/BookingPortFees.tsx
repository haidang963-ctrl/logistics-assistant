// Tab "Phí cảng" trong chi tiết booking nhập khẩu (Dang 22/12, migration 0018).
import { useEffect, useState } from 'react'
import Icon from './Icon'
import PortFeeList from './PortFeeList'
import { Card, ErrorBox, Loading } from './ui'
import { useOrg } from '../lib/auth'
import { useOnline } from '../lib/hooks'
import type { BookingUnit } from '../lib/bookings'
import { MISSING_PORT_MSG, addPortFee, loadBookingFees, portTotals, type PortFee } from '../lib/portFees'
import { fmtMoney } from '../lib/rates'

export default function BookingPortFees({ bookingId, units }: { bookingId: string; units: BookingUnit[] }) {
  const org = useOrg()
  const online = useOnline()
  const readOnly = !org.canEdit || !online
  const [rows, setRows] = useState<PortFee[]>([])
  const [missing, setMissing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [fresh, setFresh] = useState<Set<string>>(new Set())

  useEffect(() => {
    let off = false
    loadBookingFees(bookingId)
      .then((r) => { if (!off) { setRows(r.rows); setMissing(r.missing) } })
      .catch((e) => { if (!off) setError(e.message ?? String(e)) })
      .finally(() => { if (!off) setLoading(false) })
    return () => { off = true }
  }, [bookingId])

  const opts = units.map((u) => ({ id: u.id, label: u.container_no || `Xe ${u.seq}` }))
  async function add() {
    setBusy(true); setError('')
    try {
      // Cont mặc định: booking chỉ có 1 cont thì chọn sẵn cont đó
      const r = await addPortFee(org.orgId, bookingId, units.length === 1 ? units[0].id : null)
      setRows((l) => [r, ...l])
      setFresh((s) => new Set(s).add(r.id))
    } catch (e) { setError((e as Error).message ?? String(e)) } finally { setBusy(false) }
  }

  const t = portTotals(rows)
  return (
    <Card title={`Phí cảng (${rows.length})`}
      actions={!readOnly && !missing && <button type="button" className="btn btn-primary" disabled={busy} onClick={add}><Icon name="plus" size={16} /> Thêm khoản phí</button>}>
      <ErrorBox>{error}</ErrorBox>
      {missing ? <div className="alert warn" role="alert">{MISSING_PORT_MSG}</div> : loading ? <Loading /> : (
        <>
          <div className="pf-line">
            Phí cảng: <b>{fmtMoney(t.paid) || '0'}</b> · Khách còn nợ <b className="pf-owe">{fmtMoney(t.owed) || '0'}</b> · Cược đang giữ <b>{fmtMoney(t.holding) || '0'}</b>
          </div>
          <PortFeeList rows={rows} setRows={setRows} mode="booking" units={opts} readOnly={readOnly} onError={setError} fresh={fresh} />
        </>
      )}
    </Card>
  )
}
