// Thẻ cập nhật một xe / cont (Dang 21/12): dùng chung ở trang chi tiết booking và khi bấm nốt tròn tiến độ
// (Tổng quan, trang Booking, laptop + iPhone). Xe thường: giai đoạn + ngày + 1 dòng tài xế; cont Brotex: BrotexPanel.
import { useCallback, useEffect, useState } from 'react'
import Icon from './Icon'
import { Dialog, ErrorBox, Loading } from './ui'
import BrotexPanel, { StageControl } from './BrotexContainer'
import UnitQuickEdit from './UnitQuickEdit'
import { useToast } from './toast'
import { useOrg } from '../lib/auth'
import NoteLine from './NoteLine'
import { getBooking, updateUnit, type Booking, type BookingUnit } from '../lib/bookings'
import { loadBookingBrotex, type BrotexContainer, type UnitTrip } from '../lib/brotex'
import { loadDrivers, type Driver } from '../lib/drivers'
import { loadMaster, type MasterItem } from '../lib/master'
import { unitStage } from '../lib/progress'
import { errorText } from '../lib/supabase'

/** Xe thường: 6 giai đoạn như cont Brotex, 1 dòng tài xế (Điều xe / Đổi tài xế mở form xe, Gọi) */
export function NormalUnitPanel({ u, canEdit, onChanged, onEdit }: {
  u: BookingUnit; canEdit: boolean; onChanged: (msg: string) => void; onEdit: () => void
}) {
  return (
    <div className="brx" data-testid="unit-stage-panel">
      <StageControl what="xe" canEdit={canEdit} onChanged={onChanged}
        c={{ unit_id: u.id, version: u.version, container_no: u.container_no, stage: unitStage(u), packed_at: u.packed_at, delivered_at: u.delivered_at }}
        packDefault={u.pickup_at} deliverDefault={u.delivery_at} />
      <div className="brx-box unit-driver">
        <span>{u.driver_name ? <><b>{u.driver_name}</b>{u.truck_plate && ` · ${u.truck_plate}`}{u.driver_phone && ` · ${u.driver_phone}`}</>
          : <span className="muted">Chưa có tài xế</span>}</span>
        <span className="unit-driver-actions">
          {canEdit && <button type="button" className="btn btn-sm" onClick={onEdit}>
            <Icon name="truck" size={14} /> {u.driver_name ? 'Đổi tài xế' : 'Điều xe'}</button>}
          {u.driver_phone && <a className="btn btn-sm" href={`tel:${u.driver_phone.replace(/[^\d+]/g, '')}`}><Icon name="phone" size={14} /> Gọi</a>}
        </span>
      </div>
    </div>
  )
}

/** Bấm nốt tròn: mở thẻ cập nhật đầy đủ của xe / cont đó (đọc lại dữ liệu mới nhất từ máy chủ). */
export default function UnitSheet({ bookingId, unitId, title, onClose, onChanged }: {
  bookingId: string; unitId: string; title: string; onClose: () => void; onChanged: () => void
}) {
  const org = useOrg()
  const toast = useToast()
  const [data, setData] = useState<{ booking: Booking; unit: BookingUnit | undefined; brx: { containers: BrotexContainer[]; trips: UnitTrip[] } } | null>(null)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState(false)
  const [suppliers, setSuppliers] = useState<MasterItem[]>([])
  const [drivers, setDrivers] = useState<Driver[]>([])

  const load = useCallback(async () => {
    try {
      const [d, brx] = await Promise.all([getBooking(bookingId), loadBookingBrotex(bookingId)])
      setData({ booking: d.booking, unit: d.units.find((x) => x.id === unitId), brx })
    } catch (e) { setError(errorText(e)) }
  }, [bookingId, unitId])
  useEffect(() => { void load() }, [load])
  const c = data?.brx.containers.find((x) => x.unit_id === unitId)
  useEffect(() => {
    if (c && org.canEdit) {
      loadMaster(org.orgId, 'supplier').then(setSuppliers).catch(() => {})
      loadDrivers(org.orgId).then(setDrivers).catch(() => {})
    }
  }, [!!c, org.canEdit, org.orgId]) // eslint-disable-line react-hooks/exhaustive-deps

  const changed = (msg: string) => { toast(msg); onChanged(); void load() }
  const u = data?.unit

  return (
    <Dialog title={title} onClose={onClose}>
      <div className="unit-sheet" data-testid="unit-sheet">
        {error && <ErrorBox>{error}</ErrorBox>}
        {!data && !error && <Loading />}
        {data && !u && <p className="muted" style={{ margin: 0 }}>Booking chưa có dòng xe / cont này. Bấm "Sửa booking" để thêm xe trước.</p>}
        {u && u.status === 'Cancelled' && <p className="muted" style={{ margin: 0 }}>Xe / cont này đã huỷ.</p>}
        {u && u.status !== 'Cancelled' && (c
          ? <BrotexPanel c={c} trips={data!.brx.trips.filter((t) => t.unit_id === u.id)} canEdit={org.canEdit}
              bookingSupplier={data!.booking.supplier_name} suppliers={suppliers} drivers={drivers} onChanged={changed} />
          : <NormalUnitPanel u={u} canEdit={org.canEdit} onChanged={changed} onEdit={() => setEdit(true)} />)}
        {u && u.status !== 'Cancelled' && <NoteLine label={`Ghi chú ${c ? 'cont' : 'xe'} ${u.seq}`} addLabel={`Thêm ghi chú ${c ? 'cont' : 'xe'}`} value={u.notes} canEdit={org.canEdit} testId="unit-note"
          placeholder="Chi phí phát sinh, kinh nghiệm…"
          onSave={async (txt) => { await updateUnit(u, { notes: txt.trim() || null }); changed('Đã lưu ghi chú xe.') }} />}
      </div>
      {edit && u && (
        <UnitQuickEdit unit={u} code={data!.booking.booking_code} onClose={() => setEdit(false)}
          onSaved={(ch) => { setEdit(false); if (ch) changed('Đã lưu lên máy chủ.') }} />
      )}
    </Dialog>
  )
}
