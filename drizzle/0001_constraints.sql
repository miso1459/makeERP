CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
-- 한 번의 저장에서 공정 순서나 사용기간을 서로 바꿀 수 있도록 저장이 끝날 때 검사한다.
ALTER TABLE "item_processes" ADD CONSTRAINT "item_processes_item_seq_unique"
	UNIQUE ("item_id", "seq") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_period_exclude"
	EXCLUDE USING gist (
		"parent_id" WITH =,
		"child_id" WITH =,
		daterange("start_date", "end_date", '[]') WITH &&
	) WHERE ("is_active") DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
ALTER TABLE "part_list_lines" ADD CONSTRAINT "part_list_lines_period_exclude"
	EXCLUDE USING gist (
		"part_list_id" WITH =,
		"child_id" WITH =,
		daterange("start_date", "end_date", '[]') WITH &&
	) DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
CREATE FUNCTION audit_log_protect() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION '변경 이력은 고치거나 지울 수 없습니다.';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_protect BEFORE UPDATE OR DELETE ON "audit_log"
	FOR EACH ROW EXECUTE FUNCTION audit_log_protect();
--> statement-breakpoint
CREATE TRIGGER audit_log_protect_truncate BEFORE TRUNCATE ON "audit_log"
	FOR EACH STATEMENT EXECUTE FUNCTION audit_log_protect();
