// Mất mạng: bản sao trên máy lưu theo đúng câu hỏi đã gửi, nên bộ lọc / tháng khác là câu hỏi chưa từng lưu.
// Cách làm: lúc có mạng hỏi sẵn MỘT câu rộng (warmOffline), mất mạng thì đọc lại câu rộng đó rồi lọc ngay trên máy.
import { addDays, vnToday } from './time'

export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false
const MONTH = 'la-offline-month'
const shift = (month: string, n: number) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10)

export interface Span { from: string; to: string }
export interface Spans { /** Calendar, nhắc việc */ cal: Span; /** Reports */ report: Span; /** Phí cảng, kiểm dịch: đủ 13 tháng của ô chọn tháng */ month13: Span }
export function spansOf(month: string): Spans {
  const to = addDays(shift(month, 3), -1)
  return { cal: { from: shift(month, -2), to }, report: { from: shift(month, -6), to }, month13: { from: shift(month, -12), to } }
}
/** Khoảng đã tải sẵn. Nhớ theo tháng của lần tải, để sang tháng mới lúc mất mạng vẫn đọc được */
export const offlineSpans = () => spansOf(localStorage.getItem(MONTH) ?? vnToday().slice(0, 7))
export const rememberMonth = (month: string) => localStorage.setItem(MONTH, month)
const dmy = (d: string) => d.split('-').reverse().join('/')
/** Ngoài khoảng đã lưu thì nói rõ, không hiện bảng trống như thể không có dữ liệu */
export function needSpan(s: Span, from: string, to: string) {
  if (from < s.from || to > s.to) throw new Error(`Đang mất mạng: chỉ xem được từ ${dmy(s.from)} đến ${dmy(s.to)}.`)
}
