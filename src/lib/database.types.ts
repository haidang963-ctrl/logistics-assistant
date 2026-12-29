// Database types in the shape `supabase gen types typescript` produces.
// Keep in sync with supabase/migrations. Regenerate with:
//   npx supabase gen types typescript --project-id <ref> > src/lib/database.types.ts

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type BookingStatus =
  | 'New' | 'Pending' | 'Confirmed' | 'Dispatched' | 'In Transit' | 'Delivered' | 'Completed' | 'Cancelled'
export type TransportType = 'Import' | 'Export' | 'Domestic' | 'Other'
export type MemberRole = 'owner' | 'admin' | 'staff' | 'viewer'

type Audit = {
  version: number
  created_at: string
  updated_at: string
  created_by: string | null
  updated_by: string | null
}
type AuditInsert = Partial<Audit>

export type MasterRow = Audit & {
  id: string
  org_id: string
  name: string
  active: boolean
  notes: string | null
}
export type PartyRow = MasterRow & {
  phone: string | null
  email: string | null
  address: string | null
  tax_code: string | null
}
/** Business flow of a customer (migration 0005). Only BROTEX KCN Phước Đông uses brotex_cotton. */
export type CustomerFlow = 'standard' | 'brotex_cotton'
export type CustomerRow = PartyRow & { flow: CustomerFlow
  /** migration 0010 */
  company_name?: string | null; contact_name?: string | null; contact_phone?: string | null
  /** migration 0016 */
  map_url?: string | null }
export type LocationRow = MasterRow & {
  address: string | null
  /** migration 0016 */
  contact_name?: string | null; contact_phone?: string | null; map_url?: string | null
}

export type BookingRow = Audit & {
  id: string
  org_id: string
  booking_code: string
  booking_date: string
  transport_type: TransportType
  customer_id: string | null
  customer_name: string
  pickup_location_id: string | null
  pickup_location: string | null
  delivery_location_id: string | null
  delivery_location: string | null
  transport_at: string | null
  vehicle_type_id: string | null
  vehicle_type: string | null
  unit_count: number
  supplier_id: string | null
  supplier_name: string | null
  status: BookingStatus
  special_instructions: string | null
  internal_notes: string | null
  // Gói 2A (0007): each date keeps one automatic reminder. Absent before migration 0007.
  cutoff_at?: string | null
  empty_return_at?: string | null
  order_expiry_at?: string | null
  /** Khu vực đóng hàng of the booking (migration 0009) */
  packing_area?: string | null
  /** Loại hình gõ tay khi transport_type = 'Other' (migration 0021) */
  transport_type_other?: string | null
  /** Dấu sao, 0026 */
  starred?: boolean
}

export type BookingUnitRow = Audit & {
  id: string
  org_id: string
  booking_id: string
  seq: number
  vehicle_type_id: string | null
  vehicle_type: string | null
  driver_name: string | null
  driver_phone: string | null
  truck_plate: string | null
  trailer_plate: string | null
  container_no: string | null
  seal_no: string | null
  pickup_at: string | null
  delivery_at: string | null
  status: BookingStatus
  notes: string | null
  // Brotex only (0005): container stage + real packing / delivery times. Empty for every other customer.
  cont_stage: ContStage | null
  packed_at: string | null
  delivered_at: string | null
  // Gói 1 (0006): khu vực đóng hàng (Brotex, free text) + kiểm hoá. Absent before migration 0006.
  packing_area?: string | null
  inspection?: boolean
  // Phase 3C (0013): giá bán của xe/cont. Absent before migration 0013.
  sell_price?: number | null
  // Màn hình booking laptop (0021): Xin CO, Kiểm dịch, mốc riêng từng xe. Absent before migration 0021.
  need_co?: boolean
  need_quarantine?: boolean
  cutoff_at?: string | null
  empty_return_at?: string | null
  order_expiry_at?: string | null
}

