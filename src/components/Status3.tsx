/** Gói 1: trạng thái hiển thị cho mọi booking = Chưa giao / Đã giao / Huỷ chuyến */
export default function Status3({ status }: { status: string }) {
  const [t, c] = status === 'Cancelled' ? ['Huỷ chuyến', 'st3-hc'] : status === 'Delivered' || status === 'Completed' ? ['Đã giao', 'st3-dg'] : ['Chưa giao', 'st3-cg']
  return <span className={`st3 ${c}`}>{t}</span>
}
