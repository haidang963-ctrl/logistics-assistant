// Điện thoại: chi tiết booking, New Booking, Sửa booking (Dang duyệt 23/12, mẫu docs/mock/mobile-moi).
// Dùng chung OpenBooking với laptop nên hai bên lưu giống hệt nhau.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useLocation, useNavigate, useParams } from 'react-router-dom'
import Icon from '../components/Icon'
import OpenBooking from '../components/board/OpenBooking'
import '../components/board/board.css'
import '../components/board/phone.css'
import { ConfirmDialog, ErrorBox, Loading } from '../components/ui'
import { useOrg } from '../lib/auth'
import { probe0021 } from '../lib/boardSave'
import type { CopyDraft } from '../lib/copyBooking'
import { loadDrivers, type Driver } from '../lib/drivers'
import { useUnsavedWarning } from '../lib/hooks'
import { loadAllMaster, type MasterLists } from '../lib/master'

const EMPTY: MasterLists = { customer: [], supplier: [], location: [], vehicle_type: [] }

export default function MobileBooking() {
  const org = useOrg()
  const nav = useNavigate()
  const loc = useLocation()
  const { id } = useParams()
  const isNew = loc.pathname === '/bookings/new'
  const [master, setMaster] = useState<MasterLists | null>(null)
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [has21, setHas21] = useState(true)
  const [dirty, setDirty] = useState(false)
  const loadLists = useCallback(() => {
    loadAllMaster(org.orgId).then(setMaster).catch(() => setMaster((m) => m ?? EMPTY))
    loadDrivers(org.orgId).then(setDrivers).catch(() => {})
  }, [org.orgId])
  useEffect(() => { loadLists(); probe0021().then(setHas21).catch(() => {}) }, [loadLists])

  useUnsavedWarning(dirty)
  const clean = useRef(false)
  const onDirty = useCallback((d: boolean) => { clean.current = !d; setDirty(d) }, [])
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !clean.current && currentLocation.pathname !== nextLocation.pathname)
  const inUnit = !isNew && new URLSearchParams(loc.search).has('xe')

  return (
    <section className="bb bm">
      {isNew ? <h1 className="bm-ten">New shipment</h1>
        : !inUnit && <Link to="/bookings" className="b txt bm-lui"><Icon name="back" size={16} /> Danh sách shipment</Link>}
      {isNew && !org.canEdit ? <ErrorBox>Tài khoản chỉ xem, không tạo được shipment.</ErrorBox>
        : !master ? <Loading />
        : <OpenBooking phone key={id ?? 'new'} id={isNew ? null : id!} master={master} drivers={drivers} has21={has21} startEdit={loc.pathname.endsWith('/edit')} copy={isNew ? (loc.state as { copy?: CopyDraft } | null)?.copy : undefined}
            onClose={() => nav('/bookings')} onCreated={(x) => nav(`/bookings/${x}`, { replace: true })} onChanged={loadLists} onDirty={onDirty} />}
      {blocker.state === 'blocked' && <ConfirmDialog title="Chưa lưu thay đổi" danger confirmLabel="Bỏ thay đổi" cancelLabel="Ở lại" onCancel={() => blocker.reset()} onConfirm={() => { onDirty(false); blocker.proceed() }}>
        Shipment đang mở có chỗ sửa chưa lưu. Rời đi thì phần đó mất.</ConfirmDialog>}
    </section>
  )
}
