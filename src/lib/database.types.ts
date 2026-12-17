// Database types in the shape `supabase gen types typescript` produces.
// Keep in sync with supabase/migrations. Regenerate with:
//   npx supabase gen types typescript --project-id <ref> > src/lib/database.types.ts

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type BookingStatus =
  | 'New' | 'Pending' | 'Confirmed' | 'Dispatched' | 'In Transit' | 'Delivered' | 'Completed' | 'Cancelled'
export type TransportType = 'Import' | 'Export' | 'Domestic'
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
export type LocationRow = MasterRow & {
  address: string | null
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

export type ReminderRow = Audit & {
  id: string
  org_id: string
  booking_id: string | null
  title: string
  due_at: string | null
  done: boolean
  notes: string | null
  assigned_to: string | null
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
      customers: { Row: PartyRow; Insert: PartyInsert; Update: Partial<PartyInsert>; Relationships: [OrgFk<'customers'>] }
      suppliers: { Row: PartyRow; Insert: PartyInsert; Update: Partial<PartyInsert>; Relationships: [OrgFk<'suppliers'>] }
      locations: {
        Row: LocationRow
        Insert: MasterInsert & { address?: string | null }
        Update: Partial<MasterInsert & { address?: string | null }>
        Relationships: [OrgFk<'locations'>]
      }
      vehicle_types: { Row: MasterRow; Insert: MasterInsert; Update: Partial<MasterInsert>; Relationships: [OrgFk<'vehicle_types'>] }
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
        Insert: Partial<ReminderRow> & { org_id: string; title: string }
        Update: Partial<ReminderRow>
        Relationships: [OrgFk<'reminders'>]
      }
    }
    Views: { [_ in never]: never }
    Functions: {
      save_booking: {
        Args: { p_org: string; p_booking: Json; p_units?: Json; p_new_master?: Json }
        Returns: Json
      }
    }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}
