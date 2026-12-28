import { norm } from './rates'

/** Gắn vào <input> thay cho list={id}: danh sách do app tự vẽ (ComboLayer), dữ liệu vẫn nằm trong <datalist id>.
 *  Lý do: danh sách của trình duyệt luôn lọc theo chữ đang có trong ô, nên ô đã có dữ liệu chỉ hiện đúng một mục. */
export const combo = (id: string | undefined) => (id ? { 'data-combo': id, role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': false, autoComplete: 'off' } as const : {})

export interface ComboItem { value: string; hint: string; /** dòng để gõ tay: bấm vào thì xoá trắng ô cho gõ */ free?: boolean }
/** Lọc bỏ dấu, hoa thường; mọi từ đã gõ đều phải có. Khớp từ đầu tên lên trước. */
export function comboFilter(items: ComboItem[], text: string): ComboItem[] {
  const words = text.trim().split(/\s+/).map(norm).filter(Boolean)
  if (!words.length) return items
  const start = norm(text)
  const hit = items.filter((i) => { const n = norm(`${i.value} ${i.hint}`); return words.every((w) => n.includes(w)) })
  return [...hit.filter((i) => norm(i.value).startsWith(start)), ...hit.filter((i) => !norm(i.value).startsWith(start))]
}