/** Gói 2D (0008): driver list */
/** Trang Kiểm dịch (migration 0017): một lần nộp hồ sơ kiểm dịch. total = tổng 3 phí (database tự tính). */
export type QuarantineLotRow = Audit & {
  id: string
  org_id: string
  customer_name: string
  filed_on: string
  lot_code: string | null
  lot_count: number | null
  fee_kd: number | null
  fee_ops: number | null
  fee_advance: number | null
  total: number
  notes: string | null
  /** migration 0017: đã kiểm dịch xong (Dang 22/12) */
  done: boolean
}

/** migration 0018: Phí cảng & cược (Dang 22/12) */
/** lift, cont_deposit, extra: migration 0021 */
export type PortFeeKind = 'import_delivery' | 'lift' | 'cont_deposit' | 'repair_deposit' | 'repair_fee' | 'extra' | 'other'
export type PortFeeRow = Audit & {
  id: string
  org_id: string
  booking_id: string
  unit_id: string | null
  paid_on: string
  fee_kind: PortFeeKind
  place: string | null
  /** other = người khác trả, tên ở payer_name (0024) */
  payer: 'us' | 'customer' | 'other'
  payer_name?: string | null
  /** tên phí gõ tay khi fee_kind = other (0024) */
  fee_name?: string | null
  amount: number | null
  invoice_no: string | null
  collected: boolean
  deposit_state: 'holding' | 'refunded' | null
  refunded_on: string | null
  notes: string | null
}

export type DriverRow = Audit & {
  id: string
  org_id: string
  name: string
  phone: string | null
  truck_plate: string | null
  supplier_id: string | null
  supplier_name: string | null
  notes: string | null
  active: boolean
  /** migration 0010 */
  id_number?: string | null
  id_issued_on?: string | null
  license_no?: string | null
  license_expires_on?: string | null
}

export type ContStage = 'waiting_pack' | 'packed' | 'waiting_inspection' | 'waiting_co' | 'waiting_delivery' | 'delivered'
export type TripPurpose = 'pack' | 'deliver'
export type TripState = 'active' | 'replaced' | 'cancelled'

/** Lần điều xe of one Brotex container (0005). Never deleted; replaced / cancelled rows are frozen. */
export type UnitTripRow = Audit & {
  id: string
  org_id: string
  unit_id: string
  booking_id: string
  trip_no: number
  purpose: TripPurpose
  trip_at: string
  supplier_id: string | null
  supplier_name: string | null
  driver_name: string | null
  driver_phone: string | null
  truck_plate: string | null
  notes: string | null
  state: TripState
  replaced_by: string | null
}

/** One row per Brotex container. Anchor days are computed by the database in Asia/Ho_Chi_Minh. */
export type BrotexContainerRow = {
  unit_id: string
  org_id: string
  booking_id: string
  booking_code: string
  booking_date: string
  customer_name: string
  seq: number
  container_no: string | null
  seal_no: string | null
  vehicle_type: string | null
  stage: ContStage
  packed_at: string | null
  delivered_at: string | null
  anchor_days: number | null
  anchor_provisional: boolean
  trip_count: number
  version: number
}

export type AuditLogRow = {
  id: number
  org_id: string
  table_name: string
  record_id: string
  booking_id: string | null
  action: 'INSERT' | 'UPDATE' | 'DELETE' | 'RESTORE'
  field: string | null
  old_value: string | null
  new_value: string | null
  changed_by: string | null
  changed_at: string
}

export type ReminderKind =
  | 'book_truck' | 'confirm_supplier' | 'cutoff' | 'stuffing' | 'container_drop'
  | 'empty_return' | 'delivery' | 'free_time' | 'other'
export type ReminderStatus = 'open' | 'done' | 'cancelled'
export type ReminderPriority = 'low' | 'normal' | 'high'
export type ReminderSource = 'manual' | 'booking_transport' | 'unit_pickup' | 'unit_delivery'
  | 'booking_cutoff' | 'booking_empty_return' | 'booking_order_expiry'
  | 'unit_cutoff' | 'unit_empty_return' | 'unit_order_expiry'

