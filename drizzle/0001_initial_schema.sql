CREATE TYPE "public"."invitation_status" AS ENUM('pending', 'accepted', 'rejected', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."workspace_role" AS ENUM('owner', 'sales_lead', 'architect', 'read_only');--> statement-breakpoint
CREATE TYPE "public"."activity_entity_type" AS ENUM('lead', 'company', 'contact', 'deal', 'estimate', 'follow_up');--> statement-breakpoint
CREATE TYPE "public"."billing_unit" AS ENUM('hour', 'day', 'sprint', 'milestone', 'month');--> statement-breakpoint
CREATE TYPE "public"."deal_stage" AS ENUM('discovery', 'technical_scoping', 'proposal_sent', 'legal_negotiation', 'closed_won', 'closed_lost');--> statement-breakpoint
CREATE TYPE "public"."estimate_status" AS ENUM('draft', 'internal_review', 'sent', 'client_viewed', 'revision_requested', 'accepted_signed', 'declined', 'expired', 'superseded');--> statement-breakpoint
CREATE TYPE "public"."follow_up_status" AS ENUM('pending', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."follow_up_type" AS ENUM('initial_triage', 'discovery_prep', 'proposal_walkthrough', 'stale_deal_check', 'contract_redline', 'retainer_renewal', 'general_touchpoint');--> statement-breakpoint
CREATE TYPE "public"."lead_source" AS ENUM('inbound_website', 'referral', 'outbound_abm', 'clutch_directory', 'linkedin', 'partner', 'repeat_client', 'other');--> statement-breakpoint
CREATE TYPE "public"."lead_status" AS ENUM('unassigned', 'attempting_contact', 'discovery_scheduled', 'qualified_converted', 'disqualified', 'nurture');--> statement-breakpoint
CREATE TYPE "public"."pricing_model" AS ENUM('fixed_milestone', 'monthly_retainer', 'time_and_materials', 'hybrid');--> statement-breakpoint
CREATE TYPE "public"."scope_category" AS ENUM('discovery_architecture', 'ui_ux_design', 'frontend_engineering', 'backend_platform', 'ai_data_engineering', 'cloud_devops', 'qa_security', 'managed_retainer', 'project_management');--> statement-breakpoint
CREATE TYPE "public"."service_model" AS ENUM('custom_build', 'ai_cloud_retainer', 'ui_ux_engagement', 'staff_augmentation', 'discovery_sprint');--> statement-breakpoint
CREATE TYPE "public"."stakeholder_role" AS ENUM('economic_buyer', 'technical_evaluator', 'product_champion', 'procurement_legal', 'executive_sponsor', 'influencer');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"email" text NOT NULL,
	"role" "workspace_role" DEFAULT 'read_only' NOT NULL,
	"status" "invitation_status" DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"inviter_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "members" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" "workspace_role" DEFAULT 'read_only' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"logo" text,
	"default_currency" text DEFAULT 'USD' NOT NULL,
	"default_tax_bps" integer DEFAULT 0 NOT NULL,
	"sla_response_hours" integer DEFAULT 24 NOT NULL,
	"stale_deal_threshold_days" integer DEFAULT 14 NOT NULL,
	"metadata" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_format_ck" CHECK ("organizations"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "organizations_default_currency_ck" CHECK ("organizations"."default_currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "organizations_default_tax_bps_ck" CHECK ("organizations"."default_tax_bps" between 0 and 10000),
	CONSTRAINT "organizations_sla_response_hours_ck" CHECK ("organizations"."sla_response_hours" between 1 and 720),
	CONSTRAINT "organizations_stale_deal_threshold_days_ck" CHECK ("organizations"."stale_deal_threshold_days" between 1 and 365)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"active_organization_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"actor_user_id" text,
	"actor_type" text NOT NULL,
	"actor_label" text NOT NULL,
	"entity_type" "activity_entity_type" NOT NULL,
	"entity_id" uuid NOT NULL,
	"company_id" uuid,
	"deal_id" uuid,
	"event_type" text NOT NULL,
	"metadata" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activities_actor_type_ck" CHECK ("activities"."actor_type" in ('user', 'system', 'client_share')),
	CONSTRAINT "activities_actor_user_ck" CHECK ("activities"."actor_type" = 'user' or "activities"."actor_user_id" is null),
	CONSTRAINT "activities_actor_label_not_blank_ck" CHECK (length(btrim("activities"."actor_label")) > 0),
	CONSTRAINT "activities_event_type_format_ck" CHECK ("activities"."event_type" ~ '^[a-z_]+[.][a-z_]+$'),
	CONSTRAINT "activities_metadata_kind_ck" CHECK ("activities"."metadata" ->> 'kind' = "activities"."event_type")
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"domain" text,
	"industry" text,
	"employee_band" text,
	"annual_revenue_band" text,
	"tech_stack_tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"website_url" text,
	"billing_email" text,
	"billing_address" jsonb,
	"notes" text,
	"owner_user_id" text,
	"archived_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "companies_ws_id_uq" UNIQUE("workspace_id","id"),
	CONSTRAINT "companies_name_not_blank_ck" CHECK (length(btrim("companies"."name")) > 0),
	CONSTRAINT "companies_domain_normalized_ck" CHECK ("companies"."domain" is null or ("companies"."domain" = lower("companies"."domain") and "companies"."domain" ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' and "companies"."domain" !~ '^www\.')),
	CONSTRAINT "companies_employee_band_ck" CHECK ("companies"."employee_band" is null or "companies"."employee_band" in ('1_10', '11_50', '51_200', '201_1000', '1001_5000', '5001_plus')),
	CONSTRAINT "companies_annual_revenue_band_ck" CHECK ("companies"."annual_revenue_band" is null or "companies"."annual_revenue_band" in ('under_1m', '1m_10m', '10m_50m', '50m_250m', '250m_1b', 'over_1b')),
	CONSTRAINT "companies_version_ck" CHECK ("companies"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"company_id" uuid NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text,
	"email" text,
	"phone" text,
	"job_title" text,
	"stakeholder_role" "stakeholder_role",
	"is_primary" boolean DEFAULT false NOT NULL,
	"linkedin_url" text,
	"timezone" text,
	"archived_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contacts_ws_id_uq" UNIQUE("workspace_id","id"),
	CONSTRAINT "contacts_first_name_not_blank_ck" CHECK (length(btrim("contacts"."first_name")) > 0),
	CONSTRAINT "contacts_email_format_ck" CHECK ("contacts"."email" is null or "contacts"."email" ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
	CONSTRAINT "contacts_version_ck" CHECK ("contacts"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "deals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"company_id" uuid NOT NULL,
	"primary_contact_id" uuid,
	"owner_user_id" text,
	"title" text NOT NULL,
	"service_model" "service_model" NOT NULL,
	"pricing_model" "pricing_model" NOT NULL,
	"stage" "deal_stage" DEFAULT 'discovery' NOT NULL,
	"probability_bps" integer NOT NULL,
	"one_time_value_cents" bigint DEFAULT 0 NOT NULL,
	"monthly_retainer_cents" bigint DEFAULT 0 NOT NULL,
	"retainer_months" integer DEFAULT 0 NOT NULL,
	"expected_close_date" date,
	"stage_entered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"win_loss_reason" text,
	"win_loss_notes" text,
	"competitor_name" text,
	"archived_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deals_ws_id_uq" UNIQUE("workspace_id","id"),
	CONSTRAINT "deals_ws_id_company_uq" UNIQUE("workspace_id","id","company_id"),
	CONSTRAINT "deals_title_not_blank_ck" CHECK (length(btrim("deals"."title")) > 0),
	CONSTRAINT "deals_probability_bps_ck" CHECK ("deals"."probability_bps" between 0 and 10000),
	CONSTRAINT "deals_one_time_value_cents_ck" CHECK ("deals"."one_time_value_cents" between 0 and 9007199254740991),
	CONSTRAINT "deals_monthly_retainer_cents_ck" CHECK ("deals"."monthly_retainer_cents" between 0 and 9007199254740991),
	CONSTRAINT "deals_retainer_months_ck" CHECK ("deals"."retainer_months" between 0 and 120),
	CONSTRAINT "deals_closed_at_matches_stage_ck" CHECK (("deals"."stage" in ('closed_won', 'closed_lost')) = ("deals"."closed_at" is not null)),
	CONSTRAINT "deals_closed_probability_ck" CHECK (("deals"."stage" <> 'closed_won' or "deals"."probability_bps" = 10000) and ("deals"."stage" <> 'closed_lost' or "deals"."probability_bps" = 0)),
	CONSTRAINT "deals_loss_reason_ck" CHECK ("deals"."stage" <> 'closed_lost' or length(btrim(coalesce("deals"."win_loss_reason", ''))) > 0),
	CONSTRAINT "deals_version_ck" CHECK ("deals"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "estimate_line_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"estimate_id" uuid NOT NULL,
	"category" "scope_category" NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"billing_unit" "billing_unit" NOT NULL,
	"is_recurring" boolean DEFAULT false NOT NULL,
	"quantity_hundredths" integer NOT NULL,
	"unit_price_cents" bigint NOT NULL,
	"internal_unit_cost_cents" bigint DEFAULT 0 NOT NULL,
	"line_subtotal_cents" bigint NOT NULL,
	"optional_item" boolean DEFAULT false NOT NULL,
	"is_selected" boolean DEFAULT true NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "estimate_line_items_title_not_blank_ck" CHECK (length(btrim("estimate_line_items"."title")) > 0),
	CONSTRAINT "estimate_line_items_quantity_ck" CHECK ("estimate_line_items"."quantity_hundredths" > 0),
	CONSTRAINT "estimate_line_items_unit_price_cents_ck" CHECK ("estimate_line_items"."unit_price_cents" between 0 and 9007199254740991),
	CONSTRAINT "estimate_line_items_internal_unit_cost_cents_ck" CHECK ("estimate_line_items"."internal_unit_cost_cents" between 0 and 9007199254740991),
	CONSTRAINT "estimate_line_items_line_subtotal_cents_ck" CHECK ("estimate_line_items"."line_subtotal_cents" between 0 and 9007199254740991),
	CONSTRAINT "estimate_line_items_line_subtotal_identity_ck" CHECK ("estimate_line_items"."line_subtotal_cents" = ("estimate_line_items"."quantity_hundredths"::bigint * "estimate_line_items"."unit_price_cents" + 50) / 100),
	CONSTRAINT "estimate_line_items_recurring_unit_ck" CHECK (not "estimate_line_items"."is_recurring" or "estimate_line_items"."billing_unit" = 'month'),
	CONSTRAINT "estimate_line_items_selection_ck" CHECK ("estimate_line_items"."optional_item" or "estimate_line_items"."is_selected"),
	CONSTRAINT "estimate_line_items_sort_order_ck" CHECK ("estimate_line_items"."sort_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "estimates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"deal_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"created_by_user_id" text NOT NULL,
	"approved_by_user_id" text,
	"estimate_number" text NOT NULL,
	"version_number" integer DEFAULT 1 NOT NULL,
	"root_estimate_id" uuid,
	"previous_version_id" uuid,
	"is_latest_version" boolean DEFAULT true NOT NULL,
	"title" text NOT NULL,
	"executive_summary" text,
	"assumptions_and_exclusions" text,
	"status" "estimate_status" DEFAULT 'draft' NOT NULL,
	"pricing_model" "pricing_model" NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"one_time_subtotal_cents" bigint DEFAULT 0 NOT NULL,
	"mrr_subtotal_cents" bigint DEFAULT 0 NOT NULL,
	"discount_bps" integer DEFAULT 0 NOT NULL,
	"tax_bps" integer DEFAULT 0 NOT NULL,
	"total_one_time_cents" bigint DEFAULT 0 NOT NULL,
	"total_mrr_cents" bigint DEFAULT 0 NOT NULL,
	"contract_months" integer DEFAULT 0 NOT NULL,
	"total_contract_value_cents" bigint DEFAULT 0 NOT NULL,
	"estimated_internal_cost_cents" bigint DEFAULT 0 NOT NULL,
	"valid_until" date,
	"public_token_hash" text,
	"public_token_hint" text,
	"idempotency_key" text,
	"sent_at" timestamp with time zone,
	"first_viewed_at" timestamp with time zone,
	"last_viewed_at" timestamp with time zone,
	"view_count" integer DEFAULT 0 NOT NULL,
	"decided_at" timestamp with time zone,
	"client_decision_note" text,
	"client_signer_name" text,
	"client_signer_email" text,
	"client_signer_ip" "inet",
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "estimates_ws_id_uq" UNIQUE("workspace_id","id"),
	CONSTRAINT "estimates_ws_number_version_uq" UNIQUE("workspace_id","estimate_number","version_number"),
	CONSTRAINT "estimates_estimate_number_format_ck" CHECK ("estimates"."estimate_number" ~ '^EST-[0-9]{4}-[0-9]{4,}$'),
	CONSTRAINT "estimates_version_number_ck" CHECK ("estimates"."version_number" >= 1),
	CONSTRAINT "estimates_lineage_ck" CHECK (("estimates"."version_number" = 1 and "estimates"."root_estimate_id" is null and "estimates"."previous_version_id" is null) or ("estimates"."version_number" > 1 and "estimates"."root_estimate_id" is not null and "estimates"."previous_version_id" is not null and "estimates"."root_estimate_id" <> "estimates"."id" and "estimates"."previous_version_id" <> "estimates"."id")),
	CONSTRAINT "estimates_title_not_blank_ck" CHECK (length(btrim("estimates"."title")) > 0),
	CONSTRAINT "estimates_currency_ck" CHECK ("estimates"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "estimates_one_time_subtotal_cents_ck" CHECK ("estimates"."one_time_subtotal_cents" between 0 and 9007199254740991),
	CONSTRAINT "estimates_mrr_subtotal_cents_ck" CHECK ("estimates"."mrr_subtotal_cents" between 0 and 9007199254740991),
	CONSTRAINT "estimates_discount_bps_ck" CHECK ("estimates"."discount_bps" between 0 and 10000),
	CONSTRAINT "estimates_tax_bps_ck" CHECK ("estimates"."tax_bps" between 0 and 10000),
	CONSTRAINT "estimates_total_one_time_cents_ck" CHECK ("estimates"."total_one_time_cents" between 0 and 9007199254740991),
	CONSTRAINT "estimates_total_mrr_cents_ck" CHECK ("estimates"."total_mrr_cents" between 0 and 9007199254740991),
	CONSTRAINT "estimates_contract_months_ck" CHECK ("estimates"."contract_months" between 0 and 120),
	CONSTRAINT "estimates_total_contract_value_cents_ck" CHECK ("estimates"."total_contract_value_cents" between 0 and 9007199254740991),
	CONSTRAINT "estimates_total_contract_value_identity_ck" CHECK ("estimates"."total_contract_value_cents" = "estimates"."total_one_time_cents" + "estimates"."total_mrr_cents" * "estimates"."contract_months"),
	CONSTRAINT "estimates_internal_cost_cents_ck" CHECK ("estimates"."estimated_internal_cost_cents" between 0 and 9007199254740991),
	CONSTRAINT "estimates_view_count_ck" CHECK ("estimates"."view_count" >= 0),
	CONSTRAINT "estimates_public_token_hash_format_ck" CHECK ("estimates"."public_token_hash" is null or "estimates"."public_token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "estimates_sent_fields_ck" CHECK ("estimates"."status" not in ('sent', 'client_viewed', 'revision_requested', 'accepted_signed', 'declined') or ("estimates"."sent_at" is not null and "estimates"."public_token_hash" is not null and "estimates"."valid_until" is not null)),
	CONSTRAINT "estimates_viewed_fields_ck" CHECK ("estimates"."status" <> 'client_viewed' or ("estimates"."first_viewed_at" is not null and "estimates"."last_viewed_at" is not null and "estimates"."view_count" >= 1)),
	CONSTRAINT "estimates_accepted_fields_ck" CHECK ("estimates"."status" <> 'accepted_signed' or ("estimates"."decided_at" is not null and length(btrim(coalesce("estimates"."client_signer_name", ''))) > 0 and "estimates"."client_signer_email" is not null)),
	CONSTRAINT "estimates_decision_fields_ck" CHECK ("estimates"."status" not in ('declined', 'revision_requested') or "estimates"."decided_at" is not null),
	CONSTRAINT "estimates_superseded_not_latest_ck" CHECK ("estimates"."status" <> 'superseded' or not "estimates"."is_latest_version"),
	CONSTRAINT "estimates_version_ck" CHECK ("estimates"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "follow_ups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"assigned_to_user_id" text NOT NULL,
	"created_by_user_id" text,
	"lead_id" uuid,
	"deal_id" uuid,
	"company_id" uuid,
	"estimate_id" uuid,
	"type" "follow_up_type" NOT NULL,
	"status" "follow_up_status" DEFAULT 'pending' NOT NULL,
	"priority" integer DEFAULT 2 NOT NULL,
	"title" text NOT NULL,
	"context_brief" text,
	"due_at" timestamp with time zone NOT NULL,
	"snoozed_until" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"completed_by_user_id" text,
	"outcome_summary" text,
	"last_digest_sent_on" date,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "follow_ups_ws_id_uq" UNIQUE("workspace_id","id"),
	CONSTRAINT "follow_ups_target_ck" CHECK (num_nonnulls("follow_ups"."lead_id", "follow_ups"."deal_id", "follow_ups"."company_id", "follow_ups"."estimate_id") >= 1),
	CONSTRAINT "follow_ups_title_not_blank_ck" CHECK (length(btrim("follow_ups"."title")) > 0),
	CONSTRAINT "follow_ups_priority_ck" CHECK ("follow_ups"."priority" between 1 and 3),
	CONSTRAINT "follow_ups_completed_at_matches_status_ck" CHECK (("follow_ups"."status" = 'completed') = ("follow_ups"."completed_at" is not null)),
	CONSTRAINT "follow_ups_version_ck" CHECK ("follow_ups"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"contact_name" text,
	"contact_email" text,
	"contact_job_title" text,
	"company_name" text,
	"company_domain" text,
	"source" "lead_source" NOT NULL,
	"service_model" "service_model",
	"status" "lead_status" DEFAULT 'unassigned' NOT NULL,
	"estimated_budget_min_cents" bigint,
	"estimated_budget_max_cents" bigint,
	"target_start_date" date,
	"problem_statement" text,
	"tech_requirements_tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"assigned_to_user_id" text,
	"sla_due_at" timestamp with time zone NOT NULL,
	"first_contacted_at" timestamp with time zone,
	"disqualified_reason" text,
	"nurture_revisit_at" timestamp with time zone,
	"converted_at" timestamp with time zone,
	"converted_company_id" uuid,
	"converted_contact_id" uuid,
	"converted_deal_id" uuid,
	"archived_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leads_ws_id_uq" UNIQUE("workspace_id","id"),
	CONSTRAINT "leads_conversion_integrity_ck" CHECK (("leads"."status" = 'qualified_converted' and "leads"."converted_at" is not null and "leads"."converted_company_id" is not null and "leads"."converted_contact_id" is not null and "leads"."converted_deal_id" is not null) or ("leads"."status" <> 'qualified_converted' and "leads"."converted_at" is null and "leads"."converted_company_id" is null and "leads"."converted_contact_id" is null and "leads"."converted_deal_id" is null)),
	CONSTRAINT "leads_identity_ck" CHECK ("leads"."contact_email" is not null or "leads"."contact_name" is not null or "leads"."company_name" is not null),
	CONSTRAINT "leads_contact_email_format_ck" CHECK ("leads"."contact_email" is null or "leads"."contact_email" ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
	CONSTRAINT "leads_company_domain_normalized_ck" CHECK ("leads"."company_domain" is null or ("leads"."company_domain" = lower("leads"."company_domain") and "leads"."company_domain" !~ '[[:space:]/]')),
	CONSTRAINT "leads_budget_min_ck" CHECK ("leads"."estimated_budget_min_cents" is null or "leads"."estimated_budget_min_cents" between 0 and 9007199254740991),
	CONSTRAINT "leads_budget_max_ck" CHECK ("leads"."estimated_budget_max_cents" is null or "leads"."estimated_budget_max_cents" between 0 and 9007199254740991),
	CONSTRAINT "leads_budget_order_ck" CHECK ("leads"."estimated_budget_min_cents" is null or "leads"."estimated_budget_max_cents" is null or "leads"."estimated_budget_min_cents" <= "leads"."estimated_budget_max_cents"),
	CONSTRAINT "leads_disqualified_reason_ck" CHECK ("leads"."status" <> 'disqualified' or length(btrim(coalesce("leads"."disqualified_reason", ''))) > 0),
	CONSTRAINT "leads_nurture_revisit_ck" CHECK ("leads"."status" <> 'nurture' or "leads"."nurture_revisit_at" is not null),
	CONSTRAINT "leads_version_ck" CHECK ("leads"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_inviter_id_users_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_active_organization_id_organizations_id_fk" FOREIGN KEY ("active_organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_workspace_id_organizations_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_company_fk" FOREIGN KEY ("workspace_id","company_id") REFERENCES "public"."companies"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_deal_fk" FOREIGN KEY ("workspace_id","deal_id") REFERENCES "public"."deals"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_workspace_id_organizations_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_workspace_id_organizations_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_company_fk" FOREIGN KEY ("workspace_id","company_id") REFERENCES "public"."companies"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_workspace_id_organizations_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_company_fk" FOREIGN KEY ("workspace_id","company_id") REFERENCES "public"."companies"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deals" ADD CONSTRAINT "deals_primary_contact_fk" FOREIGN KEY ("workspace_id","primary_contact_id") REFERENCES "public"."contacts"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_line_items" ADD CONSTRAINT "estimate_line_items_workspace_id_organizations_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_line_items" ADD CONSTRAINT "estimate_line_items_estimate_fk" FOREIGN KEY ("workspace_id","estimate_id") REFERENCES "public"."estimates"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_workspace_id_organizations_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_deal_company_fk" FOREIGN KEY ("workspace_id","deal_id","company_id") REFERENCES "public"."deals"("workspace_id","id","company_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_company_fk" FOREIGN KEY ("workspace_id","company_id") REFERENCES "public"."companies"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_root_fk" FOREIGN KEY ("workspace_id","root_estimate_id") REFERENCES "public"."estimates"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimates" ADD CONSTRAINT "estimates_previous_version_fk" FOREIGN KEY ("workspace_id","previous_version_id") REFERENCES "public"."estimates"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_workspace_id_organizations_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_assigned_to_user_id_users_id_fk" FOREIGN KEY ("assigned_to_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_completed_by_user_id_users_id_fk" FOREIGN KEY ("completed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_lead_fk" FOREIGN KEY ("workspace_id","lead_id") REFERENCES "public"."leads"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_deal_fk" FOREIGN KEY ("workspace_id","deal_id") REFERENCES "public"."deals"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_company_fk" FOREIGN KEY ("workspace_id","company_id") REFERENCES "public"."companies"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_estimate_fk" FOREIGN KEY ("workspace_id","estimate_id") REFERENCES "public"."estimates"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_workspace_id_organizations_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_assigned_to_user_id_users_id_fk" FOREIGN KEY ("assigned_to_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_converted_company_fk" FOREIGN KEY ("workspace_id","converted_company_id") REFERENCES "public"."companies"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_converted_contact_fk" FOREIGN KEY ("workspace_id","converted_contact_id") REFERENCES "public"."contacts"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_converted_deal_fk" FOREIGN KEY ("workspace_id","converted_deal_id") REFERENCES "public"."deals"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_provider_account_uq" ON "accounts" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "accounts_user_id_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "invitations_organization_status_idx" ON "invitations" USING btree ("organization_id","status","expires_at");--> statement-breakpoint
CREATE INDEX "invitations_email_status_idx" ON "invitations" USING btree (lower("email"),"status");--> statement-breakpoint
CREATE INDEX "invitations_inviter_id_idx" ON "invitations" USING btree ("inviter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_pending_email_uq" ON "invitations" USING btree ("organization_id",lower("email")) WHERE "invitations"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "members_organization_user_uq" ON "members" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "members_user_id_idx" ON "members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "members_organization_role_idx" ON "members" USING btree ("organization_id","role");--> statement-breakpoint
CREATE UNIQUE INDEX "organizations_slug_uq" ON "organizations" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_uq" ON "sessions" USING btree ("token");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "sessions_active_organization_id_idx" ON "sessions" USING btree ("active_organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_uq" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "verifications_identifier_idx" ON "verifications" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "verifications_expires_at_idx" ON "verifications" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "activities_ws_entity_idx" ON "activities" USING btree ("workspace_id","entity_type","entity_id","created_at");--> statement-breakpoint
CREATE INDEX "activities_ws_company_idx" ON "activities" USING btree ("workspace_id","company_id","created_at") WHERE "activities"."company_id" is not null;--> statement-breakpoint
CREATE INDEX "activities_ws_deal_idx" ON "activities" USING btree ("workspace_id","deal_id","created_at") WHERE "activities"."deal_id" is not null;--> statement-breakpoint
CREATE INDEX "activities_ws_created_idx" ON "activities" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "activities_ws_event_type_idx" ON "activities" USING btree ("workspace_id","event_type","created_at");--> statement-breakpoint
CREATE INDEX "activities_ws_actor_idx" ON "activities" USING btree ("workspace_id","actor_user_id","created_at") WHERE "activities"."actor_user_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "companies_ws_domain_active_uq" ON "companies" USING btree ("workspace_id",lower("domain")) WHERE "companies"."domain" is not null and "companies"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "companies_ws_owner_idx" ON "companies" USING btree ("workspace_id","owner_user_id") WHERE "companies"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "companies_ws_created_idx" ON "companies" USING btree ("workspace_id","created_at","id") WHERE "companies"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "companies_ws_name_idx" ON "companies" USING btree ("workspace_id",lower("name")) WHERE "companies"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "companies_name_trgm_idx" ON "companies" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "companies_domain_trgm_idx" ON "companies" USING gin ("domain" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "companies_tech_stack_tags_gin_idx" ON "companies" USING gin ("tech_stack_tags");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_ws_email_active_uq" ON "contacts" USING btree ("workspace_id",lower("email")) WHERE "contacts"."email" is not null and "contacts"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_ws_company_primary_uq" ON "contacts" USING btree ("workspace_id","company_id") WHERE "contacts"."is_primary" and "contacts"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "contacts_ws_company_idx" ON "contacts" USING btree ("workspace_id","company_id") WHERE "contacts"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "contacts_ws_created_idx" ON "contacts" USING btree ("workspace_id","created_at","id") WHERE "contacts"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "contacts_first_name_trgm_idx" ON "contacts" USING gin ("first_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "contacts_last_name_trgm_idx" ON "contacts" USING gin ("last_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "contacts_email_trgm_idx" ON "contacts" USING gin ("email" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "deals_ws_stage_close_idx" ON "deals" USING btree ("workspace_id","stage","expected_close_date","id") WHERE "deals"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "deals_ws_owner_stage_idx" ON "deals" USING btree ("workspace_id","owner_user_id","stage") WHERE "deals"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "deals_ws_company_idx" ON "deals" USING btree ("workspace_id","company_id");--> statement-breakpoint
CREATE INDEX "deals_ws_primary_contact_idx" ON "deals" USING btree ("workspace_id","primary_contact_id") WHERE "deals"."primary_contact_id" is not null;--> statement-breakpoint
CREATE INDEX "deals_ws_open_last_activity_idx" ON "deals" USING btree ("workspace_id","last_activity_at") WHERE "deals"."archived_at" is null and "deals"."stage" not in ('closed_won', 'closed_lost');--> statement-breakpoint
CREATE INDEX "deals_ws_closed_at_idx" ON "deals" USING btree ("workspace_id","closed_at","stage") WHERE "deals"."closed_at" is not null and "deals"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "deals_title_trgm_idx" ON "deals" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "estimate_line_items_ws_estimate_sort_idx" ON "estimate_line_items" USING btree ("workspace_id","estimate_id","sort_order","id");--> statement-breakpoint
CREATE INDEX "estimate_line_items_ws_category_idx" ON "estimate_line_items" USING btree ("workspace_id","category");--> statement-breakpoint
CREATE UNIQUE INDEX "estimates_ws_number_latest_uq" ON "estimates" USING btree ("workspace_id","estimate_number") WHERE "estimates"."is_latest_version";--> statement-breakpoint
CREATE UNIQUE INDEX "estimates_ws_number_accepted_uq" ON "estimates" USING btree ("workspace_id","estimate_number") WHERE "estimates"."status" = 'accepted_signed';--> statement-breakpoint
CREATE UNIQUE INDEX "estimates_public_token_hash_uq" ON "estimates" USING btree ("public_token_hash") WHERE "estimates"."public_token_hash" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "estimates_ws_idempotency_key_uq" ON "estimates" USING btree ("workspace_id","idempotency_key") WHERE "estimates"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "estimates_ws_deal_idx" ON "estimates" USING btree ("workspace_id","deal_id","version_number");--> statement-breakpoint
CREATE INDEX "estimates_ws_company_idx" ON "estimates" USING btree ("workspace_id","company_id","created_at");--> statement-breakpoint
CREATE INDEX "estimates_ws_latest_status_idx" ON "estimates" USING btree ("workspace_id","status","valid_until","id") WHERE "estimates"."is_latest_version";--> statement-breakpoint
CREATE INDEX "estimates_ws_sent_at_idx" ON "estimates" USING btree ("workspace_id","sent_at") WHERE "estimates"."sent_at" is not null;--> statement-breakpoint
CREATE INDEX "estimates_open_valid_until_idx" ON "estimates" USING btree ("valid_until") WHERE "estimates"."status" in ('sent', 'client_viewed', 'revision_requested');--> statement-breakpoint
CREATE INDEX "estimates_ws_root_idx" ON "estimates" USING btree ("workspace_id","root_estimate_id") WHERE "estimates"."root_estimate_id" is not null;--> statement-breakpoint
CREATE INDEX "estimates_title_trgm_idx" ON "estimates" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "follow_ups_ws_assignee_due_idx" ON "follow_ups" USING btree ("workspace_id","assigned_to_user_id","due_at","id") WHERE "follow_ups"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "follow_ups_ws_due_idx" ON "follow_ups" USING btree ("workspace_id","due_at","priority") WHERE "follow_ups"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "follow_ups_pending_digest_idx" ON "follow_ups" USING btree ("due_at","last_digest_sent_on") WHERE "follow_ups"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "follow_ups_ws_lead_idx" ON "follow_ups" USING btree ("workspace_id","lead_id","status") WHERE "follow_ups"."lead_id" is not null;--> statement-breakpoint
CREATE INDEX "follow_ups_ws_deal_idx" ON "follow_ups" USING btree ("workspace_id","deal_id","status") WHERE "follow_ups"."deal_id" is not null;--> statement-breakpoint
CREATE INDEX "follow_ups_ws_company_idx" ON "follow_ups" USING btree ("workspace_id","company_id","status") WHERE "follow_ups"."company_id" is not null;--> statement-breakpoint
CREATE INDEX "follow_ups_ws_estimate_idx" ON "follow_ups" USING btree ("workspace_id","estimate_id","status") WHERE "follow_ups"."estimate_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "leads_converted_deal_uq" ON "leads" USING btree ("converted_deal_id") WHERE "leads"."converted_deal_id" is not null;--> statement-breakpoint
CREATE INDEX "leads_ws_status_sla_idx" ON "leads" USING btree ("workspace_id","status","sla_due_at","id") WHERE "leads"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "leads_ws_sla_open_idx" ON "leads" USING btree ("workspace_id","sla_due_at") WHERE "leads"."first_contacted_at" is null and "leads"."archived_at" is null and "leads"."status" in ('unassigned', 'attempting_contact');--> statement-breakpoint
CREATE INDEX "leads_ws_assignee_status_idx" ON "leads" USING btree ("workspace_id","assigned_to_user_id","status") WHERE "leads"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "leads_ws_created_idx" ON "leads" USING btree ("workspace_id","created_at","id") WHERE "leads"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "leads_ws_source_created_idx" ON "leads" USING btree ("workspace_id","source","created_at");--> statement-breakpoint
CREATE INDEX "leads_ws_contact_email_idx" ON "leads" USING btree ("workspace_id",lower("contact_email"));--> statement-breakpoint
CREATE INDEX "leads_ws_company_domain_idx" ON "leads" USING btree ("workspace_id","company_domain");--> statement-breakpoint
CREATE INDEX "leads_ws_nurture_revisit_idx" ON "leads" USING btree ("workspace_id","nurture_revisit_at") WHERE "leads"."status" = 'nurture' and "leads"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "leads_company_name_trgm_idx" ON "leads" USING gin ("company_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "leads_contact_name_trgm_idx" ON "leads" USING gin ("contact_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "leads_contact_email_trgm_idx" ON "leads" USING gin ("contact_email" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "leads_tech_requirements_tags_gin_idx" ON "leads" USING gin ("tech_requirements_tags");