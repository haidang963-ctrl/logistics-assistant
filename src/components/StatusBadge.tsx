import type { BookingStatus } from '../lib/database.types'
import { STATUS_LABEL } from '../lib/labels'

export default function StatusBadge({ status }: { status: BookingStatus }) {
  return <span className={`badge st-${status.replace(/\s/g, '').toLowerCase()}`}>{STATUS_LABEL[status]}</span>
}
