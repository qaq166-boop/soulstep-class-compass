export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      app_settings: {
        Row: {
          cancellation_deduction: number
          id: boolean
          makeup_completion_deduction: number
          no_show_deduction: number
          parent_sms_activation_enabled: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          cancellation_deduction?: number
          id?: boolean
          makeup_completion_deduction?: number
          no_show_deduction?: number
          parent_sms_activation_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          cancellation_deduction?: number
          id?: boolean
          makeup_completion_deduction?: number
          no_show_deduction?: number
          parent_sms_activation_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      attendance_records: {
        Row: {
          booking_id: string
          created_at: string
          id: string
          note: string | null
          recorded_at: string
          recorded_by: string | null
          slot_id: string
          status: Database["public"]["Enums"]["attendance_status"]
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          id?: string
          note?: string | null
          recorded_at?: string
          recorded_by?: string | null
          slot_id: string
          status: Database["public"]["Enums"]["attendance_status"]
          student_id: string
          updated_at?: string
        }
        Update: {
          booking_id?: string
          created_at?: string
          id?: string
          note?: string | null
          recorded_at?: string
          recorded_by?: string | null
          slot_id?: string
          status?: Database["public"]["Enums"]["attendance_status"]
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_records_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "makeup_bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_records_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "makeup_slots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_records_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      class_balance_transactions: {
        Row: {
          amount: number
          balance_after: number
          booking_id: string | null
          created_at: string
          created_by: string | null
          id: string
          note: string | null
          reverses_transaction_id: string | null
          session_id: string | null
          student_id: string | null
          type: Database["public"]["Enums"]["balance_txn_type"]
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_after: number
          booking_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          reverses_transaction_id?: string | null
          session_id?: string | null
          student_id?: string | null
          type: Database["public"]["Enums"]["balance_txn_type"]
        }
        Update: {
          amount?: number
          balance_after?: number
          booking_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          reverses_transaction_id?: string | null
          session_id?: string | null
          student_id?: string | null
          type?: Database["public"]["Enums"]["balance_txn_type"]
        }
        Relationships: [
          {
            foreignKeyName: "class_balance_transactions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "makeup_bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_balance_transactions_reverses_transaction_id_fkey"
            columns: ["reverses_transaction_id"]
            isOneToOne: false
            referencedRelation: "class_balance_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_balance_transactions_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "class_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_balance_transactions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      class_sessions: {
        Row: {
          attendance_note: string | null
          booking_id: string | null
          class_date: string
          created_at: string
          end_time: string
          id: string
          leave_reason: string | null
          leave_requested_at: string | null
          leave_requested_by: string | null
          leave_reviewed_at: string | null
          leave_reviewed_by: string | null
          location: string | null
          schedule_id: string | null
          start_time: string
          status: Database["public"]["Enums"]["class_session_status"]
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attendance_note?: string | null
          booking_id?: string | null
          class_date: string
          created_at?: string
          end_time: string
          id?: string
          leave_reason?: string | null
          leave_requested_at?: string | null
          leave_requested_by?: string | null
          leave_reviewed_at?: string | null
          leave_reviewed_by?: string | null
          location?: string | null
          schedule_id?: string | null
          start_time: string
          status?: Database["public"]["Enums"]["class_session_status"]
          student_id: string
          updated_at?: string
        }
        Update: {
          attendance_note?: string | null
          booking_id?: string | null
          class_date?: string
          created_at?: string
          end_time?: string
          id?: string
          leave_reason?: string | null
          leave_requested_at?: string | null
          leave_requested_by?: string | null
          leave_reviewed_at?: string | null
          leave_reviewed_by?: string | null
          location?: string | null
          schedule_id?: string | null
          start_time?: string
          status?: Database["public"]["Enums"]["class_session_status"]
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "class_sessions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "makeup_bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_sessions_schedule_id_fkey"
            columns: ["schedule_id"]
            isOneToOne: false
            referencedRelation: "student_class_schedules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "class_sessions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      makeup_bookings: {
        Row: {
          admin_note: string | null
          created_at: string
          id: string
          makeup_for_session_id: string | null
          parent_note: string | null
          requested_by: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          slot_id: string
          status: Database["public"]["Enums"]["booking_status"]
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          created_at?: string
          id?: string
          makeup_for_session_id?: string | null
          parent_note?: string | null
          requested_by?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          slot_id: string
          status?: Database["public"]["Enums"]["booking_status"]
          student_id: string
          updated_at?: string
        }
        Update: {
          admin_note?: string | null
          created_at?: string
          id?: string
          makeup_for_session_id?: string | null
          parent_note?: string | null
          requested_by?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          slot_id?: string
          status?: Database["public"]["Enums"]["booking_status"]
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "makeup_bookings_makeup_for_session_id_fkey"
            columns: ["makeup_for_session_id"]
            isOneToOne: false
            referencedRelation: "class_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "makeup_bookings_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "makeup_slots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "makeup_bookings_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      makeup_slot_templates: {
        Row: {
          capacity: number
          class_name: string
          created_at: string
          created_by: string | null
          end_time: string
          id: string
          is_active: boolean
          location: string | null
          start_time: string
          updated_at: string
          weekday: number
        }
        ComputedFields: never
        Insert: {
          capacity: number
          class_name: string
          created_at?: string
          created_by?: string | null
          end_time: string
          id?: string
          is_active?: boolean
          location?: string | null
          start_time: string
          updated_at?: string
          weekday: number
        }
        Update: {
          capacity?: number
          class_name?: string
          created_at?: string
          created_by?: string | null
          end_time?: string
          id?: string
          is_active?: boolean
          location?: string | null
          start_time?: string
          updated_at?: string
          weekday?: number
        }
        Relationships: []
      }
      makeup_slots: {
        Row: {
          booked_count: number
          capacity: number
          class_name: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          end_time: string
          id: string
          location: string | null
          note: string | null
          slot_date: string
          start_time: string
          status: Database["public"]["Enums"]["slot_status"]
          template_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booked_count?: number
          capacity: number
          class_name?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          end_time: string
          id?: string
          location?: string | null
          note?: string | null
          slot_date: string
          start_time: string
          status?: Database["public"]["Enums"]["slot_status"]
          template_id?: string | null
          updated_at?: string
        }
        Update: {
          booked_count?: number
          capacity?: number
          class_name?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          end_time?: string
          id?: string
          location?: string | null
          note?: string | null
          slot_date?: string
          start_time?: string
          status?: Database["public"]["Enums"]["slot_status"]
          template_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "makeup_slots_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "makeup_slot_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_account_access: {
        Row: {
          activated_at: string
          status: string
          updated_at: string
          updated_by: string | null
          user_id: string
          verified_phone: string
        }
        ComputedFields: never
        Insert: {
          activated_at?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
          user_id: string
          verified_phone: string
        }
        Update: {
          activated_at?: string
          status?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string
          verified_phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "parent_account_access_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_invitation_codes: {
        Row: {
          claim_expires_at: string | null
          claim_token_hash: string | null
          claimed_at: string | null
          code_hash: string
          created_at: string
          created_by: string
          expires_at: string
          id: string
          parent_phone: string
          revoked_at: string | null
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          claim_expires_at?: string | null
          claim_token_hash?: string | null
          claimed_at?: string | null
          code_hash: string
          created_at?: string
          created_by: string
          expires_at?: string
          id?: string
          parent_phone: string
          revoked_at?: string | null
          used_at?: string | null
        }
        Update: {
          claim_expires_at?: string | null
          claim_token_hash?: string | null
          claimed_at?: string | null
          code_hash?: string
          created_at?: string
          created_by?: string
          expires_at?: string
          id?: string
          parent_phone?: string
          revoked_at?: string | null
          used_at?: string | null
        }
        Relationships: []
      }
      parent_line_link_codes: {
        Row: {
          code: string
          created_at: string
          expires_at: string
          id: string
          parent_user_id: string
          revoked_at: string | null
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          expires_at?: string
          id?: string
          parent_user_id: string
          revoked_at?: string | null
          used_at?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          expires_at?: string
          id?: string
          parent_user_id?: string
          revoked_at?: string | null
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "parent_line_link_codes_parent_user_id_fkey"
            columns: ["parent_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      parent_password_resets: {
        Row: {
          created_at: string
          id: string
          parent_phone: string
          reset_by: string
          txid: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          parent_phone: string
          reset_by: string
          txid?: number
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          parent_phone?: string
          reset_by?: string
          txid?: number
          user_id?: string
        }
        Relationships: []
      }
      parent_student_links: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          parent_phone: string
          parent_user_id: string | null
          relationship: string | null
          student_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          parent_phone: string
          parent_user_id?: string | null
          relationship?: string | null
          student_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          parent_phone?: string
          parent_user_id?: string | null
          relationship?: string | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parent_student_links_parent_user_id_fkey"
            columns: ["parent_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parent_student_links_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      practice_bookings: {
        Row: {
          booked_at: string
          booked_by: string | null
          booking_type: Database["public"]["Enums"]["practice_booking_type"]
          cancel_note: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          id: string
          slot_id: string | null
          status: Database["public"]["Enums"]["practice_booking_status"]
          student_id: string
          template_id: string | null
        }
        ComputedFields: never
        Insert: {
          booked_at?: string
          booked_by?: string | null
          booking_type: Database["public"]["Enums"]["practice_booking_type"]
          cancel_note?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          id?: string
          slot_id?: string | null
          status?: Database["public"]["Enums"]["practice_booking_status"]
          student_id: string
          template_id?: string | null
        }
        Update: {
          booked_at?: string
          booked_by?: string | null
          booking_type?: Database["public"]["Enums"]["practice_booking_type"]
          cancel_note?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          id?: string
          slot_id?: string | null
          status?: Database["public"]["Enums"]["practice_booking_status"]
          student_id?: string
          template_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "practice_bookings_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "practice_slots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_bookings_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_bookings_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "practice_slot_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      practice_slot_templates: {
        Row: {
          capacity: number
          class_name: string | null
          created_at: string
          created_by: string | null
          end_time: string
          id: string
          is_active: boolean
          location: string | null
          start_time: string
          updated_at: string
          weekday: number
        }
        ComputedFields: never
        Insert: {
          capacity: number
          class_name?: string | null
          created_at?: string
          created_by?: string | null
          end_time: string
          id?: string
          is_active?: boolean
          location?: string | null
          start_time: string
          updated_at?: string
          weekday: number
        }
        Update: {
          capacity?: number
          class_name?: string | null
          created_at?: string
          created_by?: string | null
          end_time?: string
          id?: string
          is_active?: boolean
          location?: string | null
          start_time?: string
          updated_at?: string
          weekday?: number
        }
        Relationships: []
      }
      practice_slots: {
        Row: {
          booked_count: number
          capacity: number
          class_name: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          end_time: string
          id: string
          location: string | null
          slot_date: string
          start_time: string
          status: Database["public"]["Enums"]["practice_slot_status"]
          template_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booked_count?: number
          capacity: number
          class_name?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          end_time: string
          id?: string
          location?: string | null
          slot_date: string
          start_time: string
          status?: Database["public"]["Enums"]["practice_slot_status"]
          template_id?: string | null
          updated_at?: string
        }
        Update: {
          booked_count?: number
          capacity?: number
          class_name?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          end_time?: string
          id?: string
          location?: string | null
          slot_date?: string
          start_time?: string
          status?: Database["public"]["Enums"]["practice_slot_status"]
          template_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "practice_slots_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "practice_slot_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      student_class_schedules: {
        Row: {
          created_at: string
          created_by: string | null
          effective_from: string
          effective_to: string | null
          end_time: string
          id: string
          is_active: boolean
          location: string | null
          start_time: string
          student_id: string
          updated_at: string
          weekday: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          effective_to?: string | null
          end_time: string
          id?: string
          is_active?: boolean
          location?: string | null
          start_time: string
          student_id: string
          updated_at?: string
          weekday: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          effective_to?: string | null
          end_time?: string
          id?: string
          is_active?: boolean
          location?: string | null
          start_time?: string
          student_id?: string
          updated_at?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "student_class_schedules_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      students: {
        Row: {
          balance: number
          class_name: string | null
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          line_user_id: string | null
          name: string
          plan: Database["public"]["Enums"]["billing_plan"]
          plan_period_start: string | null
          updated_at: string
          used_classes: number
        }
        ComputedFields: never
        Insert: {
          balance?: number
          class_name?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          line_user_id?: string | null
          name: string
          plan?: Database["public"]["Enums"]["billing_plan"]
          plan_period_start?: string | null
          updated_at?: string
          used_classes?: number
        }
        Update: {
          balance?: number
          class_name?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          is_active?: boolean
          line_user_id?: string | null
          name?: string
          plan?: Database["public"]["Enums"]["billing_plan"]
          plan_period_start?: string | null
          updated_at?: string
          used_classes?: number
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _generate_class_sessions: {
        Args: { p_month: string; p_student: string }
        Returns: number
      }
      _post_balance_txn: {
        Args: {
          p_actor: string
          p_amount: number
          p_booking: string
          p_note: string
          p_reverses: string
          p_student: string
          p_type: Database["public"]["Enums"]["balance_txn_type"]
          p_used_delta: number
        }
        Returns: string
      }
      _post_session_deduction: {
        Args: {
          p_actor: string
          p_note: string
          p_session: string
          p_student: string
        }
        Returns: string
      }
      _renew_student_period: {
        Args: { p_actor: string; p_student: string }
        Returns: boolean
      }
      _sync_class_sessions: {
        Args: { p_day: string; p_replace: boolean; p_student: string }
        Returns: {
          added: number
          removed: number
        }[]
      }
      _sync_practice_slot_counts: {
        Args: { p_slot: string; p_template: string }
        Returns: undefined
      }
      admin_cancel_class_session: {
        Args: { p_note: string; p_session: string }
        Returns: undefined
      }
      admin_cancel_completed_booking: {
        Args: { p_booking: string; p_note: string }
        Returns: undefined
      }
      admin_complete_booking: {
        Args: { p_booking: string; p_note: string }
        Returns: undefined
      }
      admin_delete_class_schedule: {
        Args: { p_schedule: string }
        Returns: Json
      }
      admin_delete_class_session: {
        Args: { p_note: string; p_session: string }
        Returns: undefined
      }
      admin_delete_makeup_slot: {
        Args: { p_note: string; p_slot: string }
        Returns: Json
      }
      admin_delete_student: {
        Args: { p_note: string; p_student: string }
        Returns: undefined
      }
      admin_exists: { Args: Record<PropertyKey, never>; Returns: boolean }
      admin_mark_class_attendance: {
        Args: { p_note: string; p_session: string; p_status: string }
        Returns: undefined
      }
      admin_post_transaction: {
        Args: {
          p_amount: number
          p_note: string
          p_student: string
          p_type: Database["public"]["Enums"]["balance_txn_type"]
        }
        Returns: string
      }
      admin_record_attendance: {
        Args: {
          p_booking: string
          p_note: string
          p_status: Database["public"]["Enums"]["attendance_status"]
        }
        Returns: undefined
      }
      admin_regenerate_class_sessions: {
        Args: { p_day: string; p_student: string }
        Returns: Json
      }
      admin_reschedule_class_session: {
        Args: {
          p_end: string
          p_location: string
          p_session: string
          p_start: string
        }
        Returns: undefined
      }
      admin_reset_parent_password: {
        Args: { p_password: string; p_phone: string }
        Returns: undefined
      }
      admin_restore_class_session: {
        Args: { p_session: string }
        Returns: undefined
      }
      admin_reverse_transaction: {
        Args: { p_note: string; p_transaction: string }
        Returns: string
      }
      admin_review_booking: {
        Args: { p_action: string; p_booking: string; p_note: string }
        Returns: undefined
      }
      book_practice_recurring: {
        Args: { p_student_id: string; p_template_id: string }
        Returns: string
      }
      book_practice_slot: {
        Args: { p_slot_id: string; p_student_id: string }
        Returns: string
      }
      bootstrap_first_admin: { Args: { p_user: string }; Returns: boolean }
      cancel_class_leave: { Args: { p_session: string }; Returns: undefined }
      cancel_my_booking: { Args: { p_booking: string }; Returns: undefined }
      cancel_practice_booking: {
        Args: { p_booking_id: string; p_note: string }
        Returns: boolean
      }
      change_my_password: {
        Args: { new_password: string; old_password: string }
        Returns: undefined
      }
      check_parent_registration: { Args: { p_phone: string }; Returns: boolean }
      claim_parent_invitation: {
        Args: {
          p_claim_token_hash: string
          p_code_hash: string
          p_phone: string
        }
        Returns: boolean
      }
      create_parent_invitation: {
        Args: { p_code_hash: string; p_created_by: string; p_phone: string }
        Returns: string
      }
      generate_class_sessions: {
        Args: { p_month: string; p_student: string }
        Returns: number
      }
      generate_makeup_slots_from_templates: {
        Args: { p_from: string; p_to: string }
        Returns: number
      }
      generate_practice_slots_from_templates: {
        Args: { p_from: string; p_to: string }
        Returns: number
      }
      get_practice_participants: {
        Args: { p_date: string }
        Returns: {
          booking_id: string
          booking_type: Database["public"]["Enums"]["practice_booking_type"]
          class_name: string
          end_time: string
          location: string
          slot_id: string
          start_time: string
          student_id: string
          student_name: string
          template_id: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      parent_password_session: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      plan_period_end: {
        Args: {
          p_day: string
          p_plan: Database["public"]["Enums"]["billing_plan"]
        }
        Returns: string
      }
      plan_period_start: {
        Args: {
          p_day: string
          p_plan: Database["public"]["Enums"]["billing_plan"]
        }
        Returns: string
      }
      renew_due_periods: { Args: Record<PropertyKey, never>; Returns: number }
      request_class_leave: {
        Args: { p_reason: string; p_session: string }
        Returns: undefined
      }
      request_makeup_booking: {
        Args: { p_note: string; p_slot: string; p_student: string }
        Returns: string
      }
      request_makeup_booking_for_session: {
        Args: {
          p_note: string
          p_session: string
          p_slot: string
          p_student: string
        }
        Returns: string
      }
    }
    Enums: {
      app_role: "admin" | "parent"
      attendance_status: "attended" | "absent"
      balance_txn_type:
        | "add"
        | "regular_deduction"
        | "makeup_completed"
        | "manual_adjustment"
        | "reversal"
        | "no_show"
        | "cancellation"
        | "period_renewal"
      billing_plan: "monthly" | "quarterly"
      booking_status:
        | "pending"
        | "approved"
        | "rejected"
        | "completed"
        | "cancelled"
        | "no_show"
      class_session_status:
        | "scheduled"
        | "leave_requested"
        | "leave_approved"
        | "attended"
        | "absent"
        | "cancelled"
        | "makeup_completed"
      practice_booking_status: "confirmed" | "cancelled"
      practice_booking_type: "one_off" | "recurring"
      practice_slot_status: "open" | "full" | "cancelled"
      slot_status: "open" | "closed" | "cancelled"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "parent"],
      attendance_status: ["attended", "absent"],
      balance_txn_type: [
        "add",
        "regular_deduction",
        "makeup_completed",
        "manual_adjustment",
        "reversal",
        "no_show",
        "cancellation",
        "period_renewal",
      ],
      billing_plan: ["monthly", "quarterly"],
      booking_status: [
        "pending",
        "approved",
        "rejected",
        "completed",
        "cancelled",
        "no_show",
      ],
      class_session_status: [
        "scheduled",
        "leave_requested",
        "leave_approved",
        "attended",
        "absent",
        "cancelled",
        "makeup_completed",
      ],
      practice_booking_status: ["confirmed", "cancelled"],
      practice_booking_type: ["one_off", "recurring"],
      practice_slot_status: ["open", "full", "cancelled"],
      slot_status: ["open", "closed", "cancelled"],
    },
  },
} as const
