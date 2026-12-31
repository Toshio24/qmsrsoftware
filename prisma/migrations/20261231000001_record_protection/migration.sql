-- Records are protected inside Postgres itself, whatever code or credential
-- issues the statement. 21 CFR Part 11 / ISO 13485 4.2.5.

CREATE FUNCTION prevent_modification() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Table "%" is append-only: % is not permitted', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION prevent_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Table "%" does not allow hard deletes: use a status field instead', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

-- The content submitted for signature can never change, and a closed round is final.
CREATE FUNCTION protect_review_round() RETURNS trigger AS $$
BEGIN
  IF OLD."closedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Closed review rounds are immutable';
  END IF;
  IF NEW."content"::text IS DISTINCT FROM OLD."content"::text
     OR (NEW."documentId", NEW."revisionNumber", NEW."title", NEW."contentHash", NEW."changeSummary", NEW."submittedById", NEW."submittedAt", NEW."approverId")
     IS DISTINCT FROM (OLD."documentId", OLD."revisionNumber", OLD."title", OLD."contentHash", OLD."changeSummary", OLD."submittedById", OLD."submittedAt", OLD."approverId") THEN
    RAISE EXCEPTION 'Submitted review content is immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION protect_review_decision() RETURNS trigger AS $$
BEGIN
  IF OLD."decidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'A recorded review decision is immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER review_rounds_protect BEFORE UPDATE ON "review_rounds"
  FOR EACH ROW EXECUTE FUNCTION protect_review_round();
CREATE TRIGGER review_assignments_protect BEFORE UPDATE ON "review_assignments"
  FOR EACH ROW EXECUTE FUNCTION protect_review_decision();

CREATE TRIGGER audit_log_no_modify BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON "audit_log"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER e_signatures_no_modify BEFORE UPDATE OR DELETE ON "e_signatures"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER e_signatures_no_truncate BEFORE TRUNCATE ON "e_signatures"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER document_updates_no_modify BEFORE UPDATE OR DELETE ON "document_updates"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER document_updates_no_truncate BEFORE TRUNCATE ON "document_updates"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER document_checkpoints_no_modify BEFORE UPDATE OR DELETE ON "document_checkpoints"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER document_checkpoints_no_truncate BEFORE TRUNCATE ON "document_checkpoints"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER template_versions_no_modify BEFORE UPDATE OR DELETE ON "template_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER template_versions_no_truncate BEFORE TRUNCATE ON "template_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER assets_no_modify BEFORE UPDATE OR DELETE ON "assets"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER assets_no_truncate BEFORE TRUNCATE ON "assets"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER user_need_versions_no_modify BEFORE UPDATE OR DELETE ON "user_need_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER user_need_versions_no_truncate BEFORE TRUNCATE ON "user_need_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER design_input_versions_no_modify BEFORE UPDATE OR DELETE ON "design_input_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER design_input_versions_no_truncate BEFORE TRUNCATE ON "design_input_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER design_output_versions_no_modify BEFORE UPDATE OR DELETE ON "design_output_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER design_output_versions_no_truncate BEFORE TRUNCATE ON "design_output_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER risk_item_versions_no_modify BEFORE UPDATE OR DELETE ON "risk_item_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER risk_item_versions_no_truncate BEFORE TRUNCATE ON "risk_item_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER risk_control_versions_no_modify BEFORE UPDATE OR DELETE ON "risk_control_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER risk_control_versions_no_truncate BEFORE TRUNCATE ON "risk_control_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER verification_test_versions_no_modify BEFORE UPDATE OR DELETE ON "verification_test_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER verification_test_versions_no_truncate BEFORE TRUNCATE ON "verification_test_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER validation_test_versions_no_modify BEFORE UPDATE OR DELETE ON "validation_test_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER validation_test_versions_no_truncate BEFORE TRUNCATE ON "validation_test_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER supplier_versions_no_modify BEFORE UPDATE OR DELETE ON "supplier_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER supplier_versions_no_truncate BEFORE TRUNCATE ON "supplier_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER supplier_audit_versions_no_modify BEFORE UPDATE OR DELETE ON "supplier_audit_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER supplier_audit_versions_no_truncate BEFORE TRUNCATE ON "supplier_audit_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER capa_versions_no_modify BEFORE UPDATE OR DELETE ON "capa_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER capa_versions_no_truncate BEFORE TRUNCATE ON "capa_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER nonconformance_versions_no_modify BEFORE UPDATE OR DELETE ON "nonconformance_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER nonconformance_versions_no_truncate BEFORE TRUNCATE ON "nonconformance_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER complaint_versions_no_modify BEFORE UPDATE OR DELETE ON "complaint_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER complaint_versions_no_truncate BEFORE TRUNCATE ON "complaint_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER internal_audit_versions_no_modify BEFORE UPDATE OR DELETE ON "internal_audit_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER internal_audit_versions_no_truncate BEFORE TRUNCATE ON "internal_audit_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER management_review_versions_no_modify BEFORE UPDATE OR DELETE ON "management_review_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER management_review_versions_no_truncate BEFORE TRUNCATE ON "management_review_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER training_record_versions_no_modify BEFORE UPDATE OR DELETE ON "training_record_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER training_record_versions_no_truncate BEFORE TRUNCATE ON "training_record_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER equipment_versions_no_modify BEFORE UPDATE OR DELETE ON "equipment_versions"
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();
CREATE TRIGGER equipment_versions_no_truncate BEFORE TRUNCATE ON "equipment_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER trace_items_no_delete BEFORE DELETE ON "trace_items"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trace_items_no_truncate BEFORE TRUNCATE ON "trace_items"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();

CREATE TRIGGER trace_links_no_delete BEFORE DELETE ON "trace_links"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER trace_links_no_truncate BEFORE TRUNCATE ON "trace_links"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();

CREATE TRIGGER folders_no_delete BEFORE DELETE ON "folders"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER folders_no_truncate BEFORE TRUNCATE ON "folders"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();

CREATE TRIGGER attachments_no_delete BEFORE DELETE ON "attachments"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER attachments_no_truncate BEFORE TRUNCATE ON "attachments"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();

CREATE TRIGGER custom_fields_no_delete BEFORE DELETE ON "custom_fields"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER custom_fields_no_truncate BEFORE TRUNCATE ON "custom_fields"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();

CREATE TRIGGER documents_no_delete BEFORE DELETE ON "documents"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER documents_no_truncate BEFORE TRUNCATE ON "documents"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();

CREATE TRIGGER review_rounds_no_delete BEFORE DELETE ON "review_rounds"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER review_rounds_no_truncate BEFORE TRUNCATE ON "review_rounds"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();

CREATE TRIGGER review_assignments_no_delete BEFORE DELETE ON "review_assignments"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER review_assignments_no_truncate BEFORE TRUNCATE ON "review_assignments"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();

CREATE TRIGGER comments_no_delete BEFORE DELETE ON "comments"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER comments_no_truncate BEFORE TRUNCATE ON "comments"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();

CREATE TRIGGER test_results_no_delete BEFORE DELETE ON "test_results"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER test_results_no_truncate BEFORE TRUNCATE ON "test_results"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();
