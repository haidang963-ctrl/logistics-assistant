import { describe, expect, it } from 'vitest'
import { openUrl, pickNew, type NotifyRow } from './browserNotify'

const n = (id: string, at: string, read: string | null = null): NotifyRow => ({ id, reminder_id: `r${id}`, title: id, body: null, created_at: at, read_at: read })
const rows = [n('2', '2026-12-19T03:00:00Z'), n('1', '2026-12-19T02:00:00Z'), n('old', '2026-12-18T00:00:00Z'), n('read', '2026-12-19T04:00:00Z', 'x')]

describe('system notifications, each device once', () => {
  it('nothing when the device is off', () => {
    expect(pickNew(rows, { on: false, since: '2026-12-01T00:00:00Z', shown: [] })).toEqual([])
  })
  it('only unread, created since turned on, oldest first', () => {
    const s = { on: true, since: '2026-12-19T00:00:00Z', shown: [] }
    expect(pickNew(rows, s).map((x) => x.id)).toEqual(['1', '2'])
  })
  it('never shows the same notification twice on this device', () => {
    expect(pickNew(rows, { on: true, since: '2026-12-19T00:00:00Z', shown: ['1'] }).map((x) => x.id)).toEqual(['2'])
  })
  it('opens the right reminder', () => {
    expect(openUrl(rows[0])).toBe('/reminders?r=r2')
  })
})
