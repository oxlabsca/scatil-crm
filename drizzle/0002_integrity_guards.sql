-- Rules the schema builder cannot express. Each one backs a promise the
-- application makes, so that a bug or a manual SQL session cannot break it.

-- 1. A sent estimate is the permanent record of what was offered.
--    Once a version leaves draft/internal_review, only its workflow and client
--    response columns may change. Price, scope, terms, validity and lineage
--    are frozen; a change request must create a new version instead.
CREATE FUNCTION guard_estimate_immutability() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  mutable text[] := ARRAY[
    'status', 'is_latest_version', 'first_viewed_at', 'last_viewed_at',
    'view_count', 'decided_at', 'client_decision_note', 'client_signer_name',
    'client_signer_email', 'client_signer_ip', 'version', 'updated_at'
  ];
BEGIN
  IF OLD.status IN ('draft', 'internal_review') THEN
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'estimate % v% is immutable once sent', OLD.estimate_number, OLD.version_number
      USING ERRCODE = 'restrict_violation', CONSTRAINT = 'estimates_immutable_after_send';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER estimates_immutable_after_send
  BEFORE UPDATE ON estimates
  FOR EACH ROW EXECUTE FUNCTION guard_estimate_immutability();
--> statement-breakpoint

-- 2. The line items of a sent estimate are frozen with it.
--    When the parent row is gone (a cascading delete of an unsent draft, or an
--    explicit workspace purge) there is nothing left to protect, so the
--    lookup finds no row and the change is allowed.
CREATE FUNCTION guard_estimate_line_immutability() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_id uuid;
  parent_status estimate_status;
BEGIN
  IF TG_OP = 'DELETE' THEN parent_id := OLD.estimate_id; ELSE parent_id := NEW.estimate_id; END IF;
  SELECT status INTO parent_status FROM estimates WHERE id = parent_id;
  IF FOUND AND parent_status NOT IN ('draft', 'internal_review') THEN
    RAISE EXCEPTION 'line items of a sent estimate are immutable'
      USING ERRCODE = 'restrict_violation', CONSTRAINT = 'estimate_line_items_immutable_after_send';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER estimate_line_items_immutable_after_send
  BEFORE INSERT OR UPDATE OR DELETE ON estimate_line_items
  FOR EACH ROW EXECUTE FUNCTION guard_estimate_line_immutability();
--> statement-breakpoint

-- 3. The activity timeline is append-only. Rows are never rewritten; a
--    correction is a new event. DELETE stays possible so that a workspace can
--    be purged deliberately, in foreign-key order.
CREATE FUNCTION guard_activity_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'activities are append-only'
    USING ERRCODE = 'restrict_violation', CONSTRAINT = 'activities_append_only';
END $$;
--> statement-breakpoint
CREATE TRIGGER activities_append_only
  BEFORE UPDATE ON activities
  FOR EACH ROW EXECUTE FUNCTION guard_activity_append_only();
