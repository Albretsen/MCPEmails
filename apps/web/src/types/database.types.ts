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
    PostgrestVersion: "14.5"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      a2a_reply_handoffs: {
        Row: {
          agent: string
          created_at: string
          expires_at: string
          id: string
          inbox_id: string
          reference: string | null
          request_hash: string | null
          source_hash: string
          source_id: string
          state: string
          token_hash: string
          updated_at: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          agent: string
          created_at?: string
          expires_at?: string
          id?: string
          inbox_id: string
          reference?: string | null
          request_hash?: string | null
          source_hash: string
          source_id: string
          state?: string
          token_hash: string
          updated_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          agent?: string
          created_at?: string
          expires_at?: string
          id?: string
          inbox_id?: string
          reference?: string | null
          request_hash?: string | null
          source_hash?: string
          source_id?: string
          state?: string
          token_hash?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "a2a_reply_handoffs_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "a2a_reply_handoffs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "a2a_reply_handoffs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "a2a_reply_handoffs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      account_erasure_notices: {
        Row: {
          attempts: number
          claimed_at: string | null
          deleted_at: string
          email: string | null
          erased_at: string
          id: number
          last_error: string | null
          locale: string | null
          sent_at: string | null
          source: string
          status: string
          stripe_customer_ids: string[]
          stripe_outcome: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string | null
          deleted_at: string
          email?: string | null
          erased_at?: string
          id?: never
          last_error?: string | null
          locale?: string | null
          sent_at?: string | null
          source: string
          status?: string
          stripe_customer_ids?: string[]
          stripe_outcome?: string | null
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          deleted_at?: string
          email?: string | null
          erased_at?: string
          id?: never
          last_error?: string | null
          locale?: string | null
          sent_at?: string | null
          source?: string
          status?: string
          stripe_customer_ids?: string[]
          stripe_outcome?: string | null
        }
        Relationships: []
      }
      account_link_resets: {
        Row: {
          created_at: string
          email: string
          id: string
          keys_revoked: number
          notified_at: string | null
          provider: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          keys_revoked?: number
          notified_at?: string | null
          provider: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          keys_revoked?: number
          notified_at?: string | null
          provider?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_link_resets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      action_usage: {
        Row: {
          billable: boolean
          created_at: string
          id: string
          meter_version: number
          occurred_at: string
          quantity: number
          tool_name: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          billable: boolean
          created_at?: string
          id?: string
          meter_version?: number
          occurred_at?: string
          quantity?: number
          tool_name: string
          workspace_id: string
        }
        Update: {
          billable?: boolean
          created_at?: string
          id?: string
          meter_version?: number
          occurred_at?: string
          quantity?: number
          tool_name?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "action_usage_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "action_usage_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      action_usage_reservations: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          meter_version: number
          tool_name: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          meter_version: number
          tool_name: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          meter_version?: number
          tool_name?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "action_usage_reservations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "action_usage_reservations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      activation_marker_corrections_20261026: {
        Row: {
          corrected_at: string
          new_first_tool_used_at: string | null
          old_first_tool_client: string | null
          old_first_tool_name: string | null
          old_first_tool_path: string | null
          old_first_tool_provider: string | null
          old_first_tool_used_at: string | null
          old_onboarding_stage: string | null
          old_technical_activated_at: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          corrected_at?: string
          new_first_tool_used_at?: string | null
          old_first_tool_client?: string | null
          old_first_tool_name?: string | null
          old_first_tool_path?: string | null
          old_first_tool_provider?: string | null
          old_first_tool_used_at?: string | null
          old_onboarding_stage?: string | null
          old_technical_activated_at?: string | null
          workspace_id: string
        }
        Update: {
          corrected_at?: string
          new_first_tool_used_at?: string | null
          old_first_tool_client?: string | null
          old_first_tool_name?: string | null
          old_first_tool_path?: string | null
          old_first_tool_provider?: string | null
          old_first_tool_used_at?: string | null
          old_onboarding_stage?: string | null
          old_technical_activated_at?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activation_marker_corrections_20261026_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "activation_marker_corrections_20261026_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_log: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_log_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_log_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_log_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "activity_log_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_log_2026_05: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2026_06: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2026_07: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2026_08: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2026_09: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2026_10: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2026_11: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2026_12: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_01: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_02: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_03: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_04: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_05: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_06: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_07: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_08: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_09: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_10: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_11: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      activity_log_2027_12: {
        Row: {
          api_key_id: string | null
          approval_id: string | null
          created_at: string
          duration_ms: number | null
          error_code: string | null
          error_details: Json | null
          id: string
          idempotency_key_digest: string | null
          inbox_context_ms: number | null
          inbox_context_state: string | null
          inbox_id: string | null
          ip_address: unknown
          message_id: string | null
          scheduled_send_id: string | null
          send_id: string | null
          status: string
          tool_name: string
          user_agent: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status: string
          tool_name: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          approval_id?: string | null
          created_at?: string
          duration_ms?: number | null
          error_code?: string | null
          error_details?: Json | null
          id?: string
          idempotency_key_digest?: string | null
          inbox_context_ms?: number | null
          inbox_context_state?: string | null
          inbox_id?: string | null
          ip_address?: unknown
          message_id?: string | null
          scheduled_send_id?: string | null
          send_id?: string | null
          status?: string
          tool_name?: string
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      address_book_connections: {
        Row: {
          api_key_id: string
          grant_revision: string
          id: string
          label: string
          provider: string
          secret: string
          user_id: string
          workspace_id: string
          writes: boolean
        }
        ComputedFields: never
        Insert: {
          api_key_id: string
          grant_revision?: string
          id?: string
          label: string
          provider: string
          secret: string
          user_id: string
          workspace_id: string
          writes?: boolean
        }
        Update: {
          api_key_id?: string
          grant_revision?: string
          id?: string
          label?: string
          provider?: string
          secret?: string
          user_id?: string
          workspace_id?: string
          writes?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "address_book_connections_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "address_book_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "address_book_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_oauth_cap_snapshots: {
        Row: {
          google_reported_users: number
          id: number
          note: string | null
          provider: string
          recorded_at: string
        }
        ComputedFields: never
        Insert: {
          google_reported_users: number
          id?: never
          note?: string | null
          provider: string
          recorded_at?: string
        }
        Update: {
          google_reported_users?: number
          id?: never
          note?: string | null
          provider?: string
          recorded_at?: string
        }
        Relationships: []
      }
      air_chatgpt_steps: {
        Row: {
          arm: string
          revision: number
          seen_at: string
          step: string
          subject_id: string
        }
        ComputedFields: never
        Insert: {
          arm: string
          revision?: number
          seen_at?: string
          step: string
          subject_id: string
        }
        Update: {
          arm?: string
          revision?: number
          seen_at?: string
          step?: string
          subject_id?: string
        }
        Relationships: []
      }
      air_site_exposures: {
        Row: {
          device: string
          landing: string
          seen_at: string
          source: string
          subject_id: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          device: string
          landing: string
          seen_at?: string
          source: string
          subject_id: string
          window_start: string
        }
        Update: {
          device?: string
          landing?: string
          seen_at?: string
          source?: string
          subject_id?: string
          window_start?: string
        }
        Relationships: []
      }
      api_keys: {
        Row: {
          card_build_notified: string | null
          card_listed: boolean | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          directory_grant: string[] | null
          expires_at: string | null
          id: string
          inbox_ids: string[] | null
          key_hash: string
          key_prefix: string
          kind: string | null
          last_used_at: string | null
          name: string
          scopes: string[]
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          card_build_notified?: string | null
          card_listed?: boolean | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          directory_grant?: string[] | null
          expires_at?: string | null
          id?: string
          inbox_ids?: string[] | null
          key_hash: string
          key_prefix: string
          kind?: string | null
          last_used_at?: string | null
          name: string
          scopes?: string[]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          card_build_notified?: string | null
          card_listed?: boolean | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          directory_grant?: string[] | null
          expires_at?: string | null
          id?: string
          inbox_ids?: string[] | null
          key_hash?: string
          key_prefix?: string
          kind?: string | null
          last_used_at?: string | null
          name?: string
          scopes?: string[]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_keys_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "api_keys_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "api_keys_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      app_errors: {
        Row: {
          context: NonNullable<Json>
          created_at: string
          id: string
          message: string
          resolved_at: string | null
          severity: string
          stack: string | null
        }
        ComputedFields: never
        Insert: {
          context?: NonNullable<Json>
          created_at?: string
          id?: string
          message: string
          resolved_at?: string | null
          severity?: string
          stack?: string | null
        }
        Update: {
          context?: NonNullable<Json>
          created_at?: string
          id?: string
          message?: string
          resolved_at?: string | null
          severity?: string
          stack?: string | null
        }
        Relationships: []
      }
      approval_links: {
        Row: {
          approval_id: string
          channel: string
          created_at: string
          expires_at: string
          id: string
          token_hash: string
          used_at: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          approval_id: string
          channel: string
          created_at?: string
          expires_at: string
          id?: string
          token_hash: string
          used_at?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          approval_id?: string
          channel?: string
          created_at?: string
          expires_at?: string
          id?: string
          token_hash?: string
          used_at?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "approval_links_approval_id_fkey"
            columns: ["approval_id"]
            isOneToOne: false
            referencedRelation: "send_approvals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approval_links_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approval_links_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "approval_links_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_usage: {
        Row: {
          cost_micro_usd: number
          created_at: string
          id: string
          input_tokens: number
          model: string
          occurred_at: string
          output_tokens: number
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          cost_micro_usd?: number
          created_at?: string
          id?: string
          input_tokens?: number
          model: string
          occurred_at?: string
          output_tokens?: number
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          cost_micro_usd?: number
          created_at?: string
          id?: string
          input_tokens?: number
          model?: string
          occurred_at?: string
          output_tokens?: number
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_usage_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_usage_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "assistant_usage_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_usage_reservations: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_usage_reservations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assistant_usage_reservations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "assistant_usage_reservations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      attachment_uploads: {
        Row: {
          api_key_id: string | null
          consumed_at: string | null
          created_at: string
          declared_size_bytes: number | null
          expires_at: string
          filename: string
          id: string
          inbox_id: string | null
          mime_type: string
          storage_path: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          consumed_at?: string | null
          created_at?: string
          declared_size_bytes?: number | null
          expires_at?: string
          filename: string
          id: string
          inbox_id?: string | null
          mime_type: string
          storage_path: string
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          consumed_at?: string | null
          created_at?: string
          declared_size_bytes?: number | null
          expires_at?: string
          filename?: string
          id?: string
          inbox_id?: string | null
          mime_type?: string
          storage_path?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attachment_uploads_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attachment_uploads_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attachment_uploads_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "attachment_uploads_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      attachment_usage_events: {
        Row: {
          event: string
          id: number
          occurred_at: string
          reason: string | null
          size_bytes: number | null
          source: string
          tool: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          event: string
          id?: never
          occurred_at?: string
          reason?: string | null
          size_bytes?: number | null
          source: string
          tool?: string | null
          workspace_id?: string | null
        }
        Update: {
          event?: string
          id?: never
          occurred_at?: string
          reason?: string | null
          size_bytes?: number | null
          source?: string
          tool?: string | null
          workspace_id?: string | null
        }
        Relationships: []
      }
      auth_hook_switches: {
        Row: {
          enabled: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      auth_logs: {
        Row: {
          created_at: string
          event_type: string
          id: string
          ip_address: unknown
          metadata: Json | null
          provider: string | null
          user_agent: string | null
          user_id: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_type: string
          id?: string
          ip_address?: unknown
          metadata?: Json | null
          provider?: string | null
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string | null
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: string
          ip_address?: unknown
          metadata?: Json | null
          provider?: string | null
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "auth_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auth_logs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "auth_logs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_email_sends: {
        Row: {
          attempts: number
          cancel_reason: string | null
          cancelled_at: string | null
          category: string | null
          claimed_at: string | null
          created_at: string
          id: number
          last_error: string | null
          payload: NonNullable<Json>
          period_start: string | null
          recipient: string
          recovered_by: string | null
          resend_id: string | null
          scope_key: string
          send_after: string
          sent_at: string | null
          stripe_customer_id: string | null
          template: string
          updated_at: string
          user_id: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          cancel_reason?: string | null
          cancelled_at?: string | null
          category?: never
          claimed_at?: string | null
          created_at?: string
          id?: never
          last_error?: string | null
          payload?: NonNullable<Json>
          period_start?: string | null
          recipient: string
          recovered_by?: string | null
          resend_id?: string | null
          scope_key: string
          send_after: string
          sent_at?: string | null
          stripe_customer_id?: string | null
          template: string
          updated_at?: string
          user_id?: string | null
          workspace_id?: string | null
        }
        Update: {
          attempts?: number
          cancel_reason?: string | null
          cancelled_at?: string | null
          category?: never
          claimed_at?: string | null
          created_at?: string
          id?: never
          last_error?: string | null
          payload?: NonNullable<Json>
          period_start?: string | null
          recipient?: string
          recovered_by?: string | null
          resend_id?: string | null
          scope_key?: string
          send_after?: string
          sent_at?: string | null
          stripe_customer_id?: string | null
          template?: string
          updated_at?: string
          user_id?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "billing_email_sends_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_email_sends_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "billing_email_sends_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_invoice_recipients: {
        Row: {
          emails: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          emails?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          emails?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      bulk_plans: {
        Row: {
          action: string
          affected_count: number | null
          api_key_id: string | null
          cancelled_at: string | null
          cancelled_by_api_key_id: string | null
          created_at: string
          error_code: string | null
          executed_at: string | null
          executed_by_api_key_id: string | null
          expires_at: string
          id: string
          inbox_id: string
          match_count: number
          operation: string
          permanent: boolean
          scope: NonNullable<Json>
          scope_encrypted: boolean
          scope_kind: string
          status: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          affected_count?: number | null
          api_key_id?: string | null
          cancelled_at?: string | null
          cancelled_by_api_key_id?: string | null
          created_at?: string
          error_code?: string | null
          executed_at?: string | null
          executed_by_api_key_id?: string | null
          expires_at: string
          id?: string
          inbox_id: string
          match_count: number
          operation: string
          permanent?: boolean
          scope: NonNullable<Json>
          scope_encrypted?: boolean
          scope_kind: string
          status?: string
          workspace_id: string
        }
        Update: {
          action?: string
          affected_count?: number | null
          api_key_id?: string | null
          cancelled_at?: string | null
          cancelled_by_api_key_id?: string | null
          created_at?: string
          error_code?: string | null
          executed_at?: string | null
          executed_by_api_key_id?: string | null
          expires_at?: string
          id?: string
          inbox_id?: string
          match_count?: number
          operation?: string
          permanent?: boolean
          scope?: NonNullable<Json>
          scope_encrypted?: boolean
          scope_kind?: string
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_plans_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_plans_cancelled_by_api_key_id_fkey"
            columns: ["cancelled_by_api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_plans_executed_by_api_key_id_fkey"
            columns: ["executed_by_api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_plans_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_plans_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "bulk_plans_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_runs: {
        Row: {
          api_key_id: string | null
          cancel_requested_at: string | null
          completed_at: string | null
          created_at: string
          error_code: string | null
          failed: number
          id: string
          inbox_id: string
          operation: string
          processed: number
          status: string
          succeeded: number
          total: number
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          cancel_requested_at?: string | null
          completed_at?: string | null
          created_at?: string
          error_code?: string | null
          failed?: number
          id?: string
          inbox_id: string
          operation: string
          processed?: number
          status?: string
          succeeded?: number
          total: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          cancel_requested_at?: string | null
          completed_at?: string | null
          created_at?: string
          error_code?: string | null
          failed?: number
          id?: string
          inbox_id?: string
          operation?: string
          processed?: number
          status?: string
          succeeded?: number
          total?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_runs_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_runs_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bulk_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "bulk_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      business_founder_places: {
        Row: {
          created_at: string
          interval: string
          owner_id: string
          stripe_subscription_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          interval: string
          owner_id: string
          stripe_subscription_id: string
        }
        Update: {
          created_at?: string
          interval?: string
          owner_id?: string
          stripe_subscription_id?: string
        }
        Relationships: []
      }
      business_watch: {
        Row: {
          checked_at: string
          day: string
          delivered_at: string | null
          message: string | null
          signals: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          day: string
          delivered_at?: string | null
          message?: string | null
          signals: NonNullable<Json>
        }
        Update: {
          checked_at?: string
          day?: string
          delivered_at?: string | null
          message?: string | null
          signals?: NonNullable<Json>
        }
        Relationships: []
      }
      calendar_connections: {
        Row: {
          account: string
          api_key_id: string
          calendar_grants: NonNullable<Json>
          can_write: boolean
          grant_revision: string
          id: string
          provider: string
          secret: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          account: string
          api_key_id: string
          calendar_grants?: NonNullable<Json>
          can_write?: boolean
          grant_revision?: string
          id?: string
          provider: string
          secret: string
          user_id: string
          workspace_id: string
        }
        Update: {
          account?: string
          api_key_id?: string
          calendar_grants?: NonNullable<Json>
          can_write?: boolean
          grant_revision?: string
          id?: string
          provider?: string
          secret?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_connections_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "calendar_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_reviews: {
        Row: {
          approved: boolean
          connection_id: string
          expires_at: string
          id: string
          payload: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          connection_id: string
          expires_at?: string
          id?: string
          payload: string
        }
        Update: {
          approved?: boolean
          connection_id?: string
          expires_at?: string
          id?: string
          payload?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_reviews_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "calendar_connections"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_rollout: {
        Row: {
          calendar_providers: string[]
          contact_imports: boolean
          contact_providers: string[]
          contact_writes: boolean
          enabled: boolean
          google_open: boolean
          google_workspace_ids: string[]
          id: boolean
          workspace_ids: string[] | null
          writes: boolean
        }
        ComputedFields: never
        Insert: {
          calendar_providers?: string[]
          contact_imports?: boolean
          contact_providers?: string[]
          contact_writes?: boolean
          enabled?: boolean
          google_open?: boolean
          google_workspace_ids?: string[]
          id?: boolean
          workspace_ids?: string[] | null
          writes?: boolean
        }
        Update: {
          calendar_providers?: string[]
          contact_imports?: boolean
          contact_providers?: string[]
          contact_writes?: boolean
          enabled?: boolean
          google_open?: boolean
          google_workspace_ids?: string[]
          id?: boolean
          workspace_ids?: string[] | null
          writes?: boolean
        }
        Relationships: []
      }
      cancellation_feedback: {
        Row: {
          created_at: string
          detail: string | null
          id: string
          period_end: string | null
          reason: string
          source: string
          stripe_customer_id: string | null
          subscription_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          id?: string
          period_end?: string | null
          reason: string
          source: string
          stripe_customer_id?: string | null
          subscription_id: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: string
          period_end?: string | null
          reason?: string
          source?: string
          stripe_customer_id?: string | null
          subscription_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cancellation_feedback_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      checkout_cancel_feedback: {
        Row: {
          created_at: string
          detail: string | null
          id: string
          reason: string
          target: string | null
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          id?: string
          reason: string
          target?: string | null
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          detail?: string | null
          id?: string
          reason?: string
          target?: string | null
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_cancel_feedback_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checkout_cancel_feedback_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "checkout_cancel_feedback_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      checkout_links: {
        Row: {
          billing_interval: string
          blocked_tool: string | null
          client_label: string
          completed_at: string | null
          created_at: string
          expires_at: string
          first_opened_at: string | null
          id: string
          open_count: number
          owner_user_id: string
          plan_id: string
          stripe_session_expires_at: string | null
          stripe_session_id: string | null
          token_hash: string
          variant: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          billing_interval?: string
          blocked_tool?: string | null
          client_label?: string
          completed_at?: string | null
          created_at?: string
          expires_at: string
          first_opened_at?: string | null
          id: string
          open_count?: number
          owner_user_id: string
          plan_id?: string
          stripe_session_expires_at?: string | null
          stripe_session_id?: string | null
          token_hash: string
          variant?: string
          workspace_id: string
        }
        Update: {
          billing_interval?: string
          blocked_tool?: string | null
          client_label?: string
          completed_at?: string | null
          created_at?: string
          expires_at?: string
          first_opened_at?: string | null
          id?: string
          open_count?: number
          owner_user_id?: string
          plan_id?: string
          stripe_session_expires_at?: string | null
          stripe_session_id?: string | null
          token_hash?: string
          variant?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_links_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "checkout_links_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_events: {
        Row: {
          browser: string | null
          created_at: string
          detail: NonNullable<Json>
          id: number
          kind: string
          path: string
          signed_in: boolean
        }
        ComputedFields: never
        Insert: {
          browser?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: never
          kind: string
          path: string
          signed_in?: boolean
        }
        Update: {
          browser?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: never
          kind?: string
          path?: string
          signed_in?: boolean
        }
        Relationships: []
      }
      cloud_storage_connections: {
        Row: {
          account_email: string | null
          created_at: string
          id: string
          last_error: string | null
          last_used_at: string | null
          oauth_access_token: string
          oauth_refresh_token: string
          oauth_scope: string | null
          oauth_token_expires_at: string | null
          provider: string
          status: string
          updated_at: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          account_email?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          last_used_at?: string | null
          oauth_access_token: string
          oauth_refresh_token: string
          oauth_scope?: string | null
          oauth_token_expires_at?: string | null
          provider: string
          status?: string
          updated_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          account_email?: string | null
          created_at?: string
          id?: string
          last_error?: string | null
          last_used_at?: string | null
          oauth_access_token?: string
          oauth_refresh_token?: string
          oauth_scope?: string | null
          oauth_token_expires_at?: string | null
          provider?: string
          status?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cloud_storage_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "cloud_storage_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      connection_breaks: {
        Row: {
          inbox_id: string
          notified_at: string | null
          started_at: string
        }
        ComputedFields: never
        Insert: {
          inbox_id: string
          notified_at?: string | null
          started_at?: string
        }
        Update: {
          inbox_id?: string
          notified_at?: string | null
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "connection_breaks_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: true
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_reviews: {
        Row: {
          approved: boolean
          connection_id: string
          expires_at: string
          id: string
          payload: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          connection_id: string
          expires_at?: string
          id?: string
          payload: string
        }
        Update: {
          approved?: boolean
          connection_id?: string
          expires_at?: string
          id?: string
          payload?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_reviews_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "address_book_connections"
            referencedColumns: ["id"]
          },
        ]
      }
      deleted_account_tally: {
        Row: {
          deleted_at: string
          ever_paid: boolean
          id: number
          plan_at_deletion: string | null
          purged_at: string
          signed_up_at: string
          was_internal: boolean
        }
        ComputedFields: never
        Insert: {
          deleted_at: string
          ever_paid: boolean
          id?: never
          plan_at_deletion?: string | null
          purged_at?: string
          signed_up_at: string
          was_internal: boolean
        }
        Update: {
          deleted_at?: string
          ever_paid?: boolean
          id?: never
          plan_at_deletion?: string | null
          purged_at?: string
          signed_up_at?: string
          was_internal?: boolean
        }
        Relationships: []
      }
      download_links: {
        Row: {
          api_key_id: string
          attachment_index: number | null
          content_id: string | null
          created_at: string
          expires_at: string
          id: string
          inbox_id: string
          message_id: string
          sha_prefix: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id: string
          attachment_index?: number | null
          content_id?: string | null
          created_at?: string
          expires_at: string
          id: string
          inbox_id: string
          message_id: string
          sha_prefix: string
          workspace_id: string
        }
        Update: {
          api_key_id?: string
          attachment_index?: number | null
          content_id?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          inbox_id?: string
          message_id?: string
          sha_prefix?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "download_links_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "download_links_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "download_links_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "download_links_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      dpa_signatures: {
        Row: {
          created_at: string
          encrypted_record: string
          id: string
          user_id: string
          version: string
        }
        ComputedFields: never
        Insert: {
          created_at: string
          encrypted_record: string
          id: string
          user_id: string
          version: string
        }
        Update: {
          created_at?: string
          encrypted_record?: string
          id?: string
          user_id?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "dpa_signatures_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      draft_card_activity: {
        Row: {
          action: string
          api_key_id: string
          bcc_count: number | null
          cc_count: number | null
          created_at: string
          draft_id: string
          fields: string[]
          id: string
          inbox_id: string
          line_id: string | null
          occurred_at: string
          reported_at: string | null
          revision: number | null
          to_count: number | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          api_key_id: string
          bcc_count?: number | null
          cc_count?: number | null
          created_at?: string
          draft_id: string
          fields?: string[]
          id?: string
          inbox_id: string
          line_id?: string | null
          occurred_at: string
          reported_at?: string | null
          revision?: number | null
          to_count?: number | null
          workspace_id: string
        }
        Update: {
          action?: string
          api_key_id?: string
          bcc_count?: number | null
          cc_count?: number | null
          created_at?: string
          draft_id?: string
          fields?: string[]
          id?: string
          inbox_id?: string
          line_id?: string | null
          occurred_at?: string
          reported_at?: string | null
          revision?: number | null
          to_count?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "draft_card_activity_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "draft_card_activity_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "draft_card_activity_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "draft_card_activity_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      draft_events: {
        Row: {
          api_key_id: string | null
          card_offered: boolean | null
          event: string
          id: string
          inbox_id: string | null
          line_id: string | null
          occurred_at: string
          source: string
          via_card: boolean
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          card_offered?: boolean | null
          event: string
          id?: string
          inbox_id?: string | null
          line_id?: string | null
          occurred_at?: string
          source?: string
          via_card?: boolean
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          card_offered?: boolean | null
          event?: string
          id?: string
          inbox_id?: string | null
          line_id?: string | null
          occurred_at?: string
          source?: string
          via_card?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "draft_events_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "draft_events_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "draft_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "draft_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      draft_lineage: {
        Row: {
          closed_at: string | null
          closed_reason: string | null
          created_at: string
          draft_id: string
          id: string
          inbox_id: string
          line_id: string
          revision: number
          workspace_id: string
          written_at: string
          written_by: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closed_reason?: string | null
          created_at?: string
          draft_id: string
          id?: string
          inbox_id: string
          line_id: string
          revision: number
          workspace_id: string
          written_at?: string
          written_by: string
        }
        Update: {
          closed_at?: string | null
          closed_reason?: string | null
          created_at?: string
          draft_id?: string
          id?: string
          inbox_id?: string
          line_id?: string
          revision?: number
          workspace_id?: string
          written_at?: string
          written_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "draft_lineage_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "draft_lineage_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "draft_lineage_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      experiment_assignments: {
        Row: {
          experiment_key: string
          first_assigned_at: string
          subject_id: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          experiment_key: string
          first_assigned_at?: string
          subject_id: string
          variant_id: string
        }
        Update: {
          experiment_key?: string
          first_assigned_at?: string
          subject_id?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "experiment_assignments_experiment_key_fkey"
            columns: ["experiment_key"]
            isOneToOne: false
            referencedRelation: "experiments"
            referencedColumns: ["key"]
          },
        ]
      }
      experiment_subjects: {
        Row: {
          linked_at: string
          subject_id: string
          user_id: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          linked_at?: string
          subject_id: string
          user_id?: string | null
          workspace_id?: string | null
        }
        Update: {
          linked_at?: string
          subject_id?: string
          user_id?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "experiment_subjects_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "experiment_subjects_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      experiments: {
        Row: {
          concluded_at: string | null
          created_at: string
          description: string | null
          key: string
          name: string
          retention_goal: string
          retention_window_days: number
          started_at: string | null
          status: string
          updated_at: string
          variants: NonNullable<Json>
          winner_variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          concluded_at?: string | null
          created_at?: string
          description?: string | null
          key: string
          name: string
          retention_goal?: string
          retention_window_days?: number
          started_at?: string | null
          status?: string
          updated_at?: string
          variants: NonNullable<Json>
          winner_variant_id?: string | null
        }
        Update: {
          concluded_at?: string | null
          created_at?: string
          description?: string | null
          key?: string
          name?: string
          retention_goal?: string
          retention_window_days?: number
          started_at?: string | null
          status?: string
          updated_at?: string
          variants?: NonNullable<Json>
          winner_variant_id?: string | null
        }
        Relationships: []
      }
      first30_dry_run_log: {
        Row: {
          decision: string
          detail: Json | null
          error: string | null
          first_paid_at: string | null
          id: number
          owner_internal: boolean | null
          reason: string | null
          recipient_matches_owner: boolean | null
          run_at: string
          run_id: string
          subscription_active: boolean | null
          template: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          decision: string
          detail?: Json | null
          error?: string | null
          first_paid_at?: string | null
          id?: never
          owner_internal?: boolean | null
          reason?: string | null
          recipient_matches_owner?: boolean | null
          run_at?: string
          run_id: string
          subscription_active?: boolean | null
          template?: string | null
          workspace_id?: string | null
        }
        Update: {
          decision?: string
          detail?: Json | null
          error?: string | null
          first_paid_at?: string | null
          id?: never
          owner_internal?: boolean | null
          reason?: string | null
          recipient_matches_owner?: boolean | null
          run_at?: string
          run_id?: string
          subscription_active?: boolean | null
          template?: string | null
          workspace_id?: string | null
        }
        Relationships: []
      }
      forward_approval_notices: {
        Row: {
          attempts: number
          claimed_at: string | null
          created_at: string
          deadline: string
          error: string | null
          id: string
          kind: string
          no_approval_rule_id: string | null
          sent_at: string | null
          status: string
          triage_rule_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          deadline: string
          error?: string | null
          id?: string
          kind: string
          no_approval_rule_id?: string | null
          sent_at?: string | null
          status?: string
          triage_rule_id?: string | null
          workspace_id: string
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          deadline?: string
          error?: string | null
          id?: string
          kind?: string
          no_approval_rule_id?: string | null
          sent_at?: string | null
          status?: string
          triage_rule_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "forward_approval_notices_no_approval_rule_id_fkey"
            columns: ["no_approval_rule_id"]
            isOneToOne: false
            referencedRelation: "no_approval_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forward_approval_notices_triage_rule_id_fkey"
            columns: ["triage_rule_id"]
            isOneToOne: false
            referencedRelation: "triage_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forward_approval_notices_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "forward_approval_notices_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      google_early_access: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          id: string
          product: string
          requested_at: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          id?: string
          product: string
          requested_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          id?: string
          product?: string
          requested_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_early_access_workspace_id_user_id_fkey"
            columns: ["workspace_id", "user_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
        ]
      }
      growth_activity_daily: {
        Row: {
          calls: number
          day: string
          errors: number
          first_success_at: string | null
          first_success_starts: boolean | null
          last_call_at: string
          last_success_at: string | null
          last_value_success_at: string | null
          rate_limited: number
          session_starts: number
          successes: number
          value_successes: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          calls: number
          day: string
          errors: number
          first_success_at?: string | null
          first_success_starts?: boolean | null
          last_call_at: string
          last_success_at?: string | null
          last_value_success_at?: string | null
          rate_limited: number
          session_starts: number
          successes: number
          value_successes: number
          workspace_id: string
        }
        Update: {
          calls?: number
          day?: string
          errors?: number
          first_success_at?: string | null
          first_success_starts?: boolean | null
          last_call_at?: string
          last_success_at?: string | null
          last_value_success_at?: string | null
          rate_limited?: number
          session_starts?: number
          successes?: number
          value_successes?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "growth_activity_daily_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "growth_activity_daily_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      growth_milestone_unlocks: {
        Row: {
          day: string
          id: string
          note: string
          recorded_at: string
        }
        ComputedFields: never
        Insert: {
          day: string
          id: string
          note: string
          recorded_at?: string
        }
        Update: {
          day?: string
          id?: string
          note?: string
          recorded_at?: string
        }
        Relationships: []
      }
      growth_projection_days: {
        Row: {
          cash_usd: number
          day: string
          live: Json | null
          mrr_usd: number
          paying: number
          taken_at: string
        }
        ComputedFields: never
        Insert: {
          cash_usd: number
          day: string
          live?: Json | null
          mrr_usd: number
          paying: number
          taken_at?: string
        }
        Update: {
          cash_usd?: number
          day?: string
          live?: Json | null
          mrr_usd?: number
          paying?: number
          taken_at?: string
        }
        Relationships: []
      }
      growth_projections: {
        Row: {
          made_at: string
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          made_at: string
          payload: NonNullable<Json>
        }
        Update: {
          made_at?: string
          payload?: NonNullable<Json>
        }
        Relationships: []
      }
      growth_tool_daily: {
        Row: {
          calls: number
          day: string
          error_code: string | null
          status: string
          tool_name: string
        }
        ComputedFields: never
        Insert: {
          calls: number
          day: string
          error_code?: string | null
          status: string
          tool_name: string
        }
        Update: {
          calls?: number
          day?: string
          error_code?: string | null
          status?: string
          tool_name?: string
        }
        Relationships: []
      }
      help_article_feedback: {
        Row: {
          article_id: string
          created_at: string
          helpful: boolean
          id: string
          locale: string
          updated_at: string
          user_id: string | null
          voter_key: string
        }
        ComputedFields: never
        Insert: {
          article_id: string
          created_at?: string
          helpful: boolean
          id?: string
          locale: string
          updated_at?: string
          user_id?: string | null
          voter_key: string
        }
        Update: {
          article_id?: string
          created_at?: string
          helpful?: boolean
          id?: string
          locale?: string
          updated_at?: string
          user_id?: string | null
          voter_key?: string
        }
        Relationships: []
      }
      imap_connection_leases: {
        Row: {
          acquired_at: string
          expires_at: string
          id: string
          mailbox_key: string
        }
        ComputedFields: never
        Insert: {
          acquired_at?: string
          expires_at: string
          id?: string
          mailbox_key: string
        }
        Update: {
          acquired_at?: string
          expires_at?: string
          id?: string
          mailbox_key?: string
        }
        Relationships: []
      }
      imap_mailbox_cap_overrides: {
        Row: {
          cap: number
          expires_at: string
          mailbox_key: string
        }
        ComputedFields: never
        Insert: {
          cap: number
          expires_at: string
          mailbox_key: string
        }
        Update: {
          cap?: number
          expires_at?: string
          mailbox_key?: string
        }
        Relationships: []
      }
      inbox_access: {
        Row: {
          access: string
          created_at: string
          granted_by: string | null
          inbox_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          access: string
          created_at?: string
          granted_by?: string | null
          inbox_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          access?: string
          created_at?: string
          granted_by?: string | null
          inbox_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbox_access_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_access_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_access_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      inbox_alert_sends: {
        Row: {
          arm: string
          attempts: number
          break_started_at: string
          close_reason: string | null
          closed_at: string | null
          created_at: string
          detail: string | null
          id: number
          inbox_id: string
          phase: number
          provider: string
          provider_message_id: string | null
          sent_at: string | null
          status: string
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          arm: string
          attempts?: number
          break_started_at: string
          close_reason?: string | null
          closed_at?: string | null
          created_at?: string
          detail?: string | null
          id?: never
          inbox_id: string
          phase: number
          provider: string
          provider_message_id?: string | null
          sent_at?: string | null
          status: string
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          arm?: string
          attempts?: number
          break_started_at?: string
          close_reason?: string | null
          closed_at?: string | null
          created_at?: string
          detail?: string | null
          id?: never
          inbox_id?: string
          phase?: number
          provider?: string
          provider_message_id?: string | null
          sent_at?: string | null
          status?: string
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbox_alert_sends_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_alert_sends_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_alert_sends_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "inbox_alert_sends_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inbox_autofill_lookups: {
        Row: {
          created_at: string
          domain: string
          id: number
          imap_host: string | null
          kind: string | null
          smtp_host: string | null
          source: string
          surface: string
          took_ms: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          domain: string
          id?: never
          imap_host?: string | null
          kind?: string | null
          smtp_host?: string | null
          source: string
          surface: string
          took_ms?: number | null
          user_id: string
        }
        Update: {
          created_at?: string
          domain?: string
          id?: never
          imap_host?: string | null
          kind?: string | null
          smtp_host?: string | null
          source?: string
          surface?: string
          took_ms?: number | null
          user_id?: string
        }
        Relationships: []
      }
      inbox_grandfather_revocations_20260901: {
        Row: {
          distinct_addresses_ever: number
          entitlement_kind: string
          had_multiple_before: boolean
          live_inboxes: number
          revoked_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          distinct_addresses_ever: number
          entitlement_kind: string
          had_multiple_before: boolean
          live_inboxes: number
          revoked_at?: string
          user_id: string
        }
        Update: {
          distinct_addresses_ever?: number
          entitlement_kind?: string
          had_multiple_before?: boolean
          live_inboxes?: number
          revoked_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbox_grandfather_revocations_20260901_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      inbox_memory: {
        Row: {
          finished_at: string | null
          inbox_id: string
          review_id: string | null
          reviewed_through: string | null
          shortcuts: NonNullable<Json>
          started_at: string | null
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          finished_at?: string | null
          inbox_id: string
          review_id?: string | null
          reviewed_through?: string | null
          shortcuts?: NonNullable<Json>
          started_at?: string | null
          user_id: string
          workspace_id: string
        }
        Update: {
          finished_at?: string | null
          inbox_id?: string
          review_id?: string | null
          reviewed_through?: string | null
          shortcuts?: NonNullable<Json>
          started_at?: string | null
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbox_memory_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_memory_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_memory_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "inbox_memory_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inbox_reviews: {
        Row: {
          attempted_at: string | null
          claim: string | null
          encrypted_review: string | null
          inbox_id: string | null
          published_at: string | null
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string | null
          claim?: string | null
          encrypted_review?: string | null
          inbox_id?: string | null
          published_at?: string | null
          user_id: string
          workspace_id: string
        }
        Update: {
          attempted_at?: string | null
          claim?: string | null
          encrypted_review?: string | null
          inbox_id?: string | null
          published_at?: string | null
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbox_reviews_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_reviews_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "inbox_reviews_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inbox_send_brakes: {
        Row: {
          fanout_content_hash: string | null
          fanout_hold_until: string | null
          inbox_id: string
          refusal_pause_until: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          fanout_content_hash?: string | null
          fanout_hold_until?: string | null
          inbox_id: string
          refusal_pause_until?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          fanout_content_hash?: string | null
          fanout_hold_until?: string | null
          inbox_id?: string
          refusal_pause_until?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbox_send_brakes_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: true
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_send_brakes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "inbox_send_brakes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inbox_sender_aliases: {
        Row: {
          code_attempts: number
          code_expires_at: string | null
          code_hash: string | null
          code_sent_at: string | null
          created_at: string
          created_by: string | null
          display_name: string | null
          email_address: string
          id: string
          inbox_id: string
          updated_at: string
          verified_at: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          code_attempts?: number
          code_expires_at?: string | null
          code_hash?: string | null
          code_sent_at?: string | null
          created_at?: string
          created_by?: string | null
          display_name?: string | null
          email_address: string
          id?: string
          inbox_id: string
          updated_at?: string
          verified_at?: string | null
          workspace_id: string
        }
        Update: {
          code_attempts?: number
          code_expires_at?: string | null
          code_hash?: string | null
          code_sent_at?: string | null
          created_at?: string
          created_by?: string | null
          display_name?: string | null
          email_address?: string
          id?: string
          inbox_id?: string
          updated_at?: string
          verified_at?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbox_sender_aliases_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_sender_aliases_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_sender_aliases_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "inbox_sender_aliases_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inbox_settings_events: {
        Row: {
          event: string
          id: number
          occurred_at: string
          outcome: string
          setting: string | null
          user_id: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          event: string
          id?: never
          occurred_at?: string
          outcome?: string
          setting?: string | null
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          event?: string
          id?: never
          occurred_at?: string
          outcome?: string
          setting?: string | null
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbox_settings_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_settings_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "inbox_settings_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inbox_watch_state: {
        Row: {
          backoff_until: string | null
          created_at: string
          failure_count: number
          folders: NonNullable<Json>
          inbox_id: string
          last_changed_at: string | null
          last_checked_at: string | null
          last_error_code: string | null
          last_notified_at: string | null
          lease_id: string | null
          leased_until: string | null
          next_check_at: string
        }
        ComputedFields: never
        Insert: {
          backoff_until?: string | null
          created_at?: string
          failure_count?: number
          folders?: NonNullable<Json>
          inbox_id: string
          last_changed_at?: string | null
          last_checked_at?: string | null
          last_error_code?: string | null
          last_notified_at?: string | null
          lease_id?: string | null
          leased_until?: string | null
          next_check_at?: string
        }
        Update: {
          backoff_until?: string | null
          created_at?: string
          failure_count?: number
          folders?: NonNullable<Json>
          inbox_id?: string
          last_changed_at?: string | null
          last_checked_at?: string | null
          last_error_code?: string | null
          last_notified_at?: string | null
          lease_id?: string | null
          leased_until?: string | null
          next_check_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbox_watch_state_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: true
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
        ]
      }
      inboxes: {
        Row: {
          ai_instructions: string | null
          ai_instructions_updated_at: string | null
          bulk_review_mode: string
          created_at: string
          deleted_at: string | null
          display_name: string | null
          draft_editor_hidden: boolean
          email_address: string
          everyone_access: string | null
          folder_overrides: Json | null
          id: string
          imap_host: string | null
          imap_password: string | null
          imap_port: number | null
          imap_security: string
          imap_tls: boolean
          imap_username: string | null
          last_error: string | null
          last_sync_at: string | null
          oauth_access_token: string | null
          oauth_refresh_lock_until: string | null
          oauth_refresh_token: string | null
          oauth_scope: string | null
          oauth_token_expires_at: string | null
          owner_user_id: string | null
          parked_at: string | null
          parked_reason: string | null
          provider: string
          relay_mode: string
          send_approval_required: boolean
          send_review_mode: string
          service: string | null
          signature_embed_images: boolean
          signature_enabled: boolean
          signature_html: string | null
          signature_reply_mode: string
          signature_source: string | null
          signature_text: string | null
          signature_updated_at: string | null
          smtp_host: string | null
          smtp_port: number | null
          smtp_security: string
          smtp_tls: boolean
          status: string
          updated_at: string
          visibility: string
          workspace_id: string
          workspace_instructions_opt_in: boolean
        }
        ComputedFields: never
        Insert: {
          ai_instructions?: string | null
          ai_instructions_updated_at?: string | null
          bulk_review_mode?: string
          created_at?: string
          deleted_at?: string | null
          display_name?: string | null
          draft_editor_hidden?: boolean
          email_address: string
          everyone_access?: string | null
          folder_overrides?: Json | null
          id?: string
          imap_host?: string | null
          imap_password?: string | null
          imap_port?: number | null
          imap_security?: string
          imap_tls?: boolean
          imap_username?: string | null
          last_error?: string | null
          last_sync_at?: string | null
          oauth_access_token?: string | null
          oauth_refresh_lock_until?: string | null
          oauth_refresh_token?: string | null
          oauth_scope?: string | null
          oauth_token_expires_at?: string | null
          owner_user_id?: string | null
          parked_at?: string | null
          parked_reason?: string | null
          provider: string
          relay_mode?: string
          send_approval_required?: boolean
          send_review_mode?: string
          service?: string | null
          signature_embed_images?: boolean
          signature_enabled?: boolean
          signature_html?: string | null
          signature_reply_mode?: string
          signature_source?: string | null
          signature_text?: string | null
          signature_updated_at?: string | null
          smtp_host?: string | null
          smtp_port?: number | null
          smtp_security?: string
          smtp_tls?: boolean
          status?: string
          updated_at?: string
          visibility?: string
          workspace_id: string
          workspace_instructions_opt_in?: boolean
        }
        Update: {
          ai_instructions?: string | null
          ai_instructions_updated_at?: string | null
          bulk_review_mode?: string
          created_at?: string
          deleted_at?: string | null
          display_name?: string | null
          draft_editor_hidden?: boolean
          email_address?: string
          everyone_access?: string | null
          folder_overrides?: Json | null
          id?: string
          imap_host?: string | null
          imap_password?: string | null
          imap_port?: number | null
          imap_security?: string
          imap_tls?: boolean
          imap_username?: string | null
          last_error?: string | null
          last_sync_at?: string | null
          oauth_access_token?: string | null
          oauth_refresh_lock_until?: string | null
          oauth_refresh_token?: string | null
          oauth_scope?: string | null
          oauth_token_expires_at?: string | null
          owner_user_id?: string | null
          parked_at?: string | null
          parked_reason?: string | null
          provider?: string
          relay_mode?: string
          send_approval_required?: boolean
          send_review_mode?: string
          service?: string | null
          signature_embed_images?: boolean
          signature_enabled?: boolean
          signature_html?: string | null
          signature_reply_mode?: string
          signature_source?: string | null
          signature_text?: string | null
          signature_updated_at?: string | null
          smtp_host?: string | null
          smtp_port?: number | null
          smtp_security?: string
          smtp_tls?: boolean
          status?: string
          updated_at?: string
          visibility?: string
          workspace_id?: string
          workspace_instructions_opt_in?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "inboxes_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inboxes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "inboxes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      internal_accounts: {
        Row: {
          added_at: string
          email: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          email: string
          note?: string | null
        }
        Update: {
          added_at?: string
          email?: string
          note?: string | null
        }
        Relationships: []
      }
      invoice_collectors: {
        Row: {
          checkpoint: string | null
          config: string
          config_version: string
          enabled: boolean
          error_code: string | null
          job: string | null
          last_scan: string | null
          lease_until: string
          next_run: string | null
          revision: string
          summary_month: string | null
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          checkpoint?: string | null
          config: string
          config_version?: string
          enabled?: boolean
          error_code?: string | null
          job?: string | null
          last_scan?: string | null
          lease_until?: string
          next_run?: string | null
          revision?: string
          summary_month?: string | null
          user_id: string
          workspace_id: string
        }
        Update: {
          checkpoint?: string | null
          config?: string
          config_version?: string
          enabled?: boolean
          error_code?: string | null
          job?: string | null
          last_scan?: string | null
          lease_until?: string
          next_run?: string | null
          revision?: string
          summary_month?: string | null
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_collectors_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "invoice_collectors_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_copy_sends: {
        Row: {
          created_at: string
          error: string | null
          invoice_id: string
          recipient_count: number
          resend_id: string | null
          sent_at: string | null
          status: string
          stripe_customer_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          invoice_id: string
          recipient_count?: number
          resend_id?: string | null
          sent_at?: string | null
          status?: string
          stripe_customer_id?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          error?: string | null
          invoice_id?: string
          recipient_count?: number
          resend_id?: string | null
          sent_at?: string | null
          status?: string
          stripe_customer_id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      invoice_documents: {
        Row: {
          auto_revision: string | null
          business_key: string | null
          counted: boolean
          created_at: string
          deliver_after: string | null
          fingerprint: string
          free_preview: boolean
          id: string
          inbox_id: string
          pairing_key: string | null
          payload: string
          reason: string
          source_key: string
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          auto_revision?: string | null
          business_key?: string | null
          counted?: boolean
          created_at?: string
          deliver_after?: string | null
          fingerprint: string
          free_preview?: boolean
          id?: string
          inbox_id: string
          pairing_key?: string | null
          payload: string
          reason: string
          source_key: string
          status: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          auto_revision?: string | null
          business_key?: string | null
          counted?: boolean
          created_at?: string
          deliver_after?: string | null
          fingerprint?: string
          free_preview?: boolean
          id?: string
          inbox_id?: string
          pairing_key?: string | null
          payload?: string
          reason?: string
          source_key?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_documents_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_documents_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "invoice_collectors"
            referencedColumns: ["workspace_id"]
          },
        ]
      }
      invoice_events: {
        Row: {
          created_at: string
          event: string
          id: number
          region: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event: string
          id?: never
          region?: string | null
          workspace_id?: string | null
        }
        Update: {
          created_at?: string
          event?: string
          id?: never
          region?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "invoice_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      lifecycle_email_sends: {
        Row: {
          detail: string | null
          email: string
          finished_at: string | null
          provider_message_id: string | null
          recovered_at: string | null
          recovered_session_id: string | null
          recovered_via_link: boolean | null
          sent_at: string
          status: string
          template: string
          trigger_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          detail?: string | null
          email: string
          finished_at?: string | null
          provider_message_id?: string | null
          recovered_at?: string | null
          recovered_session_id?: string | null
          recovered_via_link?: boolean | null
          sent_at?: string
          status?: string
          template: string
          trigger_key: string
          user_id: string
        }
        Update: {
          detail?: string | null
          email?: string
          finished_at?: string | null
          provider_message_id?: string | null
          recovered_at?: string | null
          recovered_session_id?: string | null
          recovered_via_link?: boolean | null
          sent_at?: string
          status?: string
          template?: string
          trigger_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lifecycle_email_sends_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      mail_relay_candidates: {
        Row: {
          direct_successes: number
          first_rescue_at: string
          host: string
          last_reason: string | null
          last_rescue_at: string
          last_runtime: string | null
          protocol: string
          refused: boolean
          rescues: number
        }
        ComputedFields: never
        Insert: {
          direct_successes?: number
          first_rescue_at?: string
          host: string
          last_reason?: string | null
          last_rescue_at?: string
          last_runtime?: string | null
          protocol: string
          refused?: boolean
          rescues?: number
        }
        Update: {
          direct_successes?: number
          first_rescue_at?: string
          host?: string
          last_reason?: string | null
          last_rescue_at?: string
          last_runtime?: string | null
          protocol?: string
          refused?: boolean
          rescues?: number
        }
        Relationships: []
      }
      mail_relay_hosts: {
        Row: {
          first_learned_at: string
          host: string
          last_learned_at: string
          learned_by: string | null
          protocol: string
          reason: string | null
          source: string
          times_learned: number
        }
        ComputedFields: never
        Insert: {
          first_learned_at?: string
          host: string
          last_learned_at?: string
          learned_by?: string | null
          protocol: string
          reason?: string | null
          source?: string
          times_learned?: number
        }
        Update: {
          first_learned_at?: string
          host?: string
          last_learned_at?: string
          learned_by?: string | null
          protocol?: string
          reason?: string | null
          source?: string
          times_learned?: number
        }
        Relationships: []
      }
      mail_relay_stats: {
        Row: {
          count: number
          host: string
          hour: string
          last_at: string
          last_detail: string | null
          outcome: string
          protocol: string
          route: string
          runtime: string
          total_ms: number
        }
        ComputedFields: never
        Insert: {
          count?: number
          host: string
          hour: string
          last_at?: string
          last_detail?: string | null
          outcome: string
          protocol: string
          route: string
          runtime: string
          total_ms?: number
        }
        Update: {
          count?: number
          host?: string
          hour?: string
          last_at?: string
          last_detail?: string | null
          outcome?: string
          protocol?: string
          route?: string
          runtime?: string
          total_ms?: number
        }
        Relationships: []
      }
      maintenance_cursors: {
        Row: {
          done_at: string | null
          job: string
          next_block: number
          relname: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          done_at?: string | null
          job: string
          next_block?: number
          relname: string
          updated_at?: string
        }
        Update: {
          done_at?: string | null
          job?: string
          next_block?: number
          relname?: string
          updated_at?: string
        }
        Relationships: []
      }
      mcp_client_capabilities: {
        Row: {
          api_key_id: string
          capabilities: NonNullable<Json>
          client_name: string
          client_version: string
          first_seen: string
          id: string
          last_seen: string
          protocol_version: string
          supports_ui: boolean
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id: string
          capabilities?: NonNullable<Json>
          client_name?: string
          client_version?: string
          first_seen?: string
          id?: string
          last_seen?: string
          protocol_version?: string
          supports_ui?: boolean
          workspace_id: string
        }
        Update: {
          api_key_id?: string
          capabilities?: NonNullable<Json>
          client_name?: string
          client_version?: string
          first_seen?: string
          id?: string
          last_seen?: string
          protocol_version?: string
          supports_ui?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mcp_client_capabilities_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mcp_client_capabilities_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "mcp_client_capabilities_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      morning_briefs: {
        Row: {
          claimed_at: string | null
          consecutive_failures: number
          created_at: string
          enabled: boolean
          hour: number
          inbox_id: string | null
          last_error_code: string | null
          last_local_date: string | null
          last_outcome: string | null
          last_run_at: string | null
          last_sent_at: string | null
          lease_token: string | null
          locale: string
          next_due_at: string | null
          paused_at: string | null
          timezone: string
          updated_at: string
          vip_senders: string[]
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          consecutive_failures?: number
          created_at?: string
          enabled?: boolean
          hour?: number
          inbox_id?: string | null
          last_error_code?: string | null
          last_local_date?: string | null
          last_outcome?: string | null
          last_run_at?: string | null
          last_sent_at?: string | null
          lease_token?: string | null
          locale?: string
          next_due_at?: string | null
          paused_at?: string | null
          timezone?: string
          updated_at?: string
          vip_senders?: string[]
          workspace_id: string
        }
        Update: {
          claimed_at?: string | null
          consecutive_failures?: number
          created_at?: string
          enabled?: boolean
          hour?: number
          inbox_id?: string | null
          last_error_code?: string | null
          last_local_date?: string | null
          last_outcome?: string | null
          last_run_at?: string | null
          last_sent_at?: string | null
          lease_token?: string | null
          locale?: string
          next_due_at?: string | null
          paused_at?: string | null
          timezone?: string
          updated_at?: string
          vip_senders?: string[]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "morning_briefs_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "morning_briefs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "morning_briefs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_access: {
        Row: {
          allowed: boolean
          api_key_id: string
          changed_at: string
          changed_by: string | null
          connection_id: string
        }
        ComputedFields: never
        Insert: {
          allowed: boolean
          api_key_id: string
          changed_at?: string
          changed_by?: string | null
          connection_id: string
        }
        Update: {
          allowed?: boolean
          api_key_id?: string
          changed_at?: string
          changed_by?: string | null
          connection_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "newsletter_access_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_access_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_access_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "newsletter_connections"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_connections: {
        Row: {
          account_id: string
          account_name: string
          brand_color: string | null
          business_name: string | null
          can_schedule: boolean
          connected_by: string | null
          created_at: string
          id: string
          logo_url: string | null
          new_apps: boolean
          overview: Json | null
          overview_at: string | null
          platform: string
          platform_can_schedule: boolean | null
          platform_plan: string | null
          postal_address: string | null
          reason: string | null
          revision: string
          secret: string
          status: string
          time_zone: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          account_name: string
          brand_color?: string | null
          business_name?: string | null
          can_schedule?: boolean
          connected_by?: string | null
          created_at?: string
          id?: string
          logo_url?: string | null
          new_apps?: boolean
          overview?: Json | null
          overview_at?: string | null
          platform: string
          platform_can_schedule?: boolean | null
          platform_plan?: string | null
          postal_address?: string | null
          reason?: string | null
          revision?: string
          secret: string
          status?: string
          time_zone?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          account_id?: string
          account_name?: string
          brand_color?: string | null
          business_name?: string | null
          can_schedule?: boolean
          connected_by?: string | null
          created_at?: string
          id?: string
          logo_url?: string | null
          new_apps?: boolean
          overview?: Json | null
          overview_at?: string | null
          platform?: string
          platform_can_schedule?: boolean | null
          platform_plan?: string | null
          postal_address?: string | null
          reason?: string | null
          revision?: string
          secret?: string
          status?: string
          time_zone?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "newsletter_connections_connected_by_fkey"
            columns: ["connected_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "newsletter_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_list_consents: {
        Row: {
          confirmed_at: string
          confirmed_by: string | null
          connection_id: string
          list_id: string
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string
          confirmed_by?: string | null
          connection_id: string
          list_id: string
        }
        Update: {
          confirmed_at?: string
          confirmed_by?: string | null
          connection_id?: string
          list_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "newsletter_list_consents_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_list_consents_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "newsletter_connections"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_practice: {
        Row: {
          account_id: string
          data: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          data?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          account_id?: string
          data?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      newsletter_requests: {
        Row: {
          app_name: string | null
          approved_hash: string | null
          asked: NonNullable<Json>
          asked_by: string | null
          asked_by_key: string | null
          asked_hash: string | null
          asked_notice_at: string | null
          connection_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          dropped_at: string | null
          dropped_notice_at: string | null
          ended_notice_at: string | null
          expires_at: string
          failure: string | null
          id: string
          kind: string
          list_id: string
          list_name: string
          newsletter_id: string | null
          not_found: number
          note: string | null
          part_id: string | null
          part_name: string | null
          payload: string | null
          people: number | null
          reminder_notice_at: string | null
          removed: number
          send_at: string | null
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          app_name?: string | null
          approved_hash?: string | null
          asked?: NonNullable<Json>
          asked_by?: string | null
          asked_by_key?: string | null
          asked_hash?: string | null
          asked_notice_at?: string | null
          connection_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          dropped_at?: string | null
          dropped_notice_at?: string | null
          ended_notice_at?: string | null
          expires_at: string
          failure?: string | null
          id?: string
          kind?: string
          list_id: string
          list_name: string
          newsletter_id?: string | null
          not_found?: number
          note?: string | null
          part_id?: string | null
          part_name?: string | null
          payload?: string | null
          people?: number | null
          reminder_notice_at?: string | null
          removed?: number
          send_at?: string | null
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          app_name?: string | null
          approved_hash?: string | null
          asked?: NonNullable<Json>
          asked_by?: string | null
          asked_by_key?: string | null
          asked_hash?: string | null
          asked_notice_at?: string | null
          connection_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          dropped_at?: string | null
          dropped_notice_at?: string | null
          ended_notice_at?: string | null
          expires_at?: string
          failure?: string | null
          id?: string
          kind?: string
          list_id?: string
          list_name?: string
          newsletter_id?: string | null
          not_found?: number
          note?: string | null
          part_id?: string | null
          part_name?: string | null
          payload?: string | null
          people?: number | null
          reminder_notice_at?: string | null
          removed?: number
          send_at?: string | null
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "newsletter_requests_asked_by_fkey"
            columns: ["asked_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_requests_asked_by_key_fkey"
            columns: ["asked_by_key"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_requests_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "newsletter_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_requests_newsletter_id_fkey"
            columns: ["newsletter_id"]
            isOneToOne: false
            referencedRelation: "newsletters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletter_requests_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "newsletter_requests_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_rollout: {
        Row: {
          blocked_workspace_ids: string[]
          chatgpt: boolean
          enabled: boolean
          id: boolean
          platforms: string[]
          removals: boolean
          scheduling: boolean
          workspace_ids: string[] | null
        }
        ComputedFields: never
        Insert: {
          blocked_workspace_ids?: string[]
          chatgpt?: boolean
          enabled?: boolean
          id?: boolean
          platforms?: string[]
          removals?: boolean
          scheduling?: boolean
          workspace_ids?: string[] | null
        }
        Update: {
          blocked_workspace_ids?: string[]
          chatgpt?: boolean
          enabled?: boolean
          id?: boolean
          platforms?: string[]
          removals?: boolean
          scheduling?: boolean
          workspace_ids?: string[] | null
        }
        Relationships: []
      }
      newsletters: {
        Row: {
          app_name: string | null
          body: string
          connection_id: string
          created_at: string
          created_by: string | null
          created_by_key: string | null
          edit_url: string | null
          from_email: string
          from_name: string
          id: string
          language: string
          list_id: string
          list_name: string
          look_hash: string | null
          next_check_at: string | null
          own_html: boolean
          part_id: string | null
          part_name: string | null
          people: number | null
          platform_hash: string
          platform_id: string
          preview_text: string
          reply_to: string
          send_at: string | null
          sent_at: string | null
          status: string
          subject: string
          test_at: string | null
          test_hash: string | null
          test_to: string | null
          totals: Json | null
          totals_at: string | null
          unconfirmed: string[]
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          app_name?: string | null
          body: string
          connection_id: string
          created_at?: string
          created_by?: string | null
          created_by_key?: string | null
          edit_url?: string | null
          from_email: string
          from_name: string
          id?: string
          language?: string
          list_id: string
          list_name: string
          look_hash?: string | null
          next_check_at?: string | null
          own_html?: boolean
          part_id?: string | null
          part_name?: string | null
          people?: number | null
          platform_hash: string
          platform_id: string
          preview_text?: string
          reply_to: string
          send_at?: string | null
          sent_at?: string | null
          status?: string
          subject: string
          test_at?: string | null
          test_hash?: string | null
          test_to?: string | null
          totals?: Json | null
          totals_at?: string | null
          unconfirmed?: string[]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          app_name?: string | null
          body?: string
          connection_id?: string
          created_at?: string
          created_by?: string | null
          created_by_key?: string | null
          edit_url?: string | null
          from_email?: string
          from_name?: string
          id?: string
          language?: string
          list_id?: string
          list_name?: string
          look_hash?: string | null
          next_check_at?: string | null
          own_html?: boolean
          part_id?: string | null
          part_name?: string | null
          people?: number | null
          platform_hash?: string
          platform_id?: string
          preview_text?: string
          reply_to?: string
          send_at?: string | null
          sent_at?: string | null
          status?: string
          subject?: string
          test_at?: string | null
          test_hash?: string | null
          test_to?: string | null
          totals?: Json | null
          totals_at?: string | null
          unconfirmed?: string[]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "newsletters_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "newsletter_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletters_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletters_created_by_key_fkey"
            columns: ["created_by_key"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "newsletters_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "newsletters_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      no_approval_rule_automations: {
        Row: {
          confirmed_at: string
          confirmed_by: string | null
          fingerprint: string
          no_approval_rule_id: string
          triage_rule_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string
          confirmed_by?: string | null
          fingerprint: string
          no_approval_rule_id: string
          triage_rule_id: string
          workspace_id: string
        }
        Update: {
          confirmed_at?: string
          confirmed_by?: string | null
          fingerprint?: string
          no_approval_rule_id?: string
          triage_rule_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "no_approval_rule_automations_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "no_approval_rule_automations_no_approval_rule_id_fkey"
            columns: ["no_approval_rule_id"]
            isOneToOne: false
            referencedRelation: "no_approval_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "no_approval_rule_automations_triage_rule_id_fkey"
            columns: ["triage_rule_id"]
            isOneToOne: false
            referencedRelation: "triage_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "no_approval_rule_automations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "no_approval_rule_automations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      no_approval_rules: {
        Row: {
          consecutive_failures: number
          created_at: string
          created_by: string | null
          daily_limit: number
          enabled: boolean
          enabled_at: string | null
          id: string
          inbox_ids: string[] | null
          name: string
          paused_at: string | null
          paused_reason: string | null
          recipients: string[]
          scope: string
          time_zone: string
          updated_at: string
          updated_by: string | null
          verified_senders_only: boolean
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          consecutive_failures?: number
          created_at?: string
          created_by?: string | null
          daily_limit?: number
          enabled?: boolean
          enabled_at?: string | null
          id?: string
          inbox_ids?: string[] | null
          name: string
          paused_at?: string | null
          paused_reason?: string | null
          recipients: string[]
          scope?: string
          time_zone?: string
          updated_at?: string
          updated_by?: string | null
          verified_senders_only?: boolean
          workspace_id: string
        }
        Update: {
          consecutive_failures?: number
          created_at?: string
          created_by?: string | null
          daily_limit?: number
          enabled?: boolean
          enabled_at?: string | null
          id?: string
          inbox_ids?: string[] | null
          name?: string
          paused_at?: string | null
          paused_reason?: string | null
          recipients?: string[]
          scope?: string
          time_zone?: string
          updated_at?: string
          updated_by?: string | null
          verified_senders_only?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "no_approval_rules_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "no_approval_rules_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "no_approval_rules_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "no_approval_rules_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      no_approval_usage: {
        Row: {
          day: string
          no_approval_rule_id: string
          used: number
        }
        ComputedFields: never
        Insert: {
          day: string
          no_approval_rule_id: string
          used?: number
        }
        Update: {
          day?: string
          no_approval_rule_id?: string
          used?: number
        }
        Relationships: [
          {
            foreignKeyName: "no_approval_usage_no_approval_rule_id_fkey"
            columns: ["no_approval_rule_id"]
            isOneToOne: false
            referencedRelation: "no_approval_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      no_approval_workspace_state: {
        Row: {
          paused_at: string | null
          paused_by: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          paused_at?: string | null
          paused_by?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          paused_at?: string | null
          paused_by?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "no_approval_workspace_state_paused_by_fkey"
            columns: ["paused_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "no_approval_workspace_state_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "no_approval_workspace_state_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_auth_codes: {
        Row: {
          client_id: string
          client_name: string
          code_challenge: string | null
          code_challenge_method: string | null
          code_hash: string
          created_at: string
          expires_at: string
          id: string
          inbox_ids: string[] | null
          redirect_uri: string
          resource: string | null
          scopes: string[]
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          client_name: string
          code_challenge?: string | null
          code_challenge_method?: string | null
          code_hash: string
          created_at?: string
          expires_at?: string
          id?: string
          inbox_ids?: string[] | null
          redirect_uri: string
          resource?: string | null
          scopes?: string[]
          user_id: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          client_name?: string
          code_challenge?: string | null
          code_challenge_method?: string | null
          code_hash?: string
          created_at?: string
          expires_at?: string
          id?: string
          inbox_ids?: string[] | null
          redirect_uri?: string
          resource?: string | null
          scopes?: string[]
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_auth_codes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "oauth_auth_codes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_client_secrets: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          id: string
          revoked_at: string | null
          secret_hash: string
          secret_prefix: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          revoked_at?: string | null
          secret_hash: string
          secret_prefix: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          revoked_at?: string | null
          secret_hash?: string
          secret_prefix?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_client_secrets_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "oauth_clients"
            referencedColumns: ["client_id"]
          },
        ]
      }
      oauth_clients: {
        Row: {
          client_byline: string
          client_id: string
          client_name: string
          client_type: string
          created_at: string
          deactivated_at: string | null
          id: string
          is_first_party: boolean
          logo_url: string | null
          redirect_uris: string[]
          scopes_allowed: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_byline?: string
          client_id: string
          client_name: string
          client_type?: string
          created_at?: string
          deactivated_at?: string | null
          id?: string
          is_first_party?: boolean
          logo_url?: string | null
          redirect_uris?: string[]
          scopes_allowed?: string[]
          updated_at?: string
        }
        Update: {
          client_byline?: string
          client_id?: string
          client_name?: string
          client_type?: string
          created_at?: string
          deactivated_at?: string | null
          id?: string
          is_first_party?: boolean
          logo_url?: string | null
          redirect_uris?: string[]
          scopes_allowed?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      oauth_consents: {
        Row: {
          client_id: string
          granted_at: string
          id: string
          inbox_ids: string[] | null
          scopes: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          granted_at?: string
          id?: string
          inbox_ids?: string[] | null
          scopes?: string[]
          user_id: string
        }
        Update: {
          client_id?: string
          granted_at?: string
          id?: string
          inbox_ids?: string[] | null
          scopes?: string[]
          user_id?: string
        }
        Relationships: []
      }
      oauth_csrf_tokens: {
        Row: {
          consumed_at: string | null
          expires_at: string
          id: string
          token_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          consumed_at?: string | null
          expires_at: string
          id?: string
          token_hash: string
          user_id: string
        }
        Update: {
          consumed_at?: string | null
          expires_at?: string
          id?: string
          token_hash?: string
          user_id?: string
        }
        Relationships: []
      }
      oauth_refresh_tokens: {
        Row: {
          api_key_id: string | null
          client_id: string
          client_name: string
          created_at: string
          expires_at: string
          id: string
          inbox_ids: string[] | null
          refresh_hash: string
          resource: string | null
          revoked_at: string | null
          scopes: string[]
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          client_id: string
          client_name: string
          created_at?: string
          expires_at: string
          id?: string
          inbox_ids?: string[] | null
          refresh_hash: string
          resource?: string | null
          revoked_at?: string | null
          scopes?: string[]
          user_id: string
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          client_id?: string
          client_name?: string
          created_at?: string
          expires_at?: string
          id?: string
          inbox_ids?: string[] | null
          refresh_hash?: string
          resource?: string | null
          revoked_at?: string | null
          scopes?: string[]
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_refresh_tokens_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_refresh_tokens_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "oauth_refresh_tokens_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_state_nonces: {
        Row: {
          consumed_at: string | null
          expires_at: string
          id: string
          session_id: string
          state_hash: string
        }
        ComputedFields: never
        Insert: {
          consumed_at?: string | null
          expires_at: string
          id?: string
          session_id: string
          state_hash: string
        }
        Update: {
          consumed_at?: string | null
          expires_at?: string
          id?: string
          session_id?: string
          state_hash?: string
        }
        Relationships: []
      }
      oauth_states: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          provider: string
          redirect_uri: string
          state: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          provider: string
          redirect_uri: string
          state: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          provider?: string
          redirect_uri?: string
          state?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_states_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_states_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "oauth_states_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_morning_brief_optins: {
        Row: {
          client: string | null
          created_at: string
          locale: string
          send_at: string
          sent_at: string | null
          status: string
          time_zone: string
          updated_at: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          client?: string | null
          created_at?: string
          locale?: string
          send_at: string
          sent_at?: string | null
          status?: string
          time_zone: string
          updated_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          client?: string | null
          created_at?: string
          locale?: string
          send_at?: string
          sent_at?: string | null
          status?: string
          time_zone?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "onboarding_morning_brief_optins_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "onboarding_morning_brief_optins_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "onboarding_morning_brief_optins_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      outbound_idempotency: {
        Row: {
          api_key_id: string
          approval_id: string | null
          completed_at: string | null
          created_at: string
          expires_at: string
          id: string
          key_digest: string
          operation: string
          request_digest: string
          result_snapshot: Json | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          api_key_id: string
          approval_id?: string | null
          completed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          key_digest: string
          operation: string
          request_digest: string
          result_snapshot?: Json | null
          status?: string
          updated_at?: string
        }
        Update: {
          api_key_id?: string
          approval_id?: string | null
          completed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          key_digest?: string
          operation?: string
          request_digest?: string
          result_snapshot?: Json | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "outbound_idempotency_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbound_idempotency_approval_id_fkey"
            columns: ["approval_id"]
            isOneToOne: false
            referencedRelation: "send_approvals"
            referencedColumns: ["id"]
          },
        ]
      }
      outbound_send_events: {
        Row: {
          content_hash: string | null
          created_at: string
          id: number
          inbox_id: string
          kind: string
          messages: number
          recipient_hash: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          content_hash?: string | null
          created_at?: string
          id?: never
          inbox_id: string
          kind: string
          messages?: number
          recipient_hash?: string | null
          workspace_id: string
        }
        Update: {
          content_hash?: string | null
          created_at?: string
          id?: never
          inbox_id?: string
          kind?: string
          messages?: number
          recipient_hash?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "outbound_send_events_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbound_send_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "outbound_send_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      pricing_switches: {
        Row: {
          enabled: boolean
          key: string
          note: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enabled: boolean
          key: string
          note?: string | null
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          key?: string
          note?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      product_funnel_events: {
        Row: {
          auth_reason: string | null
          category: string
          connection_type: string | null
          entry_point: string | null
          error_category: string | null
          id: number
          occurred_at: string
          outcome: string
          phase: string | null
          stage: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          auth_reason?: string | null
          category: string
          connection_type?: string | null
          entry_point?: string | null
          error_category?: string | null
          id?: never
          occurred_at?: string
          outcome: string
          phase?: string | null
          stage: string
          workspace_id: string
        }
        Update: {
          auth_reason?: string | null
          category?: string
          connection_type?: string | null
          entry_point?: string | null
          error_category?: string | null
          id?: never
          occurred_at?: string
          outcome?: string
          phase?: string | null
          stage?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_funnel_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "product_funnel_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      push_preferences: {
        Row: {
          created_at: string
          enabled: boolean
          inbox_id: string
          payload_mode: string
          quiet_end: number | null
          quiet_start: number | null
          quiet_timezone: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          inbox_id: string
          payload_mode?: string
          quiet_end?: number | null
          quiet_start?: number | null
          quiet_timezone?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          inbox_id?: string
          payload_mode?: string
          quiet_end?: number | null
          quiet_start?: number | null
          quiet_timezone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_preferences_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          disabled_at: string | null
          endpoint: string
          failure_count: number
          id: string
          last_success_at: string | null
          p256dh: string
          updated_at: string
          user_agent: string | null
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          disabled_at?: string | null
          endpoint: string
          failure_count?: number
          id?: string
          last_success_at?: string | null
          p256dh: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
          workspace_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          disabled_at?: string | null
          endpoint?: string
          failure_count?: number
          id?: string
          last_success_at?: string | null
          p256dh?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "push_subscriptions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "push_subscriptions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limit_buckets: {
        Row: {
          count: number
          key: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          key: string
          window_start: string
        }
        Update: {
          count?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      referral_codes: {
        Row: {
          code: string
          created_at: string
          disabled_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          disabled_at?: string | null
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          disabled_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      referral_rewards: {
        Row: {
          amount_cents: number | null
          currency: string | null
          entitlement_until: string | null
          id: string
          issued_at: string
          kind: string
          referral_id: string
          side: string
          stripe_balance_txn_id: string | null
          stripe_customer_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents?: number | null
          currency?: string | null
          entitlement_until?: string | null
          id?: string
          issued_at?: string
          kind: string
          referral_id: string
          side: string
          stripe_balance_txn_id?: string | null
          stripe_customer_id?: string | null
        }
        Update: {
          amount_cents?: number | null
          currency?: string | null
          entitlement_until?: string | null
          id?: string
          issued_at?: string
          kind?: string
          referral_id?: string
          side?: string
          stripe_balance_txn_id?: string | null
          stripe_customer_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referral_rewards_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: false
            referencedRelation: "referrals"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          attached_at: string
          attached_via: string
          code: string
          first_charge_at: string | null
          first_charge_id: string | null
          first_invoice_id: string | null
          friend_user_id: string
          friend_workspace_id: string | null
          hold_reason: string | null
          id: string
          ip_hash: string | null
          qualified_at: string | null
          qualifies_at: string | null
          referrer_user_id: string
          status: string
          updated_at: string
          void_reason: string | null
        }
        ComputedFields: never
        Insert: {
          attached_at?: string
          attached_via: string
          code: string
          first_charge_at?: string | null
          first_charge_id?: string | null
          first_invoice_id?: string | null
          friend_user_id: string
          friend_workspace_id?: string | null
          hold_reason?: string | null
          id?: string
          ip_hash?: string | null
          qualified_at?: string | null
          qualifies_at?: string | null
          referrer_user_id: string
          status?: string
          updated_at?: string
          void_reason?: string | null
        }
        Update: {
          attached_at?: string
          attached_via?: string
          code?: string
          first_charge_at?: string | null
          first_charge_id?: string | null
          first_invoice_id?: string | null
          friend_user_id?: string
          friend_workspace_id?: string | null
          hold_reason?: string | null
          id?: string
          ip_hash?: string | null
          qualified_at?: string | null
          qualifies_at?: string | null
          referrer_user_id?: string
          status?: string
          updated_at?: string
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referrals_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "referral_codes"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "referrals_friend_workspace_id_fkey"
            columns: ["friend_workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "referrals_friend_workspace_id_fkey"
            columns: ["friend_workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      reminders: {
        Row: {
          api_key_id: string | null
          claimed_at: string | null
          completed_at: string | null
          condition: string
          consecutive_failures: number
          created_at: string
          created_by: string | null
          due_at: string
          folder: string | null
          id: string
          inbox_id: string
          kind: string
          last_checked_at: string | null
          last_error_code: string | null
          lease_token: string | null
          message_digest: string
          message_ref: NonNullable<Json>
          next_check_at: string | null
          replied_at: string | null
          returned_at: string | null
          status: string
          summary: Json | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          claimed_at?: string | null
          completed_at?: string | null
          condition?: string
          consecutive_failures?: number
          created_at?: string
          created_by?: string | null
          due_at: string
          folder?: string | null
          id?: string
          inbox_id: string
          kind: string
          last_checked_at?: string | null
          last_error_code?: string | null
          lease_token?: string | null
          message_digest: string
          message_ref: NonNullable<Json>
          next_check_at?: string | null
          replied_at?: string | null
          returned_at?: string | null
          status?: string
          summary?: Json | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          claimed_at?: string | null
          completed_at?: string | null
          condition?: string
          consecutive_failures?: number
          created_at?: string
          created_by?: string | null
          due_at?: string
          folder?: string | null
          id?: string
          inbox_id?: string
          kind?: string
          last_checked_at?: string | null
          last_error_code?: string | null
          lease_token?: string | null
          message_digest?: string
          message_ref?: NonNullable<Json>
          next_check_at?: string | null
          replied_at?: string | null
          returned_at?: string | null
          status?: string
          summary?: Json | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reminders_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reminders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reminders_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reminders_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "reminders_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      reply_thread_sends: {
        Row: {
          api_key_id: string | null
          id: number
          inbox_id: string
          sent_at: string
          sent_by: string | null
          thread_hash: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          id?: never
          inbox_id: string
          sent_at?: string
          sent_by?: string | null
          thread_hash: string
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          id?: never
          inbox_id?: string
          sent_at?: string
          sent_by?: string | null
          thread_hash?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reply_thread_sends_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_thread_sends_sent_by_fkey"
            columns: ["sent_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_thread_sends_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "reply_thread_sends_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      retention_purge_settings: {
        Row: {
          accounts_per_run: number
          dry_run: boolean
          id: number
          inboxes_per_run: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accounts_per_run?: number
          dry_run?: boolean
          id?: number
          inboxes_per_run?: number
          updated_at?: string
        }
        Update: {
          accounts_per_run?: number
          dry_run?: boolean
          id?: number
          inboxes_per_run?: number
          updated_at?: string
        }
        Relationships: []
      }
      retention_switches: {
        Row: {
          auto_go_live_at: string | null
          decided_at: string | null
          decision: string | null
          decision_detail: Json | null
          key: string
          last_probe_at: string | null
          mode: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auto_go_live_at?: string | null
          decided_at?: string | null
          decision?: string | null
          decision_detail?: Json | null
          key: string
          last_probe_at?: string | null
          mode?: string
          updated_at?: string
        }
        Update: {
          auto_go_live_at?: string | null
          decided_at?: string | null
          decision?: string | null
          decision_detail?: Json | null
          key?: string
          last_probe_at?: string | null
          mode?: string
          updated_at?: string
        }
        Relationships: []
      }
      scheduled_sends: {
        Row: {
          created_at: string
          created_by: string | null
          error_detail: string | null
          handed_off_at: string | null
          id: string
          inbox_id: string
          payload: NonNullable<Json>
          payload_encrypted: boolean
          retry_after: string | null
          send_at: string
          sent_at: string | null
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          error_detail?: string | null
          handed_off_at?: string | null
          id?: string
          inbox_id: string
          payload: NonNullable<Json>
          payload_encrypted?: boolean
          retry_after?: string | null
          send_at: string
          sent_at?: string | null
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          error_detail?: string | null
          handed_off_at?: string | null
          id?: string
          inbox_id?: string
          payload?: NonNullable<Json>
          payload_encrypted?: boolean
          retry_after?: string | null
          send_at?: string
          sent_at?: string | null
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_sends_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_sends_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduled_sends_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "scheduled_sends_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      send_approvals: {
        Row: {
          api_key_id: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decided_by_api_key_id: string | null
          decided_via: string | null
          decision_note: string | null
          dedupe_key: string | null
          dispatch_scheduled_send_id: string | null
          expires_at: string | null
          failed_notice_at: string | null
          failed_notice_id: string | null
          hold_reason: string | null
          id: string
          inbox_id: string
          no_approval_rule_id: string | null
          no_approval_rule_name: string | null
          no_approval_usage: Json | null
          no_approval_wait_reason: string | null
          operation: string
          payload: NonNullable<Json>
          payload_encrypted: boolean
          queued_notice_at: string | null
          receipt_notice_id: string | null
          reforward_of: string | null
          reminder_notice_at: string | null
          renewed_by: string | null
          request_notice_at: string | null
          requested_by: string | null
          revision: number
          send_at: string | null
          status: string
          summary: NonNullable<Json>
          triage_rule_id: string | null
          triage_rule_name: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decided_by_api_key_id?: string | null
          decided_via?: string | null
          decision_note?: string | null
          dedupe_key?: string | null
          dispatch_scheduled_send_id?: string | null
          expires_at?: string | null
          failed_notice_at?: string | null
          failed_notice_id?: string | null
          hold_reason?: string | null
          id?: string
          inbox_id: string
          no_approval_rule_id?: string | null
          no_approval_rule_name?: string | null
          no_approval_usage?: Json | null
          no_approval_wait_reason?: string | null
          operation: string
          payload: NonNullable<Json>
          payload_encrypted?: boolean
          queued_notice_at?: string | null
          receipt_notice_id?: string | null
          reforward_of?: string | null
          reminder_notice_at?: string | null
          renewed_by?: string | null
          request_notice_at?: string | null
          requested_by?: string | null
          revision?: number
          send_at?: string | null
          status?: string
          summary?: NonNullable<Json>
          triage_rule_id?: string | null
          triage_rule_name?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decided_by_api_key_id?: string | null
          decided_via?: string | null
          decision_note?: string | null
          dedupe_key?: string | null
          dispatch_scheduled_send_id?: string | null
          expires_at?: string | null
          failed_notice_at?: string | null
          failed_notice_id?: string | null
          hold_reason?: string | null
          id?: string
          inbox_id?: string
          no_approval_rule_id?: string | null
          no_approval_rule_name?: string | null
          no_approval_usage?: Json | null
          no_approval_wait_reason?: string | null
          operation?: string
          payload?: NonNullable<Json>
          payload_encrypted?: boolean
          queued_notice_at?: string | null
          receipt_notice_id?: string | null
          reforward_of?: string | null
          reminder_notice_at?: string | null
          renewed_by?: string | null
          request_notice_at?: string | null
          requested_by?: string | null
          revision?: number
          send_at?: string | null
          status?: string
          summary?: NonNullable<Json>
          triage_rule_id?: string | null
          triage_rule_name?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "send_approvals_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "send_approvals_decided_by_api_key_id_fkey"
            columns: ["decided_by_api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "send_approvals_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "send_approvals_dispatch_scheduled_send_id_fkey"
            columns: ["dispatch_scheduled_send_id"]
            isOneToOne: false
            referencedRelation: "scheduled_sends"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "send_approvals_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "send_approvals_no_approval_rule_id_fkey"
            columns: ["no_approval_rule_id"]
            isOneToOne: false
            referencedRelation: "no_approval_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "send_approvals_reforward_of_fkey"
            columns: ["reforward_of"]
            isOneToOne: false
            referencedRelation: "send_approvals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "send_approvals_renewed_by_fkey"
            columns: ["renewed_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "send_approvals_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "send_approvals_triage_rule_id_fkey"
            columns: ["triage_rule_id"]
            isOneToOne: false
            referencedRelation: "triage_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "send_approvals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "send_approvals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      sso_audit_events: {
        Row: {
          action: string
          actor_user_id: string | null
          connection_id: string | null
          created_at: string
          details: NonNullable<Json>
          id: string
          ip_address: unknown
          user_agent: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_user_id?: string | null
          connection_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          workspace_id: string
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          connection_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          ip_address?: unknown
          user_agent?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sso_audit_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sso_audit_events_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "sso_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sso_audit_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "sso_audit_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      sso_connections: {
        Row: {
          created_at: string
          created_by: string | null
          default_role: string
          display_name: string
          enforced: boolean
          id: string
          status: string
          supabase_sso_provider_id: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          default_role?: string
          display_name: string
          enforced?: boolean
          id?: string
          status?: string
          supabase_sso_provider_id?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          default_role?: string
          display_name?: string
          enforced?: boolean
          id?: string
          status?: string
          supabase_sso_provider_id?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sso_connections_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sso_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "sso_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      sso_domains: {
        Row: {
          connection_id: string
          created_at: string
          domain: string
          id: string
          updated_at: string
          verification_token: string
          verified_at: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          connection_id: string
          created_at?: string
          domain: string
          id?: string
          updated_at?: string
          verification_token?: string
          verified_at?: string | null
          workspace_id: string
        }
        Update: {
          connection_id?: string
          created_at?: string
          domain?: string
          id?: string
          updated_at?: string
          verification_token?: string
          verified_at?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sso_domains_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "sso_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sso_domains_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "sso_domains_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_webhook_events: {
        Row: {
          cancellation_reason: string | null
          event_created: string | null
          event_id: string
          event_type: string | null
          processed_at: string
          stripe_customer_id: string | null
        }
        ComputedFields: never
        Insert: {
          cancellation_reason?: string | null
          event_created?: string | null
          event_id: string
          event_type?: string | null
          processed_at?: string
          stripe_customer_id?: string | null
        }
        Update: {
          cancellation_reason?: string | null
          event_created?: string | null
          event_id?: string
          event_type?: string | null
          processed_at?: string
          stripe_customer_id?: string | null
        }
        Relationships: []
      }
      subscription_plans: {
        Row: {
          api_key_id: string | null
          backlog_action: string | null
          backlog_leased_until: string | null
          backlog_moved: number
          backlog_remaining: number
          created_at: string
          expires_at: string
          id: string
          inbox_id: string
          progress: Json | null
          scanned: number
          sender_count: number
          senders: NonNullable<Json>
          senders_encrypted: boolean
          summary: NonNullable<Json>
          truncated: boolean
          used_at: string | null
          used_by_api_key_id: string | null
          window_days: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          backlog_action?: string | null
          backlog_leased_until?: string | null
          backlog_moved?: number
          backlog_remaining?: number
          created_at?: string
          expires_at: string
          id?: string
          inbox_id: string
          progress?: Json | null
          scanned?: number
          sender_count: number
          senders: NonNullable<Json>
          senders_encrypted?: boolean
          summary?: NonNullable<Json>
          truncated?: boolean
          used_at?: string | null
          used_by_api_key_id?: string | null
          window_days: number
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          backlog_action?: string | null
          backlog_leased_until?: string | null
          backlog_moved?: number
          backlog_remaining?: number
          created_at?: string
          expires_at?: string
          id?: string
          inbox_id?: string
          progress?: Json | null
          scanned?: number
          sender_count?: number
          senders?: NonNullable<Json>
          senders_encrypted?: boolean
          summary?: NonNullable<Json>
          truncated?: boolean
          used_at?: string | null
          used_by_api_key_id?: string | null
          window_days?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_plans_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_plans_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_plans_used_by_api_key_id_fkey"
            columns: ["used_by_api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscription_plans_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "subscription_plans_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          category: string
          confirmation_sent_at: string | null
          context: NonNullable<Json>
          created_at: string
          email: string
          id: string
          ip_hash: string | null
          message: string
          notified_at: string | null
          ref: string
          source: string
          status: string
          subject: string
          user_id: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          confirmation_sent_at?: string | null
          context?: NonNullable<Json>
          created_at?: string
          email: string
          id?: string
          ip_hash?: string | null
          message: string
          notified_at?: string | null
          ref?: string
          source: string
          status?: string
          subject: string
          user_id?: string | null
          workspace_id?: string | null
        }
        Update: {
          category?: string
          confirmation_sent_at?: string | null
          context?: NonNullable<Json>
          created_at?: string
          email?: string
          id?: string
          ip_hash?: string | null
          message?: string
          notified_at?: string | null
          ref?: string
          source?: string
          status?: string
          subject?: string
          user_id?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "support_tickets_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      synthetic_monitor_incidents: {
        Row: {
          consecutive_failures: number
          created_at: string
          failed_step: string
          failure_class: string
          fingerprint: string
          first_failure_at: string
          id: string
          incident_alerted_at: string | null
          last_failure_at: string
          last_run_id: string | null
          recovery_alerted_at: string | null
          resolved_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          consecutive_failures?: number
          created_at?: string
          failed_step: string
          failure_class: string
          fingerprint: string
          first_failure_at?: string
          id?: string
          incident_alerted_at?: string | null
          last_failure_at?: string
          last_run_id?: string | null
          recovery_alerted_at?: string | null
          resolved_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          consecutive_failures?: number
          created_at?: string
          failed_step?: string
          failure_class?: string
          fingerprint?: string
          first_failure_at?: string
          id?: string
          incident_alerted_at?: string | null
          last_failure_at?: string
          last_run_id?: string | null
          recovery_alerted_at?: string | null
          resolved_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "synthetic_monitor_incidents_last_run_id_fkey"
            columns: ["last_run_id"]
            isOneToOne: false
            referencedRelation: "synthetic_monitor_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      synthetic_monitor_runs: {
        Row: {
          completed_at: string | null
          deployment_id: string | null
          diagnostics: NonNullable<Json>
          duration_ms: number | null
          failed_step: string | null
          failure_class: string | null
          failure_fingerprint: string | null
          id: string
          mode: string
          started_at: string
          status: string
          steps: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          deployment_id?: string | null
          diagnostics?: NonNullable<Json>
          duration_ms?: number | null
          failed_step?: string | null
          failure_class?: string | null
          failure_fingerprint?: string | null
          id?: string
          mode: string
          started_at?: string
          status?: string
          steps?: NonNullable<Json>
        }
        Update: {
          completed_at?: string | null
          deployment_id?: string | null
          diagnostics?: NonNullable<Json>
          duration_ms?: number | null
          failed_step?: string | null
          failure_class?: string | null
          failure_fingerprint?: string | null
          id?: string
          mode?: string
          started_at?: string
          status?: string
          steps?: NonNullable<Json>
        }
        Relationships: []
      }
      system_events: {
        Row: {
          created_at: string
          error: string | null
          event_type: string
          id: string
          payload: NonNullable<Json>
          processed_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          event_type: string
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          error?: string | null
          event_type?: string
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          status?: string
        }
        Relationships: []
      }
      system_notify_threads: {
        Row: {
          event_type: string
          message_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          event_type: string
          message_id: string
          updated_at?: string
        }
        Update: {
          event_type?: string
          message_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      triage_rules: {
        Row: {
          action: NonNullable<Json>
          active_from: string | null
          api_key_id: string
          consecutive_failures: number
          created_at: string
          created_by: string | null
          deep_scan_floor: string | null
          deleted_at: string | null
          disabled_reason: string | null
          enabled: boolean
          filter: NonNullable<Json>
          id: string
          inbox_id: string
          include_past_mail: boolean
          interval_minutes: number
          last_run_at: string | null
          max_messages_per_run: number
          name: string
          next_run_at: string | null
          paused_reason: string | null
          paused_until: string | null
          running_since: string | null
          scan_drained_at: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          action: NonNullable<Json>
          active_from?: string | null
          api_key_id: string
          consecutive_failures?: number
          created_at?: string
          created_by?: string | null
          deep_scan_floor?: string | null
          deleted_at?: string | null
          disabled_reason?: string | null
          enabled?: boolean
          filter: NonNullable<Json>
          id?: string
          inbox_id: string
          include_past_mail?: boolean
          interval_minutes: number
          last_run_at?: string | null
          max_messages_per_run?: number
          name: string
          next_run_at?: string | null
          paused_reason?: string | null
          paused_until?: string | null
          running_since?: string | null
          scan_drained_at?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          action?: NonNullable<Json>
          active_from?: string | null
          api_key_id?: string
          consecutive_failures?: number
          created_at?: string
          created_by?: string | null
          deep_scan_floor?: string | null
          deleted_at?: string | null
          disabled_reason?: string | null
          enabled?: boolean
          filter?: NonNullable<Json>
          id?: string
          inbox_id?: string
          include_past_mail?: boolean
          interval_minutes?: number
          last_run_at?: string | null
          max_messages_per_run?: number
          name?: string
          next_run_at?: string | null
          paused_reason?: string | null
          paused_until?: string | null
          running_since?: string | null
          scan_drained_at?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "triage_rules_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "triage_rules_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "triage_rules_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "triage_rules_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      triage_run_items: {
        Row: {
          created_at: string
          detail: NonNullable<Json>
          id: string
          message_digest: string
          outcome: string
          rule_id: string
          run_id: string
          sender_redacted: string | null
          subject_redacted: string | null
          undo_state: Json | null
          undone_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: NonNullable<Json>
          id?: string
          message_digest: string
          outcome: string
          rule_id: string
          run_id: string
          sender_redacted?: string | null
          subject_redacted?: string | null
          undo_state?: Json | null
          undone_at?: string | null
        }
        Update: {
          created_at?: string
          detail?: NonNullable<Json>
          id?: string
          message_digest?: string
          outcome?: string
          rule_id?: string
          run_id?: string
          sender_redacted?: string | null
          subject_redacted?: string | null
          undo_state?: Json | null
          undone_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "triage_run_items_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "triage_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "triage_run_items_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "triage_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      triage_runs: {
        Row: {
          completed_at: string | null
          duration_ms: number | null
          error_code: string | null
          error_detail: string | null
          failed: number
          id: string
          matched: number
          processed: number
          queued: number
          rule_id: string
          skipped: number
          started_at: string
          status: string
          succeeded: number
          trigger: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          duration_ms?: number | null
          error_code?: string | null
          error_detail?: string | null
          failed?: number
          id?: string
          matched?: number
          processed?: number
          queued?: number
          rule_id: string
          skipped?: number
          started_at?: string
          status: string
          succeeded?: number
          trigger?: string
          workspace_id: string
        }
        Update: {
          completed_at?: string | null
          duration_ms?: number | null
          error_code?: string | null
          error_detail?: string | null
          failed?: number
          id?: string
          matched?: number
          processed?: number
          queued?: number
          rule_id?: string
          skipped?: number
          started_at?: string
          status?: string
          succeeded?: number
          trigger?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "triage_runs_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "triage_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "triage_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "triage_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      triage_seen_messages: {
        Row: {
          first_seen_at: string
          message_digest: string
          rule_id: string
        }
        ComputedFields: never
        Insert: {
          first_seen_at?: string
          message_digest: string
          rule_id: string
        }
        Update: {
          first_seen_at?: string
          message_digest?: string
          rule_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "triage_seen_messages_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "triage_rules"
            referencedColumns: ["id"]
          },
        ]
      }
      unsubscribe_requests: {
        Row: {
          api_key_id: string | null
          check_after: string | null
          check_attempts: number
          check_leased_at: string | null
          checked_at: string | null
          claimed_at: string | null
          created_at: string
          display_name: string | null
          draft_id: string | null
          error: string | null
          from_address: string | null
          http_status: number | null
          id: string
          idempotency_key: string
          inbox_id: string
          method: string
          plan_id: string | null
          requested_at: string | null
          sender_domain: string | null
          sender_key: string
          status: string
          updated_at: string
          url_host: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          api_key_id?: string | null
          check_after?: string | null
          check_attempts?: number
          check_leased_at?: string | null
          checked_at?: string | null
          claimed_at?: string | null
          created_at?: string
          display_name?: string | null
          draft_id?: string | null
          error?: string | null
          from_address?: string | null
          http_status?: number | null
          id?: string
          idempotency_key: string
          inbox_id: string
          method: string
          plan_id?: string | null
          requested_at?: string | null
          sender_domain?: string | null
          sender_key: string
          status: string
          updated_at?: string
          url_host?: string | null
          workspace_id: string
        }
        Update: {
          api_key_id?: string | null
          check_after?: string | null
          check_attempts?: number
          check_leased_at?: string | null
          checked_at?: string | null
          claimed_at?: string | null
          created_at?: string
          display_name?: string | null
          draft_id?: string | null
          error?: string | null
          from_address?: string | null
          http_status?: number | null
          id?: string
          idempotency_key?: string
          inbox_id?: string
          method?: string
          plan_id?: string | null
          requested_at?: string | null
          sender_domain?: string | null
          sender_key?: string
          status?: string
          updated_at?: string
          url_host?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "unsubscribe_requests_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unsubscribe_requests_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unsubscribe_requests_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "subscription_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unsubscribe_requests_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "unsubscribe_requests_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_limit_events: {
        Row: {
          cap: number
          created_at: string
          effective_plan: string
          id: string
          limit_kind: string
          meter_version: number
          occurred_at: string
          used_actions: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          cap: number
          created_at?: string
          effective_plan: string
          id?: string
          limit_kind?: string
          meter_version?: number
          occurred_at?: string
          used_actions: number
          workspace_id: string
        }
        Update: {
          cap?: number
          created_at?: string
          effective_plan?: string
          id?: string
          limit_kind?: string
          meter_version?: number
          occurred_at?: string
          used_actions?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "usage_limit_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "usage_limit_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      user_billing: {
        Row: {
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          inbox_keep_order: Json | null
          last_decline_code: string | null
          park_on_end_marked_at: string | null
          park_on_end_subscription_id: string | null
          pause_history: NonNullable<Json>
          pause_resumes_at: string | null
          paused_from: string | null
          pending_plan: string | null
          pending_plan_effective_at: string | null
          plan: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          subscription_status: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          inbox_keep_order?: Json | null
          last_decline_code?: string | null
          park_on_end_marked_at?: string | null
          park_on_end_subscription_id?: string | null
          pause_history?: NonNullable<Json>
          pause_resumes_at?: string | null
          paused_from?: string | null
          pending_plan?: string | null
          pending_plan_effective_at?: string | null
          plan?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          inbox_keep_order?: Json | null
          last_decline_code?: string | null
          park_on_end_marked_at?: string | null
          park_on_end_subscription_id?: string | null
          pause_history?: NonNullable<Json>
          pause_resumes_at?: string | null
          paused_from?: string | null
          pending_plan?: string | null
          pending_plan_effective_at?: string | null
          plan?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_billing_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      user_passes: {
        Row: {
          amount_minor: number | null
          created_at: string
          currency: string | null
          ends_at: string
          expired_at: string | null
          id: string
          plan: string
          product: string
          refunded_at: string | null
          reminder_queued_at: string | null
          starts_at: string
          status: string
          stripe_checkout_session_id: string
          stripe_payment_intent_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_minor?: number | null
          created_at?: string
          currency?: string | null
          ends_at: string
          expired_at?: string | null
          id?: string
          plan?: string
          product?: string
          refunded_at?: string | null
          reminder_queued_at?: string | null
          starts_at: string
          status: string
          stripe_checkout_session_id: string
          stripe_payment_intent_id?: string | null
          user_id: string
        }
        Update: {
          amount_minor?: number | null
          created_at?: string
          currency?: string | null
          ends_at?: string
          expired_at?: string | null
          id?: string
          plan?: string
          product?: string
          refunded_at?: string | null
          reminder_queued_at?: string | null
          starts_at?: string
          status?: string
          stripe_checkout_session_id?: string
          stripe_payment_intent_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_usage_entitlement_audit: {
        Row: {
          id: number
          occurred_at: string
          operation: string
          record: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: never
          occurred_at?: string
          operation: string
          record: NonNullable<Json>
          user_id: string
        }
        Update: {
          id?: never
          occurred_at?: string
          operation?: string
          record?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      user_usage_entitlements: {
        Row: {
          created_at: string
          expires_at: string | null
          granted_at: string
          granted_by: string | null
          kind: string
          reason: string
          referral_personal_until: string | null
          source: string
          unlimited_inboxes: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          granted_at?: string
          granted_by?: string | null
          kind: string
          reason: string
          referral_personal_until?: string | null
          source: string
          unlimited_inboxes?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          granted_at?: string
          granted_by?: string | null
          kind?: string
          reason?: string
          referral_personal_until?: string | null
          source?: string
          unlimited_inboxes?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_usage_entitlements_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_usage_entitlements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          avatar_url: string | null
          created_at: string
          deleted_at: string | null
          display_name: string | null
          email: string
          id: string
          marketing_consent_at: string | null
          marketing_consent_source: string | null
          signature_phone: string | null
          signature_title: string | null
          sso_provider_id: string | null
          unsubscribe_token: string
          unsubscribed_at: string | null
          unsubscribed_categories: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          deleted_at?: string | null
          display_name?: string | null
          email: string
          id: string
          marketing_consent_at?: string | null
          marketing_consent_source?: string | null
          signature_phone?: string | null
          signature_title?: string | null
          sso_provider_id?: string | null
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          unsubscribed_categories?: string[]
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          deleted_at?: string | null
          display_name?: string | null
          email?: string
          id?: string
          marketing_consent_at?: string | null
          marketing_consent_source?: string | null
          signature_phone?: string | null
          signature_title?: string | null
          sso_provider_id?: string | null
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          unsubscribed_categories?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      webhook_deliveries: {
        Row: {
          attempt: number
          created_at: string
          delivered_at: string | null
          endpoint_id: string
          error_code: string | null
          event_id: string
          event_type: string
          id: string
          inbox_id: string | null
          last_attempt_at: string | null
          lease_id: string | null
          leased_until: string | null
          message_count: number
          message_ids: string[] | null
          next_attempt_at: string | null
          response_code: number | null
          status: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          attempt?: number
          created_at?: string
          delivered_at?: string | null
          endpoint_id: string
          error_code?: string | null
          event_id: string
          event_type: string
          id?: string
          inbox_id?: string | null
          last_attempt_at?: string | null
          lease_id?: string | null
          leased_until?: string | null
          message_count?: number
          message_ids?: string[] | null
          next_attempt_at?: string | null
          response_code?: number | null
          status?: string
          workspace_id: string
        }
        Update: {
          attempt?: number
          created_at?: string
          delivered_at?: string | null
          endpoint_id?: string
          error_code?: string | null
          event_id?: string
          event_type?: string
          id?: string
          inbox_id?: string | null
          last_attempt_at?: string | null
          lease_id?: string | null
          leased_until?: string | null
          message_count?: number
          message_ids?: string[] | null
          next_attempt_at?: string | null
          response_code?: number | null
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_deliveries_endpoint_id_fkey"
            columns: ["endpoint_id"]
            isOneToOne: false
            referencedRelation: "webhook_endpoints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_deliveries_inbox_id_fkey"
            columns: ["inbox_id"]
            isOneToOne: false
            referencedRelation: "inboxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_deliveries_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "webhook_deliveries_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_endpoints: {
        Row: {
          consecutive_failures: number
          created_at: string
          created_by: string | null
          disabled_at: string | null
          disabled_reason: string | null
          events: string[]
          failing_since: string | null
          id: string
          inbox_ids: string[] | null
          last_success_at: string | null
          payload_mode: string
          secret_ciphertext: string
          secret_prefix: string
          updated_at: string
          url: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          consecutive_failures?: number
          created_at?: string
          created_by?: string | null
          disabled_at?: string | null
          disabled_reason?: string | null
          events?: string[]
          failing_since?: string | null
          id?: string
          inbox_ids?: string[] | null
          last_success_at?: string | null
          payload_mode?: string
          secret_ciphertext: string
          secret_prefix: string
          updated_at?: string
          url: string
          workspace_id: string
        }
        Update: {
          consecutive_failures?: number
          created_at?: string
          created_by?: string | null
          disabled_at?: string | null
          disabled_reason?: string | null
          events?: string[]
          failing_since?: string | null
          id?: string
          inbox_ids?: string[] | null
          last_success_at?: string | null
          payload_mode?: string
          secret_ciphertext?: string
          secret_prefix?: string
          updated_at?: string
          url?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_endpoints_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_endpoints_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "webhook_endpoints_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_audit_events: {
        Row: {
          actor_user_id: string | null
          created_at: string
          details: NonNullable<Json>
          id: string
          kind: string
          target: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          kind: string
          target?: string | null
          workspace_id: string
        }
        Update: {
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          kind?: string
          target?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_audit_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_audit_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "workspace_audit_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_invite_tombstones: {
        Row: {
          created_at: string
          invited_by: string | null
          reason: string
          token_hash: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          invited_by?: string | null
          reason: string
          token_hash: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          invited_by?: string | null
          reason?: string
          token_hash?: string
          workspace_id?: string
        }
        Relationships: []
      }
      workspace_invites: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          email_attempted_at: string | null
          email_error: string | null
          email_message_id: string | null
          email_status: string | null
          expires_at: string
          id: string
          invited_by: string
          role: string
          token_hash: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          email_attempted_at?: string | null
          email_error?: string | null
          email_message_id?: string | null
          email_status?: string | null
          expires_at?: string
          id?: string
          invited_by: string
          role?: string
          token_hash: string
          workspace_id: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          email_attempted_at?: string | null
          email_error?: string | null
          email_message_id?: string | null
          email_status?: string | null
          expires_at?: string
          id?: string
          invited_by?: string
          role?: string
          token_hash?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_invites_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_invites_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "workspace_invites_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_mail_settings: {
        Row: {
          ai_instructions: string | null
          signature_html: string | null
          signature_text: string | null
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          ai_instructions?: string | null
          signature_html?: string | null
          signature_text?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          ai_instructions?: string | null
          signature_html?: string | null
          signature_text?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_mail_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_mail_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "workspace_mail_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_members: {
        Row: {
          joined_at: string
          role: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          joined_at?: string
          role?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          joined_at?: string
          role?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_slack_settings: {
        Row: {
          created_by: string | null
          updated_at: string
          webhook_url: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_by?: string | null
          updated_at?: string
          webhook_url: string
          workspace_id: string
        }
        Update: {
          created_by?: string | null
          updated_at?: string
          webhook_url?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_slack_settings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_slack_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "workspace_slack_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_usage_exemptions: {
        Row: {
          created_at: string
          expires_at: string | null
          granted_at: string
          granted_by: string | null
          id: string
          reason: string
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          ticket_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          granted_at?: string
          granted_by?: string | null
          id?: string
          reason: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          ticket_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          granted_at?: string
          granted_by?: string | null
          id?: string
          reason?: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          ticket_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_usage_exemptions_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_usage_exemptions_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_usage_exemptions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "billing_funnel_by_workspace"
            referencedColumns: ["workspace_id"]
          },
          {
            foreignKeyName: "workspace_usage_exemptions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          acquisition_country: string | null
          acquisition_device: string | null
          acquisition_email_segment: string | null
          acquisition_landing: string | null
          acquisition_landing_path: string | null
          acquisition_locale: string | null
          acquisition_referrer: string | null
          acquisition_source: string | null
          acquisition_utm_campaign: string | null
          acquisition_utm_medium: string | null
          acquisition_utm_source: string | null
          allowed_recipient_domains: string[] | null
          analytics_first_credential_created_at: string | null
          analytics_first_credential_method: string | null
          analytics_first_inbox_connected_at: string | null
          analytics_first_inbox_provider: string | null
          analytics_first_tool_client: string | null
          analytics_first_tool_name: string | null
          analytics_first_tool_path: string | null
          analytics_first_tool_provider: string | null
          analytics_first_tool_reported_at: string | null
          analytics_first_tool_used_at: string | null
          annual_switch_dismiss_count: number
          annual_switch_dismissed_at: string | null
          approval_window_hours: number
          bulk_undo_hidden: boolean
          card_diagnostics: boolean
          chat_checkout_link_enabled: boolean
          chat_send_confirm_enabled: boolean
          created_at: string
          deleted_at: string | null
          display_name: string
          draft_editor_enabled: boolean
          draft_editor_hidden: boolean
          fanout_recipient_limit: number | null
          free_action_cap_exempt: boolean
          grace_end_note_seen_at: string | null
          grandfathered: boolean
          heard_about: string | null
          heard_about_at: string | null
          heard_about_other: string | null
          id: string
          inbox_swapped_at: string | null
          onboarding_client: string | null
          onboarding_client_selected_at: string | null
          onboarding_completed_at: string | null
          onboarding_connection_verified_at: string | null
          onboarding_credential_issued_at: string | null
          onboarding_inbox_connected_at: string | null
          onboarding_provider: string | null
          onboarding_reset_at: string | null
          onboarding_stage: string
          onboarding_started_at: string | null
          onboarding_technical_activated_at: string | null
          onboarding_value_activated_at: string | null
          onboarding_welcome_shown_at: string | null
          owner_id: string
          payment_issue_kind: string | null
          payment_issue_since: string | null
          payment_notice_shown_on: string | null
          plan: string
          plan_summary_dismissed_at: string | null
          pro_features_enabled: boolean
          pro_unlimited_inboxes_exempt: boolean
          referral_enabled: boolean
          sends_frozen_at: string | null
          slug: string
          stripe_customer_id: string | null
          subscription_cleanup_enabled: boolean
          updated_at: string
          web_client_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          acquisition_country?: string | null
          acquisition_device?: string | null
          acquisition_email_segment?: string | null
          acquisition_landing?: string | null
          acquisition_landing_path?: string | null
          acquisition_locale?: string | null
          acquisition_referrer?: string | null
          acquisition_source?: string | null
          acquisition_utm_campaign?: string | null
          acquisition_utm_medium?: string | null
          acquisition_utm_source?: string | null
          allowed_recipient_domains?: string[] | null
          analytics_first_credential_created_at?: string | null
          analytics_first_credential_method?: string | null
          analytics_first_inbox_connected_at?: string | null
          analytics_first_inbox_provider?: string | null
          analytics_first_tool_client?: string | null
          analytics_first_tool_name?: string | null
          analytics_first_tool_path?: string | null
          analytics_first_tool_provider?: string | null
          analytics_first_tool_reported_at?: string | null
          analytics_first_tool_used_at?: string | null
          annual_switch_dismiss_count?: number
          annual_switch_dismissed_at?: string | null
          approval_window_hours?: number
          bulk_undo_hidden?: boolean
          card_diagnostics?: boolean
          chat_checkout_link_enabled?: boolean
          chat_send_confirm_enabled?: boolean
          created_at?: string
          deleted_at?: string | null
          display_name: string
          draft_editor_enabled?: boolean
          draft_editor_hidden?: boolean
          fanout_recipient_limit?: number | null
          free_action_cap_exempt?: boolean
          grace_end_note_seen_at?: string | null
          grandfathered?: boolean
          heard_about?: string | null
          heard_about_at?: string | null
          heard_about_other?: string | null
          id?: string
          inbox_swapped_at?: string | null
          onboarding_client?: string | null
          onboarding_client_selected_at?: string | null
          onboarding_completed_at?: string | null
          onboarding_connection_verified_at?: string | null
          onboarding_credential_issued_at?: string | null
          onboarding_inbox_connected_at?: string | null
          onboarding_provider?: string | null
          onboarding_reset_at?: string | null
          onboarding_stage?: string
          onboarding_started_at?: string | null
          onboarding_technical_activated_at?: string | null
          onboarding_value_activated_at?: string | null
          onboarding_welcome_shown_at?: string | null
          owner_id: string
          payment_issue_kind?: string | null
          payment_issue_since?: string | null
          payment_notice_shown_on?: string | null
          plan?: string
          plan_summary_dismissed_at?: string | null
          pro_features_enabled?: boolean
          pro_unlimited_inboxes_exempt?: boolean
          referral_enabled?: boolean
          sends_frozen_at?: string | null
          slug: string
          stripe_customer_id?: string | null
          subscription_cleanup_enabled?: boolean
          updated_at?: string
          web_client_enabled?: boolean
        }
        Update: {
          acquisition_country?: string | null
          acquisition_device?: string | null
          acquisition_email_segment?: string | null
          acquisition_landing?: string | null
          acquisition_landing_path?: string | null
          acquisition_locale?: string | null
          acquisition_referrer?: string | null
          acquisition_source?: string | null
          acquisition_utm_campaign?: string | null
          acquisition_utm_medium?: string | null
          acquisition_utm_source?: string | null
          allowed_recipient_domains?: string[] | null
          analytics_first_credential_created_at?: string | null
          analytics_first_credential_method?: string | null
          analytics_first_inbox_connected_at?: string | null
          analytics_first_inbox_provider?: string | null
          analytics_first_tool_client?: string | null
          analytics_first_tool_name?: string | null
          analytics_first_tool_path?: string | null
          analytics_first_tool_provider?: string | null
          analytics_first_tool_reported_at?: string | null
          analytics_first_tool_used_at?: string | null
          annual_switch_dismiss_count?: number
          annual_switch_dismissed_at?: string | null
          approval_window_hours?: number
          bulk_undo_hidden?: boolean
          card_diagnostics?: boolean
          chat_checkout_link_enabled?: boolean
          chat_send_confirm_enabled?: boolean
          created_at?: string
          deleted_at?: string | null
          display_name?: string
          draft_editor_enabled?: boolean
          draft_editor_hidden?: boolean
          fanout_recipient_limit?: number | null
          free_action_cap_exempt?: boolean
          grace_end_note_seen_at?: string | null
          grandfathered?: boolean
          heard_about?: string | null
          heard_about_at?: string | null
          heard_about_other?: string | null
          id?: string
          inbox_swapped_at?: string | null
          onboarding_client?: string | null
          onboarding_client_selected_at?: string | null
          onboarding_completed_at?: string | null
          onboarding_connection_verified_at?: string | null
          onboarding_credential_issued_at?: string | null
          onboarding_inbox_connected_at?: string | null
          onboarding_provider?: string | null
          onboarding_reset_at?: string | null
          onboarding_stage?: string
          onboarding_started_at?: string | null
          onboarding_technical_activated_at?: string | null
          onboarding_value_activated_at?: string | null
          onboarding_welcome_shown_at?: string | null
          owner_id?: string
          payment_issue_kind?: string | null
          payment_issue_since?: string | null
          payment_notice_shown_on?: string | null
          plan?: string
          plan_summary_dismissed_at?: string | null
          pro_features_enabled?: boolean
          pro_unlimited_inboxes_exempt?: boolean
          referral_enabled?: boolean
          sends_frozen_at?: string | null
          slug?: string
          stripe_customer_id?: string | null
          subscription_cleanup_enabled?: boolean
          updated_at?: string
          web_client_enabled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "workspaces_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      yahoo_signin_waitlist: {
        Row: {
          created_at: string
          notified_at: string | null
          provider: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          notified_at?: string | null
          provider: string
          user_id: string
        }
        Update: {
          created_at?: string
          notified_at?: string | null
          provider?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "yahoo_signin_waitlist_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      billing_funnel_by_workspace: {
        Row: {
          abandoned_checkout: boolean | null
          checkouts_completed: number | null
          checkouts_failed: number | null
          checkouts_started: number | null
          first_checkout_at: string | null
          first_paywall_at: string | null
          first_pricing_view_at: string | null
          first_upgrade_at: string | null
          paid_at: string | null
          paywall_hits: number | null
          plan: string | null
          plan_changes_unfinished: number | null
          plan_downgrades: number | null
          plan_upgrades: number | null
          pricing_views: number | null
          workspace_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      _app_base_url: { Args: Record<PropertyKey, never>; Returns: string }
      _erase_account: {
        Args: { p_source: string; p_user_id: string }
        Returns: Json
      }
      _functions_base_url: { Args: Record<PropertyKey, never>; Returns: string }
      accept_workspace_invite: {
        Args: { p_token_hash: string }
        Returns: {
          role: string
          workspace_id: string
          workspace_slug: string
        }[]
      }
      account_link_vouches: {
        Args: { p_data: Json; p_provider: string }
        Returns: boolean
      }
      acquire_imap_connection_lease: {
        Args: { p_key: string; p_max: number; p_ttl_seconds: number }
        Returns: string
      }
      activation_segments: {
        Args: { days?: number }
        Returns: {
          segment: string
          segment_index: number
          total_workspaces: number
          workspaces: number
        }[]
      }
      activity_log_retention_preview: {
        Args: { p_min_days?: number }
        Returns: {
          plan: string
          rows_kept_by_audit_floor: number
          rows_to_delete: number
          rows_total: number
          window_days: number
        }[]
      }
      activity_log_retention_window_days: {
        Args: { p_plan: string }
        Returns: number
      }
      activity_log_retention_workspace_windows: {
        Args: Record<PropertyKey, never>
        Returns: {
          days: number
          plan: string
          workspace_id: string
        }[]
      }
      activity_log_tool_is_read_only: {
        Args: { p_tool: string }
        Returns: boolean
      }
      agent_inbox_context: {
        Args: {
          p_catalog: boolean
          p_ids: string[]
          p_reminders: boolean
          p_selector: string
          p_user: string
          p_workspace: string
        }
        Returns: {
          due: number
          finished_at: string
          inbox_id: string
          reviewed_through: string
          shortcut_count: number
          shortcuts: Json
          started_at: string
          waiting: number
        }[]
      }
      air_growth: { Args: { p_days: number }; Returns: Json }
      air_growth_since: {
        Args: { p_days: number; p_since: string }
        Returns: Json
      }
      air_record_visit: {
        Args: {
          p_arm: string
          p_device: string
          p_landing: string
          p_source: string
          p_subject: string
        }
        Returns: string
      }
      approval_slack_shareable: {
        Args: { p_approval_id: string }
        Returns: boolean
      }
      approve_and_queue_send: {
        Args: {
          p_approval_id: string
          p_created_at?: string
          p_decided_at: string
          p_inbox_id?: string
          p_revision: number
          p_send_at: string
          p_user_id: string
          p_via: string
          p_workspace_id: string
        }
        Returns: boolean
      }
      auth_azure_email_verified: { Args: { p_data: Json }; Returns: boolean }
      auth_hook_before_user_created: { Args: { event: Json }; Returns: Json }
      auth_hook_custom_access_token: { Args: { event: Json }; Returns: Json }
      auth_hook_switch_on: { Args: { p_name: string }; Returns: boolean }
      auth_signup_refusal: { Args: { p_user: Json }; Returns: string }
      auth_token_refusal: {
        Args: { p_authentication_method: string; p_user_id: string }
        Returns: string
      }
      business_watch_inputs: { Args: { cutoff: string }; Returns: Json }
      check_inbox_review: {
        Args: {
          encrypted?: string
          i: string
          token: string
          u: string
          w: string
        }
        Returns: boolean
      }
      checkout_link_attach_session: {
        Args: {
          p_id: string
          p_session_expires_at: string
          p_session_id: string
        }
        Returns: string
      }
      checkout_link_complete: { Args: { p_id: string }; Returns: undefined }
      checkout_link_issue: {
        Args: {
          p_blocked_tool: string
          p_client_label: string
          p_id: string
          p_owner_user_id: string
          p_token_hash: string
          p_ttl_minutes?: number
          p_variant: string
          p_workspace_id: string
        }
        Returns: {
          expires_at: string
          id: string
          reused: boolean
        }[]
      }
      checkout_link_open: {
        Args: { p_token_hash: string }
        Returns: {
          billing_interval: string
          client_label: string
          completed_at: string
          expires_at: string
          first_open: boolean
          id: string
          owner_user_id: string
          plan_id: string
          stripe_session_expires_at: string
          stripe_session_id: string
          workspace_id: string
        }[]
      }
      checkout_link_readout: {
        Args: { p_since?: string }
        Returns: {
          checkout_sessions: number
          client_label: string
          completed: number
          links: number
          opened: number
          resumed: number
          variant: string
        }[]
      }
      claim_account_erasure_notices: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          claimed_at: string | null
          deleted_at: string
          email: string | null
          erased_at: string
          id: number
          last_error: string | null
          locale: string | null
          sent_at: string | null
          source: string
          status: string
          stripe_customer_ids: string[]
          stripe_outcome: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "account_erasure_notices"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_approval_request_notices: {
        Args: { p_limit?: number }
        Returns: {
          approval_id: string
          workspace_id: string
        }[]
      }
      claim_billing_emails: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          cancel_reason: string | null
          cancelled_at: string | null
          category: string | null
          claimed_at: string | null
          created_at: string
          id: number
          last_error: string | null
          payload: NonNullable<Json>
          period_start: string | null
          recipient: string
          recovered_by: string | null
          resend_id: string | null
          scope_key: string
          send_after: string
          sent_at: string | null
          stripe_customer_id: string | null
          template: string
          updated_at: string
          user_id: string | null
          workspace_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "billing_email_sends"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_due_triage_rule: {
        Args: { p_max_per_host?: number; p_prefer_inbox?: string }
        Returns: {
          action: NonNullable<Json>
          active_from: string | null
          api_key_id: string
          consecutive_failures: number
          created_at: string
          created_by: string | null
          deep_scan_floor: string | null
          deleted_at: string | null
          disabled_reason: string | null
          enabled: boolean
          filter: NonNullable<Json>
          id: string
          inbox_id: string
          include_past_mail: boolean
          interval_minutes: number
          last_run_at: string | null
          max_messages_per_run: number
          name: string
          next_run_at: string | null
          paused_reason: string | null
          paused_until: string | null
          running_since: string | null
          scan_drained_at: string | null
          updated_at: string
          workspace_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "triage_rules"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_forward_approval_notices: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          claimed_at: string | null
          created_at: string
          deadline: string
          error: string | null
          id: string
          kind: string
          no_approval_rule_id: string | null
          sent_at: string | null
          status: string
          triage_rule_id: string | null
          workspace_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "forward_approval_notices"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_inbox_review: { Args: Record<PropertyKey, never>; Returns: Json }
      claim_newsletter_checks: {
        Args: { p_limit?: number }
        Returns: {
          newsletter_id: string
        }[]
      }
      claim_newsletter_notices: {
        Args: { p_limit?: number }
        Returns: {
          notice: string
          request_id: string
          workspace_id: string
        }[]
      }
      claim_onboarding_welcome: {
        Args: { p_workspace_id: string }
        Returns: boolean
      }
      claim_usage_meter_note: {
        Args: {
          p_level: number
          p_period_start: string
          p_workspace_id: string
        }
        Returns: boolean
      }
      cleanup_internal_owner: {
        Args: { p_owner_id: string; p_workspace_id: string }
        Returns: boolean
      }
      connection_notice_clear: {
        Args: { p_clock?: string; p_inbox: string; p_user: string }
        Returns: boolean
      }
      connection_refused: {
        Args: { p_error: string; p_status: string }
        Returns: boolean
      }
      count_mobile_metric: {
        Args: {
          p_elapsed: string
          p_event: string
          p_intent: string
          p_platform: string
        }
        Returns: boolean
      }
      create_workspace: {
        Args: { p_name: string }
        Returns: {
          display_name: string
          id: string
          plan: string
          slug: string
        }[]
      }
      credential_inbox_scope: {
        Args: {
          p_inbox_ids: string[]
          p_user_id: string
          p_workspace_id: string
        }
        Returns: Json
      }
      credential_inbox_scope_for_key: {
        Args: { p_key_hash: string }
        Returns: Json
      }
      daily_send_brake_digest: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      default_inbox_visibility: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      dispatch_account_erasure_notices: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_activation_help: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_annual_renewal_reminder: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_approval_request_notices: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_billing_lifecycle: {
        Args: { p_mode?: string }
        Returns: undefined
      }
      dispatch_black_week_email: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_eur_launch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_first_30_days: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_forward_approval_notices: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_free_reset_email: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_inbox_alert: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_inbox_review: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_inbox_watch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_invoice_collection: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_morning_briefs: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_newsletters: {
        Args: never
        Returns: undefined
      }
      dispatch_onboarding_morning_brief: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_pass_expiry: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_paywall_followup: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_plan_ending_reminder: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_pro_price_notice: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_referrals: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_reminders: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_scheduled_sends: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_site_feed: { Args: { p_job: string }; Returns: undefined }
      dispatch_subscription_followup: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      dispatch_triage_rules: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      draft_lineage_record: {
        Args: {
          p_adopt?: boolean
          p_draft_id: string
          p_expected_revision?: number
          p_inbox_id: string
          p_line_id?: string
          p_seed_draft_id?: string
          p_workspace_id: string
          p_written_at?: string
          p_written_by: string
        }
        Returns: {
          contended: boolean
          recorded_line_id: string
          recorded_revision: number
        }[]
      }
      effective_workspace_plan: {
        Args: { p_workspace_id: string }
        Returns: {
          comped_scale: boolean
          plan: string
          pro_unlimited_inboxes: boolean
          referral_personal: boolean
          unlimited_inboxes: boolean
        }[]
      }
      emit_system_event: {
        Args: { p_event_type: string; p_payload: Json }
        Returns: undefined
      }
      enqueue_forward_approval_notices: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      enqueue_mobile_notice: {
        Args: {
          p_dedupe: string
          p_inbox: string
          p_kind: string
          p_user: string
          p_workspace: string
        }
        Returns: boolean
      }
      ensure_activity_log_partitions: {
        Args: { months_ahead?: number }
        Returns: undefined
      }
      erase_account_now: { Args: { p_user_id: string }; Returns: Json }
      experiment_assign: {
        Args: { p_key: string; p_subject_id: string; p_variant_id: string }
        Returns: string
      }
      experiment_has_variant: {
        Args: { p_variant_id: string; p_variants: Json }
        Returns: boolean
      }
      experiment_link_subject: {
        Args: {
          p_subject_id: string
          p_user_id: string
          p_workspace_id: string
        }
        Returns: undefined
      }
      experiment_stats: {
        Args: { p_key: string }
        Returns: {
          assigned: number
          converted: number
          retained: number
          retention_eligible: number
          signed_up: number
          variant_id: string
        }[]
      }
      experiment_variants_valid: {
        Args: { p_variants: Json }
        Returns: boolean
      }
      expire_newsletter_requests: {
        Args: never
        Returns: number
      }
      expire_workspace_invites: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      finalize_action_usage_reservation: {
        Args: { p_reservation_id: string; p_succeeded: boolean }
        Returns: boolean
      }
      finalize_assistant_run: {
        Args: {
          p_cost_micro_usd: number
          p_input_tokens: number
          p_model: string
          p_output_tokens: number
          p_reservation_id: string
        }
        Returns: boolean
      }
      free_action_grace_ends_at: {
        Args: { p_created_at: string }
        Returns: string
      }
      get_current_user_sessions: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          id: string
          ip: string
          not_after: string
          refreshed_at: string
          updated_at: string
          user_agent: string
        }[]
      }
      get_workspace_acquisition_summary: {
        Args: { p_dimension?: string; p_min_bucket?: number; p_since?: string }
        Returns: {
          bucket: string
          workspace_count: number
        }[]
      }
      get_workspace_members: {
        Args: { p_workspace_id: string }
        Returns: {
          avatar_url: string
          display_name: string
          email: string
          joined_at: string
          role: string
          user_id: string
        }[]
      }
      gmail_oauth_cap_summary: {
        Args: Record<PropertyKey, never>
        Returns: {
          active: number
          distinct_ever: number
          first_grant_at: string
          google_reported_at: string
          google_reported_users: number
          grants_last_30d: number
          grants_last_60d: number
          live: number
        }[]
      }
      gmail_oauth_grant_series: {
        Args: Record<PropertyKey, never>
        Returns: {
          cumulative_grants: number
          month: string
          new_grants: number
        }[]
      }
      grant_referral_personal: {
        Args: { p_days?: number; p_reason?: string; p_user_id: string }
        Returns: string
      }
      growth_acquisition_channels: {
        Args: { p_days?: number }
        Returns: {
          activated: number
          paying: number
          returned: number
          signups: number
          source: string
        }[]
      }
      growth_activation_funnel: {
        Args: { p_days: number }
        Returns: {
          stage: string
          stage_index: number
          workspaces: number
        }[]
      }
      growth_active_workspaces: {
        Args: { p_days: number }
        Returns: {
          active_days: number
          calls: number
          client: string
          created_at: string
          errors: number
          inboxes: number
          is_comped: boolean
          last_active_at: string
          owner_email: string
          plan: string
          providers: string
          sessions: number
          successes: number
          value_activated_at: string
          workspace_id: string
          workspace_name: string
        }[]
      }
      growth_activity_rollup_refresh: {
        Args: { p_from?: string }
        Returns: number
      }
      growth_billing_metrics: {
        Args: {
          p_days: number
          p_internal_domains: string[]
          p_internal_emails: string[]
        }
        Returns: {
          abandoned: number
          checkout_completed: number
          checkout_failed: number
          checkout_started: number
          internal_excluded: number
          last_completed_at: string
          plan_downgraded: number
          plan_upgraded: number
          portal_opened: number
          pricing_viewed: number
          recent: number
          recent_paid: number
          total: number
          total_paid: number
        }[]
      }
      growth_call_window: {
        Args: { p_profile: boolean; p_since: string }
        Returns: {
          affected: number
          calls: number
          errors: number
          rest_calls: number
          rest_errors: number
          rest_successes: number
          successes: number
          worst_errors: number
        }[]
      }
      growth_client_family: { Args: { p_client_name: string }; Returns: string }
      growth_client_mix: {
        Args: Record<PropertyKey, never>
        Returns: {
          client: string
          workspaces: number
        }[]
      }
      growth_cohort_retention: {
        Args: { p_weeks: number }
        Returns: {
          cohort_size: number
          cohort_week: string
          retained: number
          week_index: number
        }[]
      }
      growth_daily_metrics: {
        Args: { p_days: number }
        Returns: {
          active_28d: number
          active_7d: number
          calls: number
          day: string
          errors: number
          new_workspaces: number
          rate_limited: number
          successes: number
          technical_activations: number
          value_activations: number
        }[]
      }
      growth_draft_card_daily: {
        Args: {
          p_days: number
          p_internal_domains?: string[]
          p_internal_emails?: string[]
        }
        Returns: {
          day: string
          drafted: number
          hidden: number
          saved: number
          sent_agent: number
          sent_card: number
        }[]
      }
      growth_draft_card_reach: {
        Args: { p_internal_domains?: string[]; p_internal_emails?: string[] }
        Returns: {
          enabled: number
          enabled_inboxes: number
          hidden_inboxes: number
          hidden_workspaces: number
          workspaces: number
        }[]
      }
      growth_draft_card_stats: {
        Args: {
          p_days: number
          p_internal_domains?: string[]
          p_internal_emails?: string[]
          p_release_at?: string
        }
        Returns: {
          calls: number
          card_workspaces: number
          deleted_agent: number
          deleted_card: number
          drafted: number
          drafted_card: number
          eligible_card: number
          eligible_plain: number
          errors: number
          family: string
          hidden: number
          lines: number
          lines_listed: number
          mature_lines: number
          mature_listed: number
          period: string
          returned_card: number
          returned_plain: number
          saved: number
          sent_agent: number
          sent_card: number
          w_calls: number
          w_deleted: number
          w_errors: number
          w_lines: number
          w_lines_listed: number
          w_mature: number
          w_mature_listed: number
          w_sent_day: number
          w_sent_day_listed: number
          w_touched: number
          w_touched_listed: number
          workspaces: number
        }[]
      }
      growth_engagement_bands: {
        Args: { p_days: number }
        Returns: {
          band: string
          metric: string
          workspaces: number
        }[]
      }
      growth_error_breakdown: {
        Args: { p_days: number }
        Returns: {
          calls: number
          error_code: string
          failures: number
          tool_name: string
        }[]
      }
      growth_heard_about: {
        Args: { p_internal_domains?: string[]; p_internal_emails?: string[] }
        Returns: {
          answer: string
          paid: number
          workspaces: number
        }[]
      }
      growth_inbox_distribution: {
        Args: Record<PropertyKey, never>
        Returns: {
          band: string
          band_index: number
          capped: number
          exempt: number
          paid: number
        }[]
      }
      growth_inbox_label: {
        Args: { p_provider: string; p_service: string }
        Returns: string
      }
      growth_inbox_settings_breakdown: {
        Args: {
          p_days: number
          p_internal_domains?: string[]
          p_internal_emails?: string[]
        }
        Returns: {
          event: string
          events: number
          outcome: string
          setting: string
          workspaces: number
        }[]
      }
      growth_inbox_settings_daily: {
        Args: {
          p_days: number
          p_internal_domains?: string[]
          p_internal_emails?: string[]
        }
        Returns: {
          day: string
          loads_failed: number
          open_workspaces: number
          opens: number
          saves_failed: number
          saves_ok: number
        }[]
      }
      growth_is_internal_email:
        | { Args: { p_email: string }; Returns: boolean }
        | {
            Args: {
              p_email: string
              p_internal_domains: string[]
              p_internal_emails: string[]
            }
            Returns: boolean
          }
      growth_lifecycle_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          active_28d: number
          active_7d: number
          at_risk: number
          one_and_done: number
          value_activated: number
        }[]
      }
      growth_mail_relay_daily: {
        Args: { p_days: number }
        Returns: {
          day: string
          host_refused: number
          ok: number
          relay_down: number
        }[]
      }
      growth_mail_relay_hosts: {
        Args: { p_days: number }
        Returns: {
          avg_ms: number
          candidate_direct_successes: number
          candidate_refused: boolean
          candidate_rescues: number
          connections: number
          first_learned_at: string
          host: string
          host_refused: number
          last_at: string
          last_failure: string
          last_failure_at: string
          learned: boolean
          learned_expires_at: string
          learned_source: string
          ok: number
          protocol: string
          relay_down: number
          routes: string
        }[]
      }
      growth_mobile_usage: {
        Args: {
          p_days: number
          p_internal_domains?: string[]
          p_internal_emails?: string[]
          p_since: string
        }
        Returns: Json
      }
      growth_oauth_abandonment: {
        Args: Record<PropertyKey, never>
        Returns: {
          abandoned: number
          connected: number
          provider: string
        }[]
      }
      growth_onboarding_arms: {
        Args: { p_internal_domains?: string[]; p_internal_emails?: string[] }
        Returns: {
          assigned: number
          completed: number
          connect_failed_ws: number
          connect_ws: number
          convert: string
          draft_3d: number
          first_assigned_at: string
          flow: string
          habit_7d: number
          inbox_1d: number
          mature_1d: number
          mature_30d: number
          mature_3d: number
          mature_7d: number
          paid_30d: number
          paid_any: number
          value_1d: number
        }[]
      }
      growth_onboarding_daily: {
        Args: {
          p_days: number
          p_internal_domains?: string[]
          p_internal_emails?: string[]
        }
        Returns: {
          convert_off: number
          convert_on: number
          created: number
          day: string
          flow_control: number
          flow_new: number
          mature_1d: number
          value_1d: number
        }[]
      }
      growth_onboarding_steps: {
        Args: { p_internal_domains?: string[]; p_internal_emails?: string[] }
        Returns: {
          category: string
          convert: string
          flow: string
          stage: string
          workspaces: number
        }[]
      }
      growth_people_counts: {
        Args: {
          p_days?: number
          p_internal_domains?: string[]
          p_internal_emails?: string[]
        }
        Returns: {
          activated_users: number
          active_users: number
          active_users_7d: number
          internal_users: number
          new_users: number
          prev_active_users: number
          prev_new_users: number
          total_users: number
          total_users_prior: number
        }[]
      }
      growth_projection_people: {
        Args: { p_ages: number[]; p_from: string }
        Returns: Json
      }
      growth_provider_funnel: {
        Args: { p_days: number }
        Returns: {
          attempts: number
          failures: number
          provider: string
          successes: number
          top_error: string
          workspaces_attempted: number
          workspaces_connected: number
        }[]
      }
      growth_provider_mix: {
        Args: Record<PropertyKey, never>
        Returns: {
          inboxes: number
          provider: string
        }[]
      }
      growth_public_tool_name: {
        Args: { p_tool_name: string }
        Returns: string
      }
      growth_retention_curve: {
        Args: {
          p_internal_domains?: string[]
          p_internal_emails?: string[]
          p_weeks: number
        }
        Returns: {
          eligible: number
          retained: number
          week_index: number
        }[]
      }
      growth_revenue_counts: {
        Args: { p_internal_domains?: string[]; p_internal_emails?: string[] }
        Returns: {
          comped_owners: number
          comped_workspaces: number
          free_workspaces: number
          internal_paying_workspaces: number
          internal_workspaces: number
          paying_owners: number
          paying_personal: number
          paying_scale: number
          paying_solo: number
          paying_workspaces: number
        }[]
      }
      growth_signup_pace: {
        Args: {
          p_days?: number
          p_internal_domains?: string[]
          p_internal_emails?: string[]
        }
        Returns: {
          as_of: string
          by_now: number
          day: string
          new_users: number
        }[]
      }
      growth_signup_trend: {
        Args: {
          p_internal_domains?: string[]
          p_internal_emails?: string[]
          p_weeks?: number
        }
        Returns: {
          as_of: string
          by_now: number
          week_start: string
          workspaces: number
        }[]
      }
      growth_upgrade_pressure: {
        Args: { p_free_inbox_cap?: number }
        Returns: {
          at_ceiling: number
          at_ceiling_activated: number
          capped_activated: number
          capped_workspaces: number
          comped_workspaces: number
          grandfathered_over_free: number
          grandfathered_workspaces: number
          paid_workspaces: number
        }[]
      }
      growth_usage_cap_overview: {
        Args: {
          p_internal_domains?: string[]
          p_internal_emails?: string[]
          p_window_days?: number
        }
        Returns: {
          capped: number
          capped_eligible: number
          capped_retained: number
          email_100_queued: number
          email_100_sent: number
          email_80_queued: number
          email_80_sent: number
          email_pause_queued: number
          email_pause_sent: number
          exempt_early: number
          exempt_support: number
          funnel_capped: number
          funnel_checkout_completed: number
          funnel_checkout_started: number
          funnel_pricing_viewed: number
          half: number
          in_grace: number
          metered: number
          pauses_window: number
          refusals_window: number
          refused_workspaces_window: number
          rules_paused_now: number
          uncapped_eligible: number
          uncapped_retained: number
          under_half: number
          warn: number
          workspaces_paused_now: number
        }[]
      }
      growth_usage_cap_states: {
        Args: { p_internal_domains?: string[]; p_internal_emails?: string[] }
        Returns: {
          cap: number
          created_at: string
          grace_ends_at: string
          owner_email: string
          owner_id: string
          period_end: string
          period_start: string
          plan: string
          remaining: number
          state: string
          used: number
          workspace_id: string
          workspace_name: string
        }[]
      }
      growth_usage_cap_workspaces: {
        Args: { p_internal_domains?: string[]; p_internal_emails?: string[] }
        Returns: {
          cap: number
          created_at: string
          emails_queued: string
          emails_sent: string
          last_action_at: string
          owner_domain: string
          owner_email: string
          owner_id: string
          paused_rules: number
          period_end: string
          period_start: string
          refusals: number
          remaining: number
          state: string
          used: number
          workspace_id: string
          workspace_name: string
        }[]
      }
      growth_usage_volume: {
        Args: { p_days?: number; p_meter_version?: number }
        Returns: {
          billable_actions: number
          billable_workspaces: number
          cap_hit_workspaces: number
          cap_rejections: number
          total_workspaces: number
        }[]
      }
      growth_user_activity: {
        Args: { p_days: number; p_user_id: string }
        Returns: {
          calls: number
          day: string
          failures: number
          successes: number
        }[]
      }
      growth_user_directory: {
        Args: { p_days: number; p_limit: number; p_user_id: string }
        Returns: {
          acquisition_landing_path: string
          acquisition_locale: string
          acquisition_referrer: string
          acquisition_source: string
          acquisition_utm_campaign: string
          acquisition_utm_medium: string
          acquisition_utm_source: string
          active_days: number
          api_keys: number
          avatar_url: string
          billing_plan: string
          calls: number
          current_period_end: string
          display_name: string
          email: string
          first_credential_created_at: string
          first_credential_method: string
          first_inbox_connected_at: string
          first_inbox_provider: string
          first_tool_client: string
          first_tool_name: string
          first_tool_used_at: string
          grandfathered: boolean
          inboxes: number
          inboxes_broken: number
          is_comped: boolean
          is_internal: boolean
          key_last_used_at: string
          last_active_at: string
          memberships: number
          onboarding_client: string
          onboarding_stage: string
          paywall_hits: number
          plan: string
          primary_workspace_id: string
          primary_workspace_name: string
          primary_workspace_slug: string
          providers: string
          signed_up_at: string
          stripe_customer_id: string
          subscription_status: string
          successes: number
          total_rows: number
          unlimited_inboxes: boolean
          unsubscribed_at: string
          unsubscribed_categories: string[]
          user_id: string
          value_activated_at: string
          workspaces: number
        }[]
      }
      growth_user_errors: {
        Args: { p_days: number; p_user_id: string }
        Returns: {
          calls: number
          error_code: string
          last_at: string
          tool_name: string
        }[]
      }
      growth_user_inboxes: {
        Args: { p_days: number; p_user_id: string }
        Returns: {
          calls: number
          created_at: string
          deleted_at: string
          display_name: string
          email_address: string
          inbox_id: string
          last_error: string
          last_sync_at: string
          last_used_at: string
          provider: string
          send_approval_required: boolean
          signature_enabled: boolean
          status: string
          successes: number
          workspace_id: string
          workspace_name: string
        }[]
      }
      growth_user_signup_days: {
        Args: {
          p_days?: number
          p_internal_domains?: string[]
          p_internal_emails?: string[]
        }
        Returns: {
          activated_users: number
          cumulative_users: number
          day: string
          new_users: number
        }[]
      }
      growth_user_timeline: {
        Args: { p_limit: number; p_user_id: string }
        Returns: {
          detail: string
          kind: string
          occurred_at: string
          title: string
          tone: string
        }[]
      }
      growth_user_tools: {
        Args: { p_days: number; p_user_id: string }
        Returns: {
          calls: number
          failures: number
          last_used_at: string
          median_ms: number
          successes: number
          tool_name: string
        }[]
      }
      growth_user_workspaces: {
        Args: { p_days: number; p_user_id: string }
        Returns: {
          acquisition_landing_path: string
          acquisition_referrer: string
          acquisition_source: string
          acquisition_utm_campaign: string
          acquisition_utm_medium: string
          acquisition_utm_source: string
          api_keys: number
          calls: number
          created_at: string
          credential_created_at: string
          deleted_at: string
          first_tool_used_at: string
          grandfathered: boolean
          inbox_connected_at: string
          inboxes: number
          last_active_at: string
          members: number
          name: string
          onboarding_stage: string
          plan: string
          role: string
          slug: string
          successes: number
          value_activated_at: string
          workspace_id: string
        }[]
      }
      growth_utilization_bands: {
        Args: { p_caps: Json; p_meter_version?: number }
        Returns: {
          band: string
          workspaces: number
        }[]
      }
      growth_window_sessions: {
        Args: { p_first_starts: boolean[]; p_starts: number[] }
        Returns: number
      }
      homepage_air_growth: { Args: { p_days: number }; Returns: Json }
      inbox_access_level: {
        Args: { p_inbox_id: string; p_user_id: string }
        Returns: string
      }
      inbox_alert_candidates: {
        Args: { p_lookback_days?: number }
        Returns: {
          acquisition_locale: string
          email_address: string
          error_row_at: string
          first_auth_failed_at: string
          imap_host: string
          inbox_id: string
          inbox_status: string
          last_auth_failed_at: string
          last_closed_at: string
          last_error: string
          last_success_at: string
          owner_email: string
          owner_id: string
          plan: string
          provider: string
          service: string
          workspace_id: string
        }[]
      }
      inbox_alert_readout: {
        Args: Record<PropertyKey, never>
        Returns: {
          arm: string
          breaks: number
          first_failed: number
          first_sent: number
          mature: number
          reconnected_7d: number
          reconnected_7d_mature: number
          reconnected_any: number
          second_rows: number
          still_open: number
          workspaces: number
        }[]
      }
      inbox_autofill_scoreboard: {
        Args: { p_days?: number }
        Returns: {
          lookups: number
          result: string
          source: string
          suggested: boolean
          surface: string
        }[]
      }
      inbox_folder_overrides_valid: {
        Args: { overrides: Json }
        Returns: boolean
      }
      inbox_growth: { Args: Record<PropertyKey, never>; Returns: Json }
      inbox_level_of: {
        Args: {
          p_everyone_access: string
          p_grant: string
          p_owner_user_id: string
          p_user_id: string
          p_visibility: string
        }
        Returns: string
      }
      inbox_reader_ids: { Args: { p_inbox_id: string }; Returns: string[] }
      inbox_reply_shared: { Args: { p_inbox_id: string }; Returns: boolean }
      inbox_review_settings: {
        Args: { change_setting: boolean; target: string; u: string; w: string }
        Returns: Json
      }
      inbox_send_allowed: {
        Args: { p_inbox_id: string; p_user_id: string }
        Returns: boolean
      }
      inbox_visible_to: {
        Args: { p_inbox_id: string; p_user_id: string }
        Returns: boolean
      }
      internal_account_domains: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      internal_account_emails: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      invoice_auto_allowed: {
        Args: {
          p_inbox: string
          p_revision?: string
          p_user: string
          p_workspace: string
        }
        Returns: boolean
      }
      invoice_growth: { Args: { p_days: number }; Returns: Json }
      invoice_plan: { Args: { p_workspace: string }; Returns: string }
      invoice_status: {
        Args: { p_inbox: string; p_user: string; p_workspace: string }
        Returns: Json
      }
      invoke_outlook_token_refresh: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      invoke_synthetic_monitor: {
        Args: { controlled_failure?: boolean; mode: string }
        Returns: undefined
      }
      is_invoice_recipient_list: {
        Args: { emails: string[] }
        Returns: boolean
      }
      learn_mail_relay_host: {
        Args: {
          p_host: string
          p_protocol: string
          p_reason: string
          p_runtime: string
        }
        Returns: boolean
      }
      lease_inbox_watches: {
        Args: { p_lease_seconds?: number; p_limit?: number }
        Returns: {
          failure_count: number
          folders: Json
          inbox_id: string
          inbox_last_error: string
          last_checked_at: string
          lease_id: string
          mail_host: string
          provider: string
          workspace_id: string
        }[]
      }
      lease_webhook_deliveries: {
        Args: { p_lease_seconds?: number; p_limit?: number }
        Returns: {
          attempt: number
          backoff_until: string
          created_at: string
          delivery_id: string
          endpoint_enabled: boolean
          endpoint_id: string
          event_id: string
          inbox_id: string
          inbox_last_error: string
          lease_id: string
          mail_host: string
          message_count: number
          message_ids: string[]
          payload_mode: string
          plan_allowed: boolean
          provider: string
          secret_ciphertext: string
          url: string
          workspace_id: string
        }[]
      }
      make_inbox_personal: {
        Args: { p_actor: string; p_inbox_id: string; p_new_owner: string }
        Returns: Json
      }
      mark_synthetic_monitor_incident_alerted: {
        Args: { p_incident_id: string }
        Returns: undefined
      }
      mark_synthetic_monitor_recovery_alerted: {
        Args: { p_incident_id: string }
        Returns: undefined
      }
      mask_email_address: { Args: { p_email: string }; Returns: string }
      mcp_tools_call_gate: {
        Args: {
          p_include_allowance: boolean
          p_key_hash: string
          p_key_window_starts: string[]
          p_meter_version: number
          p_reserve_tool_name: string
          p_workspace_window_start: string
        }
        Returns: Json
      }
      mcp_tools_call_preflight: {
        Args: {
          p_include_allowance: boolean
          p_key_hash: string
          p_key_window_starts: string[]
          p_workspace_window_start: string
        }
        Returns: Json
      }
      mobile_browser_handoff: {
        Args: { p_key: string; p_sealed: string }
        Returns: string
      }
      mobile_device_alert: { Args: { p_data: Json }; Returns: Json }
      mobile_notice: {
        Args: { p_data: Json; p_operation: string }
        Returns: Json
      }
      mobile_push: {
        Args: { p_data: Json; p_operation: string }
        Returns: Json
      }
      mobile_push_follow: { Args: { p_data: Json }; Returns: boolean }
      move_member_mailboxes_on_leave: {
        Args: { p_user_id: string; p_workspace_id: string }
        Returns: Json
      }
      my_has_password: { Args: Record<PropertyKey, never>; Returns: boolean }
      my_inbox_access: {
        Args: Record<PropertyKey, never>
        Returns: {
          access: string
          inbox_id: string
        }[]
      }
      my_inboxes_connected_elsewhere: {
        Args: Record<PropertyKey, never>
        Returns: {
          inbox_id: string
        }[]
      }
      my_other_accounts: {
        Args: Record<PropertyKey, never>
        Returns: {
          held_count: number
          mailbox_count: number
          masked_email: string
          match: string
          paid: boolean
        }[]
      }
      my_referral_summary: {
        Args: Record<PropertyKey, never>
        Returns: {
          attached_at: string
          entitlement_until: string
          id: string
          qualified_at: string
          qualifies_at: string
          reward_cents: number
          reward_kind: string
          status: string
        }[]
      }
      my_sendable_inbox_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      my_visible_inbox_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      my_workspace_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      next_support_ticket_ref: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      no_approval_address_digests: {
        Args: { p_recipients: string[] }
        Returns: Json
      }
      no_approval_auto_decide: {
        Args: {
          p_approval_id: string
          p_message_date: string
          p_recipients: string[]
          p_revision: number
          p_sender_verdict: string
        }
        Returns: Json
      }
      no_approval_automation_as_shown: {
        Args: {
          p_expected: Json
          p_lock: boolean
          p_triage_rule_id: string
          p_workspace_id: string
        }
        Returns: boolean
      }
      no_approval_evaluate: {
        Args: {
          p_check_limit?: boolean
          p_message_date?: string
          p_recipients: string[]
          p_sender_verdict?: string
          p_triage_rule_id: string
        }
        Returns: Json
      }
      no_approval_log: {
        Args: {
          p_changes: Json
          p_event: string
          p_rule_id: string
          p_user_id: string
          p_workspace_id: string
        }
        Returns: undefined
      }
      no_approval_note_send_result: {
        Args: { p_approval_id: string; p_ok: boolean }
        Returns: undefined
      }
      no_approval_pause_all: {
        Args: { p_paused: boolean; p_workspace_id: string }
        Returns: boolean
      }
      no_approval_recheck: {
        Args: { p_approval_id: string; p_recipients: string[] }
        Returns: Json
      }
      no_approval_recipients_valid: {
        Args: { p_recipients: string[] }
        Returns: boolean
      }
      no_approval_require_manager: {
        Args: { p_workspace_id: string }
        Returns: string
      }
      no_approval_return_to_waiting: {
        Args: {
          p_approval_id: string
          p_reason: string
          p_scheduled_send_id: string
        }
        Returns: boolean
      }
      no_approval_rule_confirm: {
        Args: {
          p_rule_id: string
          p_triage_rule_id: string
          p_workspace_id: string
        }
        Returns: boolean
      }
      no_approval_rule_confirm_as_shown: {
        Args: {
          p_expected: Json
          p_rule_id: string
          p_triage_rule_id: string
          p_workspace_id: string
        }
        Returns: boolean
      }
      no_approval_rule_delete: {
        Args: { p_rule_id: string; p_workspace_id: string }
        Returns: boolean
      }
      no_approval_rule_from_forward: {
        Args: {
          p_check_only: boolean
          p_daily_limit: number
          p_expected: Json
          p_name: string
          p_recipients: string[]
          p_time_zone: string
          p_triage_rule_id: string
          p_workspace_id: string
        }
        Returns: Json
      }
      no_approval_rule_save: {
        Args: {
          p_automation_ids: string[]
          p_daily_limit: number
          p_enabled: boolean
          p_inbox_ids: string[]
          p_name: string
          p_recipients: string[]
          p_rule_id: string
          p_scope: string
          p_time_zone: string
          p_verified_senders_only: boolean
          p_workspace_id: string
        }
        Returns: string
      }
      no_approval_rule_save_as_shown: {
        Args: {
          p_automation_ids: string[]
          p_daily_limit: number
          p_enabled: boolean
          p_inbox_ids: string[]
          p_name: string
          p_recipients: string[]
          p_rule_id: string
          p_scope: string
          p_shown: Json
          p_time_zone: string
          p_verified_senders_only: boolean
          p_workspace_id: string
        }
        Returns: string
      }
      no_approval_rules_overview: {
        Args: { p_workspace_id: string }
        Returns: Json
      }
      no_approval_workspace_coverage: {
        Args: { p_workspace_id: string }
        Returns: {
          reason: string
          rule_names: string[]
          runs_without_approval: boolean
          triage_rule_id: string
        }[]
      }
      onboarding_convert_on: {
        Args: { p_workspace_id: string }
        Returns: boolean
      }
      openai_api_keys: {
        Args: Record<PropertyKey, never>
        Returns: {
          api_key_id: string
          family: string
          workspace_id: string
        }[]
      }
      openai_client_family: {
        Args: { p_client_name: string; p_key_name?: string }
        Returns: string
      }
      openai_plugin_daily: {
        Args: { p_days?: number; p_end_day?: string }
        Returns: {
          active_workspaces: number
          chatgpt_active: number
          chatgpt_signups: number
          codex_active: number
          day: string
          first_call_within_24h: number
          inbox_within_24h: number
          install_workspaces: number
          installs: number
          openai_active: number
          openai_calls: number
          openai_error_rate: number
          openai_errors: number
          openai_free_cap_hits: number
          paid_now: number
          signups: number
        }[]
      }
      openai_plugin_window: {
        Args: { p_from: string; p_to: string }
        Returns: {
          active_workspaces: number
          chatgpt_active: number
          codex_active: number
          openai_active: number
          openai_calls: number
          openai_errors: number
        }[]
      }
      outbound_send_gate: {
        Args: {
          p_commit: boolean
          p_content_hash: string
          p_daily_limit: number
          p_fanout_limit: number
          p_fanout_window_ms: number
          p_human_approved: boolean
          p_inbox_id: string
          p_messages: number
          p_recipient_hashes: string[]
          p_workspace_id: string
        }
        Returns: Json
      }
      outbound_send_refusal:
        | {
            Args: {
              p_inbox_id: string
              p_pause_ms: number
              p_threshold: number
              p_window_ms: number
              p_workspace_id: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_inbox_id: string
              p_message_key: string
              p_pause_ms: number
              p_threshold: number
              p_window_ms: number
              p_workspace_id: string
            }
            Returns: Json
          }
      personal_inbox_memory: {
        Args: {
          p_action: string
          p_id?: string
          p_inbox: string
          p_payload?: string
          p_user: string
          p_workspace: string
        }
        Returns: Json
      }
      purge_activity_log_batch: {
        Args: { p_limit?: number; p_min_days?: number }
        Returns: number
      }
      purge_attachment_upload_rows: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_client_events: { Args: Record<PropertyKey, never>; Returns: number }
      purge_deleted_accounts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      purge_disconnected_inboxes: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      purge_operational_history: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      purge_outbound_send_events: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      purge_send_history: { Args: Record<PropertyKey, never>; Returns: Json }
      purge_support_history: { Args: Record<PropertyKey, never>; Returns: Json }
      purge_workspace_audit_events_batch: {
        Args: { p_limit?: number; p_min_days?: number }
        Returns: number
      }
      push_recipients: {
        Args: { p_inbox_id: string }
        Returns: {
          auth: string
          endpoint: string
          p256dh: string
          payload_mode: string
          quiet_end: number
          quiet_start: number
          quiet_timezone: string
          subscription_id: string
          user_id: string
        }[]
      }
      queue_connection_notices: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      queued_rule_forwards: {
        Args: { p_workspace_id: string }
        Returns: number
      }
      rate_limit_check: {
        Args: { p_key: string; p_max_count: number; p_window_ms: number }
        Returns: boolean
      }
      record_business_founder_place: {
        Args: {
          p_interval: string
          p_owner_id: string
          p_subscription_id: string
        }
        Returns: boolean
      }
      record_inbox_cap_event: {
        Args: {
          p_cap: number
          p_inbox_count: number
          p_plan: string
          p_workspace_id: string
        }
        Returns: undefined
      }
      record_mail_relay_use: {
        Args: {
          p_detail?: string
          p_host: string
          p_ms: number
          p_outcome: string
          p_protocol: string
          p_route: string
          p_runtime: string
        }
        Returns: undefined
      }
      record_push_results: {
        Args: { p_failed: string[]; p_gone: string[]; p_sent: string[] }
        Returns: undefined
      }
      record_signup_marketing_consent: {
        Args: { p_source: string; p_user_id: string }
        Returns: boolean
      }
      record_synthetic_monitor_failure: {
        Args: {
          p_failed_step: string
          p_failure_class: string
          p_fingerprint: string
          p_run_id: string
        }
        Returns: {
          fingerprint: string
          id: string
          should_alert: boolean
        }[]
      }
      record_usage_limit_event: {
        Args: {
          p_cap: number
          p_meter_version: number
          p_period_start: string
          p_plan: string
          p_used_actions: number
          p_workspace_id: string
        }
        Returns: boolean
      }
      record_webhook_attempt: {
        Args: {
          p_abandon_code?: string
          p_delivery_id: string
          p_error_code: string
          p_lease_id: string
          p_max_failing_seconds: number
          p_max_failures: number
          p_next_at: string
          p_ok: boolean
          p_response_code: number
        }
        Returns: {
          endpoint_disabled: boolean
          endpoint_id: string
        }[]
      }
      release_imap_connection_lease: {
        Args: { p_id: string }
        Returns: undefined
      }
      reply_thread_recent: {
        Args: {
          p_api_key_id: string
          p_inbox_id: string
          p_since: string
          p_thread_hash: string
          p_user_id: string
        }
        Returns: Json
      }
      reply_thread_record: {
        Args: {
          p_api_key_id: string
          p_inbox_id: string
          p_thread_hash: string
          p_user_id: string
          p_workspace_id: string
        }
        Returns: undefined
      }
      report_imap_connection_refused: {
        Args: { p_cap_seconds: number; p_id: string }
        Returns: undefined
      }
      reserve_action_usage: {
        Args: {
          p_cap: number
          p_meter_version: number
          p_period_end: string
          p_period_start: string
          p_tool_name: string
          p_workspace_id: string
        }
        Returns: {
          allowed: boolean
          reservation_id: string
          used_actions: number
        }[]
      }
      reserve_assistant_run: {
        Args: { p_user_id: string; p_workspace_id: string }
        Returns: {
          allowed: boolean
          cap: number
          max_tokens_per_run: number
          period_end: string
          period_start: string
          plan: string
          remaining: number
          reservation_id: string
          used: number
        }[]
      }
      resolve_synthetic_monitor_incidents: {
        Args: { p_run_id: string }
        Returns: {
          fingerprint: string
          id: string
          should_recover: boolean
        }[]
      }
      review_owner: {
        Args: { i: string; u: string; w: string }
        Returns: boolean
      }
      revoke_dormant_oauth_grants: {
        Args: { p_dry_run?: boolean; p_idle_days?: number }
        Returns: {
          access_tokens_revoked: number
          grants_selected: number
          refresh_tokens_revoked: number
        }[]
      }
      revoke_user_session: {
        Args: { p_session_id: string }
        Returns: {
          revoked_session_id: string
        }[]
      }
      scheduled_sends_operator_workspace_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      scrub_legacy_activity_log_client_info: {
        Args: { p_blocks?: number }
        Returns: Json
      }
      set_inbox_access: {
        Args: {
          p_actor: string
          p_everyone: string
          p_grants: Json
          p_inbox_id: string
          p_set_everyone: boolean
        }
        Returns: Json
      }
      signup_method_category: { Args: { p_provider: string }; Returns: string }
      signup_scoreboard: {
        Args: Record<PropertyKey, never>
        Returns: {
          internal_excluded: number
          last_24h: number
          last_7d: number
          total: number
        }[]
      }
      site_feed_emails_handled: {
        Args: { p_internal_emails?: string[] }
        Returns: number
      }
      sso_admin_test_sign_in_seen: {
        Args: { p_connection_id: string }
        Returns: boolean
      }
      sso_admin_workspace_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      sso_enforced_connection_for_email: {
        Args: { p_email: string }
        Returns: {
          connection_id: string
          owner_id: string
          supabase_sso_provider_id: string
          workspace_id: string
        }[]
      }
      sso_is_consumer_domain: { Args: { p_domain: string }; Returns: boolean }
      sso_provider_for_domain: { Args: { p_domain: string }; Returns: string }
      sso_sign_in_required: { Args: { p_email: string }; Returns: boolean }
      sync_inbox_watch_state: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      transfer_workspace_ownership: {
        Args: { p_new_owner_id: string; p_workspace_id: string }
        Returns: Json
      }
      triage_rule_fingerprint: {
        Args: {
          p_action: Json
          p_api_key_id: string
          p_filter: Json
          p_inbox_id: string
        }
        Returns: string
      }
      triage_runs_with_results: {
        Args: {
          p_before?: string
          p_found?: boolean
          p_limit: number
          p_rule_ids: string[]
        }
        Returns: {
          action: string
          completed_at: string
          error_code: string
          failed: number
          id: string
          matched: number
          queued: number
          rule_id: string
          started_at: string
          status: string
          succeeded: number
        }[]
      }
      try_timestamptz: { Args: { p_value: string }; Returns: string }
      usage_month_summary: {
        Args: { p_since: string; p_workspace_id: string }
        Returns: {
          drafts: number
          reads: number
          sends: number
        }[]
      }
      user_active_pass: {
        Args: { p_user: string }
        Returns: {
          ends_at: string
        }[]
      }
      user_inbox_levels: {
        Args: { p_user_id: string; p_workspace_id: string }
        Returns: {
          access: string
          inbox_id: string
        }[]
      }
      visible_inbox_ids: {
        Args: { p_user_id: string; p_workspace_id: string }
        Returns: string[]
      }
      webhook_capped_inboxes: {
        Args: { p_workspace_id?: string }
        Returns: {
          inbox_id: string
          workspace_id: string
        }[]
      }
      webhook_enqueue_event: {
        Args: {
          p_event_id: string
          p_inbox_id: string
          p_message_count: number
          p_message_ids: string[]
        }
        Returns: number
      }
      webhook_has_targets: { Args: { p_inbox_id: string }; Returns: boolean }
      webhooks_plan_allowed: {
        Args: { p_workspace_id: string }
        Returns: boolean
      }
      workspace_action_allowance: {
        Args: { p_workspace_id: string }
        Returns: {
          cap: number
          exempt: boolean
          exempt_reason: string
          grace_ends_at: string
          in_grace: boolean
          owner_id: string
          period_end: string
          period_start: string
          plan: string
          remaining: number
          used: number
        }[]
      }
      workspace_action_allowance_terms: {
        Args: { p_workspace_id: string }
        Returns: {
          cap: number
          exempt: boolean
          exempt_reason: string
          grace_ends_at: string
          in_grace: boolean
          owner_id: string
          period_end: string
          period_start: string
          plan: string
          remaining: number
          used: number
        }[]
      }
      workspace_assistant_allowance: {
        Args: { p_workspace_id: string }
        Returns: {
          cap: number
          cost_micro_usd: number
          input_tokens: number
          max_tokens_per_run: number
          output_tokens: number
          period_end: string
          period_start: string
          plan: string
          remaining: number
          used: number
        }[]
      }
      workspace_inbox_activity: {
        Args: { p_days?: number; p_workspace_id: string }
        Returns: {
          calls: number
          inbox_id: string
          last_success_at: string
        }[]
      }
      workspace_inbox_directory: {
        Args: { p_workspace_id: string }
        Returns: {
          can_access: boolean
          created_at: string
          display_name: string
          email_address: string
          everyone_access: string
          grants: Json
          id: string
          my_access: string
          owner_display_name: string
          owner_email: string
          owner_user_id: string
          parked_at: string
          provider: string
          service: string
          status: string
          visibility: string
        }[]
      }
      workspace_personal_mailbox_counts: {
        Args: { p_workspace_id: string }
        Returns: {
          personal_count: number
          user_id: string
        }[]
      }
      workspace_pro_features: {
        Args: { p_workspace_id: string }
        Returns: {
          comped_scale: boolean
          plan: string
          public_launch: boolean
          rollout_enabled: boolean
        }[]
      }
      workspace_usage_summary: {
        Args: {
          p_days?: number
          p_meter_version?: number
          p_period_end: string
          p_period_start: string
          p_workspace_id: string
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
