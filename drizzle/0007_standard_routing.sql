CREATE TABLE "standard_routing_lines" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "standard_routing_lines_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"remark" text DEFAULT '' NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"modified_by" bigint,
	"modified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"standard_routing_id" bigint NOT NULL,
	"seq" integer NOT NULL,
	"process_id" bigint NOT NULL,
	"inspect" boolean DEFAULT false NOT NULL,
	CONSTRAINT "standard_routing_lines_seq_check" CHECK ("standard_routing_lines"."seq" > 0)
);
--> statement-breakpoint
CREATE TABLE "standard_routings" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "standard_routings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"remark" text DEFAULT '' NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"modified_by" bigint,
	"modified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "standard_routings_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "unit_conversions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "unit_conversions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"remark" text DEFAULT '' NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"modified_by" bigint,
	"modified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"unit" text NOT NULL,
	"factor" numeric(18, 6) NOT NULL,
	"base_unit" text NOT NULL,
	CONSTRAINT "unit_conversions_unit_base_unique" UNIQUE("unit","base_unit"),
	CONSTRAINT "unit_conversions_factor_check" CHECK ("unit_conversions"."factor" > 0),
	CONSTRAINT "unit_conversions_unit_check" CHECK ("unit_conversions"."unit" <> "unit_conversions"."base_unit")
);
--> statement-breakpoint
ALTER TABLE "bom_lines" ADD COLUMN "process_id" bigint;--> statement-breakpoint
ALTER TABLE "bom_lines" ADD COLUMN "process_nth" integer;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "standard_routing_id" bigint;--> statement-breakpoint
ALTER TABLE "standard_routing_lines" ADD CONSTRAINT "standard_routing_lines_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_routing_lines" ADD CONSTRAINT "standard_routing_lines_modified_by_users_id_fk" FOREIGN KEY ("modified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_routing_lines" ADD CONSTRAINT "standard_routing_lines_standard_routing_id_standard_routings_id_fk" FOREIGN KEY ("standard_routing_id") REFERENCES "public"."standard_routings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_routing_lines" ADD CONSTRAINT "standard_routing_lines_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_routings" ADD CONSTRAINT "standard_routings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "standard_routings" ADD CONSTRAINT "standard_routings_modified_by_users_id_fk" FOREIGN KEY ("modified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_conversions" ADD CONSTRAINT "unit_conversions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unit_conversions" ADD CONSTRAINT "unit_conversions_modified_by_users_id_fk" FOREIGN KEY ("modified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_standard_routing_id_standard_routings_id_fk" FOREIGN KEY ("standard_routing_id") REFERENCES "public"."standard_routings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "items_standard_routing_index" ON "items" USING btree ("standard_routing_id");--> statement-breakpoint
ALTER TABLE "bom_lines" ADD CONSTRAINT "bom_lines_process_check" CHECK (("bom_lines"."process_id" is null) = ("bom_lines"."process_nth" is null) and "bom_lines"."process_nth" > 0);--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_standard_routing_check" CHECK ("items"."procurement" <> 'buy' or "items"."standard_routing_id" is null);--> statement-breakpoint
-- 한 번의 저장에서 공정 순서를 서로 바꿀 수 있도록 저장이 끝날 때 검사한다.
ALTER TABLE "standard_routing_lines" ADD CONSTRAINT "standard_routing_lines_seq_unique"
	UNIQUE ("standard_routing_id", "seq") DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
-- BOM의 사용 공정은 품목별공정의 줄 대신 공정과, 같은 공정이 여러 번 나올 때의 번째로 저장한다.
UPDATE "bom_lines" b SET "process_id" = p."process_id", "process_nth" = p."nth" FROM (
	SELECT "id", "process_id", row_number() OVER (PARTITION BY "item_id", "process_id" ORDER BY "seq") AS "nth" FROM "item_processes"
) p WHERE p."id" = b."item_process_id";--> statement-breakpoint
ALTER TABLE "bom_lines" DROP CONSTRAINT "bom_lines_item_process_id_item_processes_id_fk";
--> statement-breakpoint
ALTER TABLE "bom_lines" DROP COLUMN "item_process_id";--> statement-breakpoint
-- 품목등록에 있던 단위환산을 쓰던 추가 권한은 품목별 단위환산도 그대로 쓴다.
INSERT INTO "role_screens" ("role_id", "screen", "scope")
	SELECT "role_id", 'item-units', "scope" FROM "role_screens" WHERE "screen" = 'items';--> statement-breakpoint
-- 여러 품목에 영향을 주는 새 화면은 조회만 준다.
INSERT INTO "role_screens" ("role_id", "screen", "scope")
	SELECT DISTINCT "role_id", n."screen", 'read' FROM "role_screens" s, (VALUES ('standard-routings'), ('unit-conversions')) n("screen")
	WHERE s."screen" IN ('items', 'routing');
