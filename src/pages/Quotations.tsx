import { Card, EmptyState, PageHeader } from '../components/ui'

export default function Quotations() {
  return (
    <section>
      <PageHeader title="Báo giá" subtitle="Giá mua của nhà vận tải và giá bán cho khách hàng" />
      <Card>
        <EmptyState icon="tag" title="Sẽ có ở Phase 3">
          Báo giá nhà vận tải và báo giá khách hàng (có lưu lịch sử giá). Cơ sở dữ liệu đã có sẵn bảng cho phần này.
        </EmptyState>
      </Card>
    </section>
  )
}
