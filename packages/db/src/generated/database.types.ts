/**
 * Database types.
 *
 * Regenerate after every migration:
 *   pnpm db:types
 *
 * This file is hand-authored until the local Supabase stack is running; once
 * it is, `supabase gen types` overwrites it. Keep it in sync with
 * supabase/migrations — a drift here is a lie the compiler will believe.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [k: string]: Json | undefined }
  | Json[];

export type TenantStatus = 'trial' | 'active' | 'suspended' | 'cancelled';
export type UserRole = 'owner' | 'admin' | 'manager' | 'agent' | 'viewer';

export type ChannelKind = 'voice' | 'whatsapp' | 'email' | 'sms';
export type ChannelState =
  | 'sandbox'
  | 'pending_approval'
  | 'live'
  | 'rejected'
  | 'suspended';
export type TemplateStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'paused';
export type ConsentBasis =
  | 'explicit_optin'
  | 'contract'
  | 'legitimate_interest'
  | 'imported_declared';
export type DocSource = 'upload' | 'website_crawl' | 'product' | 'manual_faq' | 'youtube';
export type DocStatus = 'queued' | 'extracting' | 'embedding' | 'indexed' | 'failed';
export type EmployeeStatus = 'draft' | 'active' | 'paused' | 'archived';
export type LeadStatus =
  | 'new' | 'contacted' | 'qualified' | 'demo_scheduled'
  | 'negotiating' | 'won' | 'lost' | 'dnc';
export type LeadTemperature = 'cold' | 'warm' | 'hot';
export type ConvStatus = 'active' | 'completed' | 'failed' | 'abandoned' | 'escalated';
export type ConvDirection = 'inbound' | 'outbound';
export type SentimentKind =
  | 'interested' | 'neutral' | 'happy' | 'confused' | 'angry' | 'busy' | 'excited';
export type TurnRole = 'customer' | 'ai' | 'human_agent' | 'system';
export type CampaignStatus =
  | 'draft' | 'scheduled' | 'running' | 'paused' | 'completed' | 'stopped';

export interface Database {
  /**
   * Required by supabase-js v2.110+. Without this marker the client cannot
   * resolve the schema and every query silently degrades to `never`, which
   * surfaces as dozens of confusing "property does not exist on type never"
   * errors rather than one clear message. `supabase gen types` emits it.
   */
  __InternalSupabase: {
    PostgrestVersion: '12.2.3';
  };
  public: {
    Tables: {
      tenants: {
        Row: {
          id: string;
          parent_tenant_id: string | null;
          name: string;
          slug: string;
          status: TenantStatus;
          industry: string;
          business_type: string | null;
          country: string;
          currency: string;
          timezone: string;
          website_url: string | null;
          logo_url: string | null;
          business_hours: Json;
          languages: string[];
          onboarding_step: number;
          onboarded_at: string | null;
          brand: Json;
          suspended_at: string | null;
          suspended_reason: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          parent_tenant_id?: string | null;
          name: string;
          slug: string;
          status?: TenantStatus;
          industry: string;
          business_type?: string | null;
          country?: string;
          currency?: string;
          timezone?: string;
          website_url?: string | null;
          logo_url?: string | null;
          business_hours?: Json;
          languages?: string[];
          onboarding_step?: number;
          onboarded_at?: string | null;
          brand?: Json;
        };
        Update: Partial<Database['public']['Tables']['tenants']['Insert']> & {
          deleted_at?: string | null;
        };
        Relationships: [];
      };

      user_profiles: {
        Row: {
          id: string;
          tenant_id: string;
          email: string;
          full_name: string | null;
          avatar_url: string | null;
          role: UserRole;
          is_platform_admin: boolean;
          last_seen_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          tenant_id: string;
          email: string;
          full_name?: string | null;
          avatar_url?: string | null;
          role?: UserRole;
          is_platform_admin?: boolean;
          last_seen_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['user_profiles']['Insert']>;
        Relationships: [];
      };

      tenant_invitations: {
        Row: {
          id: string;
          tenant_id: string;
          email: string;
          role: UserRole;
          token_hash: string;
          expires_at: string;
          accepted_at: string | null;
          revoked_at: string | null;
          invited_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          email: string;
          role?: UserRole;
          token_hash: string;
          expires_at: string;
          invited_by?: string | null;
        };
        Update: Partial<Database['public']['Tables']['tenant_invitations']['Insert']> & {
          accepted_at?: string | null;
          revoked_at?: string | null;
        };
        Relationships: [];
      };

      feature_flags: {
        Row: { tenant_id: string; flag: string; enabled: boolean; updated_at: string };
        Insert: { tenant_id: string; flag: string; enabled?: boolean };
        Update: Partial<{ tenant_id: string; flag: string; enabled: boolean }>;
        Relationships: [];
      };

      audit_logs: {
        Row: {
          id: number;
          tenant_id: string | null;
          actor_user_id: string | null;
          impersonator_user_id: string | null;
          action: string;
          resource_type: string | null;
          resource_id: string | null;
          reason: string | null;
          ip_address: string | null;
          user_agent: string | null;
          before_state: Json | null;
          after_state: Json | null;
          created_at: string;
        };
        Insert: {
          tenant_id: string | null;
          actor_user_id?: string | null;
          impersonator_user_id?: string | null;
          action: string;
          resource_type?: string | null;
          resource_id?: string | null;
          reason?: string | null;
          ip_address?: string | null;
          user_agent?: string | null;
          before_state?: Json | null;
          after_state?: Json | null;
        };
        Update: { [_ in never]: never };
        Relationships: [];
      };

      impersonation_sessions: {
        Row: {
          id: string;
          admin_user_id: string;
          tenant_id: string;
          reason: string;
          write_enabled: boolean;
          started_at: string;
          expires_at: string;
          ended_at: string | null;
          ip_address: string | null;
        };
        Insert: {
          admin_user_id: string;
          tenant_id: string;
          reason: string;
          write_enabled?: boolean;
          expires_at: string;
          ip_address?: string | null;
        };
        Update: Partial<{ ended_at: string | null }>;
        Relationships: [];
      };

      // ---- Phase 2: channels & compliance ----------------------------------

      channels: {
        Row: {
          id: string;
          tenant_id: string;
          kind: ChannelKind;
          state: ChannelState;
          identifier: string | null;
          provider: string | null;
          provider_ref: string | null;
          secret_ref: string | null;
          config: Json;
          state_reason: string | null;
          verified_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          kind: ChannelKind;
          state?: ChannelState;
          identifier?: string | null;
          provider?: string | null;
          provider_ref?: string | null;
          secret_ref?: string | null;
          config?: Json;
          state_reason?: string | null;
          verified_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['channels']['Insert']>;
        Relationships: [];
      };

      message_templates: {
        Row: {
          id: string;
          tenant_id: string;
          channel_id: string | null;
          name: string;
          category: string;
          language: string;
          body: string;
          variables: Json;
          status: TemplateStatus;
          provider_ref: string | null;
          reject_reason: string | null;
          submitted_at: string | null;
          approved_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          channel_id?: string | null;
          name: string;
          category: string;
          language?: string;
          body: string;
          variables?: Json;
          status?: TemplateStatus;
          submitted_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['message_templates']['Insert']> & {
          reject_reason?: string | null;
          approved_at?: string | null;
        };
        Relationships: [];
      };

      dlt_registrations: {
        Row: {
          id: string;
          tenant_id: string;
          entity_id: string | null;
          header_id: string | null;
          operator: string | null;
          status: string;
          documents: Json;
          submitted_at: string | null;
          approved_at: string | null;
          reject_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          entity_id?: string | null;
          header_id?: string | null;
          operator?: string | null;
          status?: string;
          documents?: Json;
          submitted_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['dlt_registrations']['Insert']> & {
          approved_at?: string | null;
          reject_reason?: string | null;
        };
        Relationships: [];
      };

      consent_records: {
        Row: {
          id: string;
          tenant_id: string;
          lead_id: string;
          channel: ChannelKind;
          granted: boolean;
          basis: ConsentBasis;
          source: string;
          evidence: Json;
          captured_at: string;
          expires_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          lead_id: string;
          channel: ChannelKind;
          granted: boolean;
          basis: ConsentBasis;
          source: string;
          evidence?: Json;
          expires_at?: string | null;
        };
        // Append-only: no client UPDATE policy exists.
        Update: { [_ in never]: never };
        Relationships: [];
      };

      dnd_scrub_log: {
        Row: {
          id: string;
          tenant_id: string;
          phone_e164: string;
          is_dnd: boolean;
          checked_at: string;
          provider_ref: string | null;
          ttl_expires_at: string;
        };
        Insert: {
          tenant_id: string;
          phone_e164: string;
          is_dnd: boolean;
          ttl_expires_at: string;
          provider_ref?: string | null;
        };
        Update: { [_ in never]: never };
        Relationships: [];
      };

      data_requests: {
        Row: {
          id: string;
          tenant_id: string;
          subject_type: string;
          subject_id: string | null;
          kind: string;
          status: string;
          requested_by: string | null;
          artifact_url: string | null;
          error_message: string | null;
          completed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          subject_type: string;
          subject_id?: string | null;
          kind: string;
          status?: string;
          requested_by?: string | null;
        };
        Update: Partial<Database['public']['Tables']['data_requests']['Insert']> & {
          artifact_url?: string | null;
          completed_at?: string | null;
        };
        Relationships: [];
      };

      // ---- Phase 2: knowledge base -----------------------------------------

      kb_documents: {
        Row: {
          id: string;
          tenant_id: string;
          title: string;
          source: DocSource;
          source_url: string | null;
          storage_path: string | null;
          mime_type: string | null;
          byte_size: number | null;
          status: DocStatus;
          error_message: string | null;
          version: number;
          supersedes_id: string | null;
          checksum: string | null;
          product_id: string | null;
          chunk_count: number;
          indexed_at: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          title: string;
          source: DocSource;
          source_url?: string | null;
          storage_path?: string | null;
          mime_type?: string | null;
          byte_size?: number | null;
          status?: DocStatus;
          checksum?: string | null;
          product_id?: string | null;
          version?: number;
          supersedes_id?: string | null;
        };
        Update: Partial<Database['public']['Tables']['kb_documents']['Insert']> & {
          error_message?: string | null;
          indexed_at?: string | null;
          deleted_at?: string | null;
          chunk_count?: number;
        };
        Relationships: [];
      };

      kb_chunks: {
        Row: {
          id: string;
          tenant_id: string;
          document_id: string;
          chunk_index: number;
          content: string;
          token_count: number | null;
          embedding: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          document_id: string;
          chunk_index: number;
          content: string;
          token_count?: number | null;
          embedding?: string | null;
          metadata?: Json;
        };
        Update: { [_ in never]: never };
        Relationships: [];
      };

      crawl_jobs: {
        Row: {
          id: string;
          tenant_id: string;
          root_url: string;
          max_pages: number;
          max_depth: number;
          status: string;
          pages_found: number;
          pages_indexed: number;
          pages_skipped: number;
          robots_respected: boolean;
          error_message: string | null;
          started_at: string | null;
          finished_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          root_url: string;
          max_pages?: number;
          max_depth?: number;
          status?: string;
        };
        Update: Partial<Database['public']['Tables']['crawl_jobs']['Insert']> & {
          pages_found?: number;
          pages_indexed?: number;
          pages_skipped?: number;
          error_message?: string | null;
          started_at?: string | null;
          finished_at?: string | null;
        };
        Relationships: [];
      };

      kb_faqs: {
        Row: {
          id: string;
          tenant_id: string;
          product_id: string | null;
          question: string;
          answer: string;
          is_approved: boolean;
          source: string;
          document_id: string | null;
          sort_order: number;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          product_id?: string | null;
          question: string;
          answer: string;
          is_approved?: boolean;
          source?: string;
          document_id?: string | null;
          sort_order?: number;
        };
        Update: Partial<Database['public']['Tables']['kb_faqs']['Insert']> & {
          deleted_at?: string | null;
        };
        Relationships: [];
      };

      // ---- Phase 2: products & employees -----------------------------------

      products: {
        Row: {
          id: string;
          tenant_id: string;
          name: string;
          description: string | null;
          features: Json;
          pricing: Json;
          currency: string | null;
          media: Json;
          competitors: Json;
          objections: Json;
          refund_policy: string | null;
          trial_details: string | null;
          signup_url: string | null;
          payment_url: string | null;
          demo_url: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          name: string;
          description?: string | null;
          features?: Json;
          pricing?: Json;
          currency?: string | null;
          media?: Json;
          competitors?: Json;
          objections?: Json;
          refund_policy?: string | null;
          trial_details?: string | null;
          signup_url?: string | null;
          payment_url?: string | null;
          demo_url?: string | null;
          is_active?: boolean;
        };
        Update: Partial<Database['public']['Tables']['products']['Insert']> & {
          deleted_at?: string | null;
        };
        Relationships: [];
      };

      ai_employees: {
        Row: {
          id: string;
          tenant_id: string;
          name: string;
          avatar_url: string | null;
          department: string | null;
          status: EmployeeStatus;
          languages: string[];
          voice_id: string | null;
          voice_provider: string | null;
          personality: Json;
          working_hours: Json;
          channels: ChannelKind[];
          active_prompt_version_id: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          name: string;
          avatar_url?: string | null;
          department?: string | null;
          status?: EmployeeStatus;
          languages?: string[];
          voice_id?: string | null;
          voice_provider?: string | null;
          personality?: Json;
          working_hours?: Json;
          channels?: ChannelKind[];
          active_prompt_version_id?: string | null;
        };
        Update: Partial<Database['public']['Tables']['ai_employees']['Insert']> & {
          deleted_at?: string | null;
        };
        Relationships: [];
      };

      employee_products: {
        Row: { tenant_id: string; employee_id: string; product_id: string };
        Insert: { tenant_id: string; employee_id: string; product_id: string };
        Update: { [_ in never]: never };
        Relationships: [];
      };

      prompt_versions: {
        Row: {
          id: string;
          tenant_id: string;
          employee_id: string;
          version: number;
          system_prompt: string;
          greeting: string | null;
          objection_playbook: Json;
          guardrails: Json;
          change_note: string | null;
          authored_by: string;
          approved_by: string | null;
          approved_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          employee_id: string;
          version?: number;
          system_prompt: string;
          greeting?: string | null;
          objection_playbook?: Json;
          guardrails?: Json;
          change_note?: string | null;
          authored_by?: string;
        };
        // Immutable once written; publishing goes through publish_prompt_version.
        Update: { [_ in never]: never };
        Relationships: [];
      };

      jobs: {
        Row: {
          id: number;
          tenant_id: string;
          kind: string;
          payload: Json;
          status: string;
          attempts: number;
          max_attempts: number;
          locked_until: string | null;
          locked_by: string | null;
          run_after: string;
          last_error: string | null;
          created_at: string;
          started_at: string | null;
          completed_at: string | null;
        };
        Insert: {
          tenant_id: string;
          kind: string;
          payload?: Json;
          status?: string;
          max_attempts?: number;
          run_after?: string;
        };
        Update: Partial<Database['public']['Tables']['jobs']['Insert']> & {
          locked_until?: string | null;
          locked_by?: string | null;
          last_error?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
        };
        Relationships: [];
      };

      usage_events: {
        Row: {
          id: number;
          tenant_id: string;
          metric: string;
          quantity: number;
          unit_cost: number | null;
          conversation_id: string | null;
          job_id: number | null;
          provider: string | null;
          occurred_at: string;
        };
        Insert: {
          tenant_id: string;
          metric: string;
          quantity: number;
          unit_cost?: number | null;
          conversation_id?: string | null;
          job_id?: number | null;
          provider?: string | null;
        };
        Update: { [_ in never]: never };
        Relationships: [];
      };

      usage_daily: {
        Row: {
          tenant_id: string;
          day: string;
          metric: string;
          quantity: number;
          cost: number;
        };
        Insert: {
          tenant_id: string;
          day: string;
          metric: string;
          quantity?: number;
          cost?: number;
        };
        Update: { [_ in never]: never };
        Relationships: [];
      };

      sandbox_sessions: {
        Row: {
          id: string;
          tenant_id: string;
          employee_id: string;
          channel: ChannelKind;
          transcript: Json;
          grounding_rate: number | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          employee_id: string;
          channel?: ChannelKind;
          transcript?: Json;
          grounding_rate?: number | null;
          created_by?: string | null;
        };
        Update: Partial<Database['public']['Tables']['sandbox_sessions']['Insert']>;
        Relationships: [];
      };

      // ---- Phase 3: leads, memory, conversations ---------------------------

      leads: {
        Row: {
          id: string;
          tenant_id: string;
          full_name: string | null;
          phone_e164: string | null;
          email: string | null;
          company: string | null;
          industry: string | null;
          location: string | null;
          source: string | null;
          status: LeadStatus;
          intent_score: number;
          temperature: LeadTemperature;
          conversion_probability: number | null;
          language_pref: string | null;
          owner_user_id: string | null;
          is_dnd: boolean;
          dnd_checked_at: string | null;
          last_contacted_at: string | null;
          next_followup_at: string | null;
          notes: string | null;
          custom_fields: Json;
          dedupe_key: string | null;
          merged_into_id: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          full_name?: string | null;
          phone_e164?: string | null;
          email?: string | null;
          company?: string | null;
          industry?: string | null;
          location?: string | null;
          source?: string | null;
          status?: LeadStatus;
          language_pref?: string | null;
          owner_user_id?: string | null;
          is_dnd?: boolean;
          dnd_checked_at?: string | null;
          next_followup_at?: string | null;
          notes?: string | null;
          custom_fields?: Json;
          dedupe_key?: string | null;
        };
        Update: Partial<Database['public']['Tables']['leads']['Insert']> & {
          last_contacted_at?: string | null;
          merged_into_id?: string | null;
          deleted_at?: string | null;
        };
        Relationships: [];
      };

      lead_memory: {
        Row: {
          tenant_id: string;
          lead_id: string;
          budget: string | null;
          decision_maker: string | null;
          pain_points: Json;
          competitors: Json;
          timeline: string | null;
          products_discussed: string[];
          preferences: Json;
          summary: string | null;
          facts: Json;
          updated_at: string;
        };
        Insert: {
          tenant_id: string;
          lead_id: string;
          budget?: string | null;
          decision_maker?: string | null;
          pain_points?: Json;
          competitors?: Json;
          timeline?: string | null;
          products_discussed?: string[];
          preferences?: Json;
          summary?: string | null;
          facts?: Json;
        };
        Update: Partial<Database['public']['Tables']['lead_memory']['Insert']>;
        Relationships: [];
      };

      conversations: {
        Row: {
          id: string;
          tenant_id: string;
          lead_id: string | null;
          employee_id: string | null;
          campaign_id: string | null;
          channel: ChannelKind;
          direction: ConvDirection;
          status: ConvStatus;
          is_sandbox: boolean;
          prompt_version_id: string | null;
          started_at: string;
          ended_at: string | null;
          duration_secs: number | null;
          outcome: string | null;
          intent_score_delta: number | null;
          sentiment_final: SentimentKind | null;
          escalated_to: string | null;
          handoff_summary: string | null;
          provider_ref: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          lead_id?: string | null;
          employee_id?: string | null;
          campaign_id?: string | null;
          channel: ChannelKind;
          direction: ConvDirection;
          status?: ConvStatus;
          is_sandbox?: boolean;
          prompt_version_id?: string | null;
          outcome?: string | null;
          metadata?: Json;
        };
        // Read-only to clients — written only via service role.
        Update: { [_ in never]: never };
        Relationships: [];
      };

      conversation_turns: {
        Row: {
          id: string;
          tenant_id: string;
          conversation_id: string;
          seq: number;
          role: TurnRole;
          content: string | null;
          audio_url: string | null;
          was_interrupted: boolean;
          sentiment: SentimentKind | null;
          detected_objection: string | null;
          grounding_score: number | null;
          was_grounded: boolean | null;
          retrieved_chunk_ids: string[] | null;
          tool_calls: Json;
          latency_ms: Json;
          tokens_in: number | null;
          tokens_out: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          conversation_id: string;
          seq: number;
          role: TurnRole;
          content?: string | null;
          audio_url?: string | null;
          was_interrupted?: boolean;
          sentiment?: SentimentKind | null;
          detected_objection?: string | null;
          grounding_score?: number | null;
          was_grounded?: boolean | null;
          retrieved_chunk_ids?: string[] | null;
          tool_calls?: Json;
          latency_ms?: Json;
          tokens_in?: number | null;
          tokens_out?: number | null;
        };
        Update: { [_ in never]: never };
        Relationships: [];
      };

      calls: {
        Row: {
          id: string;
          tenant_id: string;
          conversation_id: string | null;
          provider: string;
          provider_call_id: string | null;
          from_number: string | null;
          to_number: string | null;
          status: string;
          is_voicemail: boolean;
          recording_url: string | null;
          recording_consent_given: boolean | null;
          consent_disclosure_played: boolean;
          answered_at: string | null;
          ended_at: string | null;
          billable_secs: number | null;
          hangup_cause: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          conversation_id?: string | null;
          provider: string;
          provider_call_id?: string | null;
          from_number?: string | null;
          to_number?: string | null;
          status?: string;
          is_voicemail?: boolean;
          recording_url?: string | null;
          recording_consent_given?: boolean | null;
          consent_disclosure_played?: boolean;
        };
        Update: Partial<Database['public']['Tables']['calls']['Insert']> & {
          answered_at?: string | null;
          ended_at?: string | null;
          billable_secs?: number | null;
          hangup_cause?: string | null;
        };
        Relationships: [];
      };

      messages: {
        Row: {
          id: string;
          tenant_id: string;
          conversation_id: string | null;
          lead_id: string | null;
          channel: ChannelKind;
          direction: ConvDirection;
          template_id: string | null;
          subject: string | null;
          body: string | null;
          status: string;
          failure_reason: string | null;
          provider_ref: string | null;
          is_sandbox: boolean;
          session_window_expires_at: string | null;
          sent_at: string | null;
          delivered_at: string | null;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          conversation_id?: string | null;
          lead_id?: string | null;
          channel: ChannelKind;
          direction: ConvDirection;
          template_id?: string | null;
          subject?: string | null;
          body?: string | null;
          status?: string;
          provider_ref?: string | null;
          is_sandbox?: boolean;
          session_window_expires_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['messages']['Insert']> & {
          failure_reason?: string | null;
          sent_at?: string | null;
          delivered_at?: string | null;
          read_at?: string | null;
        };
        Relationships: [];
      };

      // ---- Phase 6: campaigns & CRM -----------------------------------------

      campaigns: {
        Row: {
          id: string;
          tenant_id: string;
          name: string;
          employee_id: string | null;
          product_id: string | null;
          channel: ChannelKind;
          status: CampaignStatus;
          is_sandbox: boolean;
          schedule: Json;
          daily_limit: number | null;
          retry_policy: Json;
          priority: number;
          lead_filter: Json;
          starts_at: string | null;
          ends_at: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          name: string;
          employee_id?: string | null;
          product_id?: string | null;
          channel: ChannelKind;
          status?: CampaignStatus;
          is_sandbox?: boolean;
          schedule?: Json;
          daily_limit?: number | null;
          retry_policy?: Json;
          priority?: number;
          lead_filter?: Json;
          starts_at?: string | null;
          ends_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['campaigns']['Insert']> & {
          deleted_at?: string | null;
        };
        Relationships: [];
      };

      campaign_leads: {
        Row: {
          tenant_id: string;
          campaign_id: string;
          lead_id: string;
          attempt_count: number;
          last_attempt_at: string | null;
          next_attempt_at: string | null;
          state: string;
          skip_reason: string | null;
        };
        Insert: {
          tenant_id: string;
          campaign_id: string;
          lead_id: string;
          attempt_count?: number;
          next_attempt_at?: string | null;
          state?: string;
          skip_reason?: string | null;
        };
        Update: Partial<Database['public']['Tables']['campaign_leads']['Insert']> & {
          last_attempt_at?: string | null;
        };
        Relationships: [];
      };

      deals: {
        Row: {
          id: string;
          tenant_id: string;
          lead_id: string | null;
          product_id: string | null;
          title: string;
          stage: string;
          value: number | null;
          currency: string | null;
          probability: number | null;
          expected_close_date: string | null;
          won_at: string | null;
          lost_at: string | null;
          lost_reason: string | null;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          lead_id?: string | null;
          product_id?: string | null;
          title: string;
          stage?: string;
          value?: number | null;
          currency?: string | null;
          probability?: number | null;
          expected_close_date?: string | null;
          lost_reason?: string | null;
        };
        Update: Partial<Database['public']['Tables']['deals']['Insert']> & {
          deleted_at?: string | null;
        };
        Relationships: [];
      };

      tasks: {
        Row: {
          id: string;
          tenant_id: string;
          lead_id: string | null;
          deal_id: string | null;
          title: string;
          description: string | null;
          due_at: string | null;
          assigned_to: string | null;
          status: string;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          lead_id?: string | null;
          deal_id?: string | null;
          title: string;
          description?: string | null;
          due_at?: string | null;
          assigned_to?: string | null;
          status?: string;
          created_by?: string | null;
        };
        Update: Partial<Database['public']['Tables']['tasks']['Insert']>;
        Relationships: [];
      };

      notifications: {
        Row: {
          id: string;
          tenant_id: string;
          user_id: string | null;
          kind: string;
          title: string;
          body: string | null;
          link: string | null;
          severity: string;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          user_id?: string | null;
          kind: string;
          title: string;
          body?: string | null;
          link?: string | null;
          severity?: string;
        };
        Update: Partial<{ read_at: string | null }>;
        Relationships: [];
      };

      // ---- Phase 7: analytics, meetings, insights, A/B tests ----------------

      meetings: {
        Row: {
          id: string;
          tenant_id: string;
          lead_id: string | null;
          conversation_id: string | null;
          title: string;
          starts_at: string;
          ends_at: string;
          provider: string | null;
          external_event_id: string | null;
          meeting_url: string | null;
          attendees: Json;
          status: string;
          reminder_sent_at: string | null;
          /** Migration 0024 — calendar sync outcome. */
          sync_status: string;
          sync_error: string | null;
          last_synced_at: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          lead_id?: string | null;
          conversation_id?: string | null;
          title: string;
          starts_at: string;
          ends_at: string;
          provider?: string | null;
          external_event_id?: string | null;
          meeting_url?: string | null;
          attendees?: Json;
          status?: string;
          sync_status?: string;
          sync_error?: string | null;
          last_synced_at?: string | null;
          notes?: string | null;
        };
        Update: Partial<Database['public']['Tables']['meetings']['Insert']> & {
          reminder_sent_at?: string | null;
        };
        Relationships: [];
      };

      calendar_connections: {
        Row: {
          id: string;
          tenant_id: string;
          provider: string;
          secret_ref: string | null;
          connected_by: string | null;
          connected_at: string | null;
          status: string;
          error_message: string | null;
          /** Migration 0024 — real OAuth connection facts. */
          account_email: string | null;
          calendar_id: string;
          granted_scopes: string[];
          last_synced_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          provider: string;
          secret_ref?: string | null;
          connected_by?: string | null;
          connected_at?: string | null;
          status?: string;
          error_message?: string | null;
          account_email?: string | null;
          calendar_id?: string;
          granted_scopes?: string[];
          last_synced_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['calendar_connections']['Insert']>;
        Relationships: [];
      };

      ai_insights: {
        Row: {
          id: string;
          tenant_id: string;
          kind: string;
          title: string;
          body: string | null;
          evidence: Json;
          confidence: number | null;
          status: string;
          suggested_prompt_version_id: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          kind: string;
          title: string;
          body?: string | null;
          evidence?: Json;
          confidence?: number | null;
          status?: string;
          suggested_prompt_version_id?: string | null;
        };
        Update: Partial<{
          status: string;
          reviewed_by: string | null;
          reviewed_at: string | null;
        }>;
        Relationships: [];
      };

      prompt_ab_tests: {
        Row: {
          id: string;
          tenant_id: string;
          employee_id: string;
          campaign_id: string | null;
          name: string;
          variant_a_version_id: string;
          variant_b_version_id: string;
          status: string;
          winner: string | null;
          started_at: string;
          ended_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          employee_id: string;
          campaign_id?: string | null;
          name: string;
          variant_a_version_id: string;
          variant_b_version_id: string;
          status?: string;
        };
        Update: Partial<{ status: string; winner: string | null; ended_at: string | null }>;
        Relationships: [];
      };

      prompt_ab_assignments: {
        Row: {
          tenant_id: string;
          test_id: string;
          conversation_id: string;
          variant: string;
        };
        Insert: {
          tenant_id: string;
          test_id: string;
          conversation_id: string;
          variant: string;
        };
        Update: { [_ in never]: never };
        Relationships: [];
      };

      analytics_daily: {
        Row: {
          tenant_id: string;
          day: string;
          dimension: string;
          dimension_id: string;
          calls: number;
          calls_connected: number;
          call_duration_secs: number;
          whatsapp_sent: number;
          emails_sent: number;
          meetings_booked: number;
          deals_won: number;
          deals_won_value: number;
          deals_lost: number;
          conversations_total: number;
          conversations_grounded: number;
        };
        Insert: {
          tenant_id: string;
          day: string;
          dimension: string;
          dimension_id: string;
          calls?: number;
          calls_connected?: number;
          call_duration_secs?: number;
          whatsapp_sent?: number;
          emails_sent?: number;
          meetings_booked?: number;
          deals_won?: number;
          deals_won_value?: number;
          deals_lost?: number;
          conversations_total?: number;
          conversations_grounded?: number;
        };
        Update: Partial<Database['public']['Tables']['analytics_daily']['Insert']>;
        Relationships: [];
      };

      plans: {
        Row: {
          id: string;
          name: string;
          slug: string;
          billing_cycle: string;
          base_price: number;
          currency: string;
          price_per_employee: number;
          price_per_call_minute: number;
          included_caps: Json;
          is_active: boolean;
          sort_order: number;
          /** Migration 0023. { "razorpay": "plan_x", "stripe": "price_y" } */
          provider_plan_ids: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          billing_cycle: string;
          base_price: number;
          currency?: string;
          price_per_employee?: number;
          price_per_call_minute?: number;
          included_caps?: Json;
          is_active?: boolean;
          sort_order?: number;
          provider_plan_ids?: Json;
        };
        Update: Partial<Database['public']['Tables']['plans']['Insert']>;
        Relationships: [];
      };

      subscriptions: {
        Row: {
          id: string;
          tenant_id: string;
          plan_id: string;
          status: string;
          payment_provider: string | null;
          provider_customer_id: string | null;
          provider_subscription_id: string | null;
          current_period_start: string;
          current_period_end: string;
          trial_ends_at: string | null;
          cancel_at_period_end: boolean;
          cancelled_at: string | null;
          /** Migration 0023 — scheduled plan change (downgrades). Both or neither. */
          pending_plan_id: string | null;
          pending_plan_effective_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          plan_id: string;
          status?: string;
          payment_provider?: string | null;
          provider_customer_id?: string | null;
          provider_subscription_id?: string | null;
          current_period_start?: string;
          current_period_end?: string;
          trial_ends_at?: string | null;
          cancel_at_period_end?: boolean;
          cancelled_at?: string | null;
          pending_plan_id?: string | null;
          pending_plan_effective_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['subscriptions']['Insert']>;
        Relationships: [
          {
            foreignKeyName: 'subscriptions_plan_id_fkey';
            columns: ['plan_id'];
            referencedRelation: 'plans';
            referencedColumns: ['id'];
            isOneToOne: false;
          },
        ];
      };

      coupons: {
        Row: {
          id: string;
          code: string;
          description: string | null;
          discount_type: string;
          discount_value: number;
          max_redemptions: number | null;
          redemption_count: number;
          valid_from: string;
          valid_until: string | null;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          description?: string | null;
          discount_type: string;
          discount_value: number;
          max_redemptions?: number | null;
          redemption_count?: number;
          valid_from?: string;
          valid_until?: string | null;
          is_active?: boolean;
        };
        Update: Partial<Database['public']['Tables']['coupons']['Insert']>;
        Relationships: [];
      };

      coupon_redemptions: {
        Row: {
          id: string;
          coupon_id: string;
          tenant_id: string;
          redeemed_at: string;
        };
        Insert: {
          id?: string;
          coupon_id: string;
          tenant_id: string;
          redeemed_at?: string;
        };
        Update: { [_ in never]: never };
        Relationships: [];
      };

      invoices: {
        Row: {
          id: string;
          tenant_id: string;
          subscription_id: string | null;
          invoice_number: string;
          period_start: string;
          period_end: string;
          subtotal: number;
          discount_amount: number;
          gst_rate: number;
          gst_amount: number;
          total: number;
          currency: string;
          status: string;
          coupon_id: string | null;
          payment_provider: string | null;
          provider_invoice_id: string | null;
          paid_at: string | null;
          line_items: Json;
          platform_cost: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          subscription_id?: string | null;
          invoice_number?: string;
          period_start: string;
          period_end: string;
          subtotal: number;
          discount_amount?: number;
          gst_rate?: number;
          gst_amount?: number;
          total: number;
          currency?: string;
          status?: string;
          coupon_id?: string | null;
          payment_provider?: string | null;
          provider_invoice_id?: string | null;
          paid_at?: string | null;
          line_items?: Json;
          platform_cost?: number | null;
        };
        Update: Partial<Database['public']['Tables']['invoices']['Insert']>;
        Relationships: [];
      };

      usage_caps: {
        Row: {
          tenant_id: string;
          metric: string;
          monthly_limit: number;
          action: string;
          alert_threshold_pct: number;
          alert_sent_at: string | null;
        };
        Insert: {
          tenant_id: string;
          metric: string;
          monthly_limit: number;
          action?: string;
          alert_threshold_pct?: number;
          alert_sent_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['usage_caps']['Insert']>;
        Relationships: [];
      };

      reseller_configs: {
        Row: {
          tenant_id: string;
          markup_type: string;
          markup_value: number;
          brand_name: string | null;
          brand_logo_url: string | null;
          brand_primary_color: string | null;
          support_email: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          tenant_id: string;
          markup_type?: string;
          markup_value?: number;
          brand_name?: string | null;
          brand_logo_url?: string | null;
          brand_primary_color?: string | null;
          support_email?: string | null;
        };
        Update: Partial<Database['public']['Tables']['reseller_configs']['Insert']>;
        Relationships: [];
      };

      provider_configs: {
        Row: {
          id: string;
          tenant_id: string | null;
          category: string;
          provider: string;
          model: string | null;
          config: Json;
          secret_ref: string | null;
          is_active: boolean;
          priority: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string | null;
          category: string;
          provider: string;
          model?: string | null;
          config?: Json;
          secret_ref?: string | null;
          is_active?: boolean;
          priority?: number;
        };
        Update: Partial<Database['public']['Tables']['provider_configs']['Insert']>;
        Relationships: [];
      };

      api_keys: {
        Row: {
          id: string;
          tenant_id: string;
          name: string;
          key_prefix: string;
          key_hash: string;
          scopes: string[];
          last_used_at: string | null;
          expires_at: string | null;
          revoked_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          name: string;
          key_prefix: string;
          key_hash: string;
          scopes?: string[];
          last_used_at?: string | null;
          expires_at?: string | null;
          revoked_at?: string | null;
          created_by?: string | null;
        };
        Update: Partial<Database['public']['Tables']['api_keys']['Insert']>;
        Relationships: [];
      };

      webhook_endpoints: {
        Row: {
          id: string;
          tenant_id: string;
          url: string;
          events: string[];
          secret_ref: string;
          is_active: boolean;
          failure_count: number;
          last_success_at: string | null;
          last_failure_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          url: string;
          events?: string[];
          secret_ref: string;
          is_active?: boolean;
          failure_count?: number;
          last_success_at?: string | null;
          last_failure_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['webhook_endpoints']['Insert']>;
        Relationships: [];
      };

      notification_preferences: {
        Row: {
          user_id: string;
          kind: string;
          in_app: boolean;
          email: boolean;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          kind: string;
          in_app?: boolean;
          email?: boolean;
        };
        Update: Partial<Database['public']['Tables']['notification_preferences']['Insert']>;
        Relationships: [];
      };

      prompt_templates: {
        Row: {
          id: string;
          industry: string;
          name: string;
          system_prompt: string;
          greeting: string | null;
          objection_playbook: Json;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          industry: string;
          name: string;
          system_prompt: string;
          greeting?: string | null;
          objection_playbook?: Json;
          is_active?: boolean;
          created_by?: string | null;
        };
        Update: Partial<Database['public']['Tables']['prompt_templates']['Insert']>;
        Relationships: [];
      };

      announcements: {
        Row: {
          id: string;
          title: string;
          body: string;
          severity: string;
          audience: Json;
          starts_at: string | null;
          ends_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          body: string;
          severity?: string;
          audience?: Json;
          starts_at?: string | null;
          ends_at?: string | null;
          created_by?: string | null;
        };
        Update: Partial<Database['public']['Tables']['announcements']['Insert']>;
        Relationships: [];
      };
    };

    Views: { [_ in never]: never };

    Functions: {
      provision_tenant: {
        Args: {
          p_company_name: string;
          p_industry: string;
          p_full_name?: string | null;
          p_country?: string;
          p_currency?: string;
          p_timezone?: string;
          p_plan_slug?: string | null;
        };
        Returns: string;
      };
      start_impersonation: {
        Args: { p_tenant_id: string; p_reason: string; p_write_enabled?: boolean };
        Returns: { session_id: string; expires_at: string }[];
      };
      end_impersonation: {
        Args: { p_session_id: string };
        Returns: undefined;
      };
      set_tenant_status: {
        Args: { p_tenant_id: string; p_status: TenantStatus; p_reason: string };
        Returns: undefined;
      };
      set_channel_state: {
        Args: { p_channel_id: string; p_state: ChannelState; p_reason?: string | null };
        Returns: undefined;
      };
      channel_readiness: {
        Args: { p_channel_id: string };
        Returns: { ready: boolean; detail: string }[];
      };
      publish_prompt_version: {
        Args: { p_version_id: string; p_note?: string | null };
        Returns: undefined;
      };
      enqueue_job: {
        Args: { p_kind: string; p_payload?: Json; p_run_after?: string };
        Returns: number;
      };
      claim_jobs: {
        Args: { p_worker_id: string; p_limit?: number; p_lease_secs?: number };
        Returns: Database['public']['Tables']['jobs']['Row'][];
      };
      complete_job: {
        Args: { p_job_id: number };
        Returns: undefined;
      };
      fail_job: {
        Args: { p_job_id: number; p_error: string; p_retryable?: boolean };
        Returns: undefined;
      };
      record_usage: {
        Args: {
          p_tenant_id: string;
          p_metric: string;
          p_quantity: number;
          p_unit_cost?: number | null;
          p_provider?: string | null;
        };
        Returns: undefined;
      };
      vault_store_secret: {
        Args: { p_secret: string; p_name: string; p_existing_id?: string | null };
        Returns: string;
      };
      vault_read_secret: {
        Args: { p_id: string };
        Returns: string | null;
      };
      vault_delete_secret: {
        Args: { p_id: string };
        Returns: undefined;
      };
      search_kb: {
        Args: {
          p_tenant_id: string;
          p_query: string;
          p_embedding: string;
          p_limit?: number;
          p_product_id?: string | null;
        };
        Returns: {
          chunk_id: string;
          document_id: string;
          title: string;
          content: string;
          metadata: Json;
          score: number;
          similarity: number;
        }[];
      };
    };

    Enums: {
      tenant_status: TenantStatus;
      user_role: UserRole;
      channel_kind: ChannelKind;
      channel_state: ChannelState;
      template_status: TemplateStatus;
      consent_basis: ConsentBasis;
      doc_source: DocSource;
      doc_status: DocStatus;
      employee_status: EmployeeStatus;
      lead_status: LeadStatus;
      lead_temperature: LeadTemperature;
      conv_status: ConvStatus;
      conv_direction: ConvDirection;
      sentiment_kind: SentimentKind;
      turn_role: TurnRole;
      campaign_status: CampaignStatus;
    };

    CompositeTypes: { [_ in never]: never };
  };
}