export type ReminderRow = Audit & {
  id: string
  org_id: string
  kind: ReminderKind
  title: string
  notes: string | null
  booking_id: string | null
  unit_id: string | null
  customer_id: string | null
  due_at: string | null  // null only for old reminders converted from Phase 0 ("Chưa thiết lập Deadline")
  remind_at: string | null
  remind_before_min: number | null
  source: ReminderSource
  priority: ReminderPriority
  status: ReminderStatus
  snooze_count: number
  snoozed_at: string | null
  completed_at: string | null
  completed_by: string | null
  cancelled_at: string | null
  cancelled_by: string | null
  cancel_reason: string | null
  unit_removed: string | null  // "Xe 3 · TSTU…" when its unit was removed from the booking (set by the server)
  assigned_to: string | null
}

export type NotificationRow = {
  id: string
  org_id: string
  user_id: string
  reminder_id: string
  kind: 'remind' | 'overdue' | 'assigned'
  trigger_at: string
  title: string
  body: string | null
  created_at: string
  read_at: string | null
}

type MasterInsert = { org_id: string; name: string; id?: string; active?: boolean; notes?: string | null } & AuditInsert
type PartyInsert = MasterInsert & { phone?: string | null; email?: string | null; address?: string | null; tax_code?: string | null }

type OrgFk<T extends string> = {
  foreignKeyName: `${T}_org_id_fkey`
  columns: ['org_id']
  isOneToOne: false
  referencedRelation: 'organizations'
  referencedColumns: ['id']
}

