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
          student_id: string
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
          student_id: string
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
          student_id?: string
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
            foreignKeyName: "class_balance_transactions_student_id_fkey"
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
      makeup_slots: {
        Row: {
          booked_count: number
          capacity: number
          created_at: string
          created_by: string | null
          end_time: string
          id: string
          location: string | null
          note: string | null
          slot_date: string
          start_time: string
          status: Database["public"]["Enums"]["slot_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booked_count?: number
          capacity: number
          created_at?: string
          created_by?: string | null
          end_time: string
          id?: string
          location?: string | null
          note?: string | null
          slot_date: string
          start_time: string
          status?: Database["public"]["Enums"]["slot_status"]
          updated_at?: string
        }
        Update: {
          booked_count?: number
          capacity?: number
          created_at?: string
          created_by?: string | null
          end_time?: string
          id?: string
          location?: string | null
          note?: string | null
          slot_date?: string
          start_time?: string
          status?: Database["public"]["Enums"]["slot_status"]
          updated_at?: string
        }
        Relationships: []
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
      parent_invitation_codes: {
        Row: {
          id: string
          parent_phone: string
          code_hash: string
          created_by: string
          created_at: string
          expires_at: string
          claimed_at: string | null
          claim_expires_at: string | null
          claim_token_hash: string | null
          used_at: string | null
          revoked_at: string | null
        }
        Insert: {
          id?: string
          parent_phone: string
          code_hash: string
          created_by: string
          created_at?: string
          expires_at: string
          claimed_at?: string | null
          claim_expires_at?: string | null
          claim_token_hash?: string | null
          used_at?: string | null
          revoked_at?: string | null
        }
        Update: {
          id?: string
          parent_phone?: string
          code_hash?: string
          created_by?: string
          created_at?: string
          expires_at?: string
          claimed_at?: string | null
          claim_expires_at?: string | null
          claim_token_hash?: string | null
          used_at?: string | null
          revoked_at?: string | null
        }
        Relationships: []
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
      students: {
        Row: {
          balance: number
          class_name: string | null
          created_at: string
          created_by: string | null
          id: string
          is_active: boolean
          name: string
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
          name: string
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
          name?: string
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
      admin_complete_booking: {
        Args: { p_booking: string; p_note: string }
        Returns: undefined
      }
      admin_exists: { Args: Record<PropertyKey, never>; Returns: boolean }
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
      admin_reverse_transaction: {
        Args: { p_note: string; p_transaction: string }
        Returns: string
      }
      admin_review_booking: {
        Args: { p_action: string; p_booking: string; p_note: string }
        Returns: undefined
      }
      bootstrap_first_admin: { Args: { p_user: string }; Returns: boolean }
      cancel_my_booking: { Args: { p_booking: string }; Returns: undefined }
      check_parent_registration: { Args: { p_phone: string }; Returns: boolean }
      claim_parent_invitation: {
        Args: {
          p_phone: string
          p_code_hash: string
          p_claim_token_hash: string
        }
        Returns: boolean
      }
      create_parent_invitation: {
        Args: {
          p_phone: string
          p_code_hash: string
          p_created_by: string
        }
        Returns: string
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
      request_makeup_booking: {
        Args: { p_note: string; p_slot: string; p_student: string }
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
      booking_status:
        | "pending"
        | "approved"
        | "rejected"
        | "completed"
        | "cancelled"
        | "no_show"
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
      ],
      booking_status: [
        "pending",
        "approved",
        "rejected",
        "completed",
        "cancelled",
        "no_show",
      ],
      slot_status: ["open", "closed", "cancelled"],
    },
  },
} as const