export type Database = {
  public: {
    Tables: {
      organizations: {
        Row: { id: string; name: string; created_at: string }
        Insert: { id?: string; name: string; created_at?: string }
        Update: { name?: string }
        Relationships: []
      }
      profiles: {
        Row: { id: string; email: string | null; full_name: string | null; created_at: string }
        Insert: { id: string; email?: string | null; full_name?: string | null }
        Update: { full_name?: string | null }
        Relationships: []
      }
      organization_members: {
        Row: { org_id: string; user_id: string; role: MemberRole; created_at: string }
        Insert: { org_id: string; user_id: string; role?: MemberRole }
        Update: { role?: MemberRole }
        Relationships: [
          OrgFk<'organization_members'>,
          {
            foreignKeyName: 'organization_members_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      customers: {
        Row: CustomerRow
        Insert: PartyInsert & { flow?: CustomerFlow }
        Update: Partial<PartyInsert & { flow: CustomerFlow }>
        Relationships: [OrgFk<'customers'>]
      }
      suppliers: { Row: PartyRow; Insert: PartyInsert; Update: Partial<PartyInsert>; Relationships: [OrgFk<'suppliers'>] }
      locations: {
        Row: LocationRow
        Insert: MasterInsert & { address?: string | null }
        Update: Partial<MasterInsert & { address?: string | null }>
        Relationships: [OrgFk<'locations'>]
      }
      vehicle_types: { Row: MasterRow; Insert: MasterInsert; Update: Partial<MasterInsert>; Relationships: [OrgFk<'vehicle_types'>] }
      drivers: {
        Row: DriverRow
        Insert: Partial<DriverRow> & { org_id: string; name: string }
        Update: Partial<DriverRow>
        Relationships: [OrgFk<'drivers'>]
      }
      port_fees: {
        Row: PortFeeRow
        Insert: Partial<PortFeeRow> & { org_id: string; booking_id: string; paid_on: string }
        Update: Partial<PortFeeRow>
        Relationships: [
          OrgFk<'port_fees'>,
          { foreignKeyName: 'port_fees_booking_id_fkey'; columns: ['booking_id']; isOneToOne: false; referencedRelation: 'bookings'; referencedColumns: ['id'] },
          { foreignKeyName: 'port_fees_unit_id_fkey'; columns: ['unit_id']; isOneToOne: false; referencedRelation: 'booking_units'; referencedColumns: ['id'] },
        ]
      }
      quarantine_lots: {
        Row: QuarantineLotRow
        Insert: Partial<Omit<QuarantineLotRow, 'total'>> & { org_id: string; customer_name: string; filed_on: string }
        Update: Partial<Omit<QuarantineLotRow, 'total'>>
        Relationships: [OrgFk<'quarantine_lots'>]
      }
      bookings: {
        Row: BookingRow
        Insert: Partial<BookingRow> & { org_id: string; transport_type: TransportType; customer_name: string }
        Update: Partial<BookingRow>
        Relationships: [OrgFk<'bookings'>]
      }
      booking_units: {
        Row: BookingUnitRow
        Insert: Partial<BookingUnitRow> & { org_id: string; booking_id: string }
        Update: Partial<BookingUnitRow>
        Relationships: [
          OrgFk<'booking_units'>,
          {
            foreignKeyName: 'booking_units_booking_id_fkey'
            columns: ['booking_id']
            isOneToOne: false
            referencedRelation: 'bookings'
            referencedColumns: ['id']
          },
        ]
      }
      audit_logs: {
        Row: AuditLogRow
        Insert: never
        Update: never
        Relationships: [OrgFk<'audit_logs'>]
      }
      reminders: {
        Row: ReminderRow
        Insert: Partial<ReminderRow> & { org_id: string; title: string; kind: ReminderKind; due_at: string }
        Update: Partial<ReminderRow>
        Relationships: [
          OrgFk<'reminders'>,
          { foreignKeyName: 'reminders_booking_id_fkey'; columns: ['booking_id']; isOneToOne: false; referencedRelation: 'bookings'; referencedColumns: ['id'] },
          { foreignKeyName: 'reminders_unit_id_fkey'; columns: ['unit_id']; isOneToOne: false; referencedRelation: 'booking_units'; referencedColumns: ['id'] },
          { foreignKeyName: 'reminders_customer_id_fkey'; columns: ['customer_id']; isOneToOne: false; referencedRelation: 'customers'; referencedColumns: ['id'] },
        ]
      }
      unit_trips: {
        Row: UnitTripRow
        Insert: never
        Update: { notes?: string | null; trip_at?: string }
        Relationships: [
          OrgFk<'unit_trips'>,
          { foreignKeyName: 'unit_trips_unit_id_fkey'; columns: ['unit_id']; isOneToOne: false; referencedRelation: 'booking_units'; referencedColumns: ['id'] },
          { foreignKeyName: 'unit_trips_booking_id_fkey'; columns: ['booking_id']; isOneToOne: false; referencedRelation: 'bookings'; referencedColumns: ['id'] },
        ]
      }
      notifications: {
        Row: NotificationRow
        Insert: never
        Update: { read_at?: string | null }
        Relationships: [OrgFk<'notifications'>]
      }
    }
    Views: {
      brotex_containers_v: { Row: BrotexContainerRow; Relationships: [] }
    }
    Functions: {
      save_booking: {
        Args: { p_org: string; p_booking: Json; p_units?: Json; p_new_master?: Json }
        Returns: Json
      }
      save_booking_v2: {
        Args: { p_org: string; p_booking: Json; p_units?: Json; p_new_master?: Json }
        Returns: Json
      }
      check_my_reminders: { Args: { p_org: string }; Returns: Json }
      snooze_reminder: { Args: { p_id: string; p_version: number; p_until: string }; Returns: ReminderRow }
      set_unit_stage: {
        Args: { p_unit: string; p_version: number; p_stage: ContStage; p_packed_at?: string | null; p_delivered_at?: string | null }
        Returns: Json
      }
      add_trip: {
        Args: { p_unit: string; p_purpose: TripPurpose; p_trip_at: string; p_supplier_name: string | null; p_driver_name: string | null
          p_driver_phone: string | null; p_truck_plate: string | null; p_notes?: string | null }
        Returns: Json
      }
      replace_trip: {
        Args: { p_trip: string; p_version: number; p_supplier_name: string | null; p_driver_name: string | null
          p_driver_phone: string | null; p_truck_plate: string | null; p_trip_at?: string | null; p_notes?: string | null }
        Returns: Json
      }
      cancel_trip: { Args: { p_trip: string; p_version: number; p_reason?: string | null }; Returns: Json }
      set_reminder_status: { Args: { p_id: string; p_version: number; p_status: ReminderStatus; p_reason?: string | null }; Returns: ReminderRow }
    }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}
