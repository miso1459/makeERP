CREATE TABLE "closings" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "closings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"remark" text DEFAULT '' NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"modified_by" bigint,
	"modified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"kind" text NOT NULL,
	"partner_id" bigint NOT NULL,
	"month" date NOT NULL,
	"in_amount" numeric(18, 0) NOT NULL,
	"return_amount" numeric(18, 0) NOT NULL,
	"paid_amount" numeric(18, 0) NOT NULL,
	"carry_in" numeric(18, 0) NOT NULL,
	"amount" numeric(18, 0) NOT NULL,
	"carry_out" numeric(18, 0) NOT NULL,
	CONSTRAINT "closings_key_unique" UNIQUE("kind","partner_id","month"),
	CONSTRAINT "closings_kind_check" CHECK ("closings"."kind" in ('purchase', 'subcontract', 'sales'))
);
--> statement-breakpoint
CREATE TABLE "doc_lines" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "doc_lines_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"remark" text DEFAULT '' NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"modified_by" bigint,
	"modified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"doc_id" bigint NOT NULL,
	"seq" integer NOT NULL,
	"item_id" bigint NOT NULL,
	"qty" numeric(18, 6) NOT NULL,
	"bad_qty" numeric(18, 6),
	"request_qty" numeric(18, 6),
	"unit" text NOT NULL,
	"factor" numeric(18, 6) DEFAULT '1' NOT NULL,
	"base_qty" numeric(18, 6) NOT NULL,
	"price" numeric(18, 4),
	"price_kind" text,
	"amount" numeric(18, 0),
	"due_date" date,
	"source_line_id" bigint,
	"part_id" bigint,
	"step_id" bigint,
	"stock_state" text,
	"lot_id" bigint,
	"lot_no" text DEFAULT '' NOT NULL,
	"lot_picks" jsonb,
	"vendor_lot" text DEFAULT '' NOT NULL,
	"expiry" date,
	"system_qty" numeric(18, 6),
	"supply" text,
	"disposal" text,
	"defect_type_id" bigint,
	"reason" text DEFAULT '' NOT NULL,
	"return_free" boolean,
	"closing_id" bigint,
	CONSTRAINT "doc_lines_price_kind_check" CHECK ("doc_lines"."price_kind" in ('final', 'provisional')),
	CONSTRAINT "doc_lines_stock_state_check" CHECK ("doc_lines"."stock_state" in ('ok', 'bad')),
	CONSTRAINT "doc_lines_supply_check" CHECK ("doc_lines"."supply" in ('free', 'paid')),
	CONSTRAINT "doc_lines_disposal_check" CHECK ("doc_lines"."disposal" in ('scrap', 'pass')),
	CONSTRAINT "doc_lines_qty_check" CHECK ("doc_lines"."qty" >= 0 and "doc_lines"."base_qty" >= 0 and "doc_lines"."bad_qty" >= 0),
	CONSTRAINT "doc_lines_price_check" CHECK ("doc_lines"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "docs" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "docs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"remark" text DEFAULT '' NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"modified_by" bigint,
	"modified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"kind" text NOT NULL,
	"no" text NOT NULL,
	"doc_date" date NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"partner_id" bigint,
	"warehouse_id" bigint,
	"to_warehouse_id" bigint,
	"is_closed" boolean DEFAULT false NOT NULL,
	"copied_from" bigint,
	"confirmed_by" bigint,
	"confirmed_at" timestamp with time zone,
	CONSTRAINT "docs_no_unique" UNIQUE("no"),
	CONSTRAINT "docs_status_check" CHECK ("docs"."status" in ('draft', 'waiting', 'confirmed', 'canceled'))
);
--> statement-breakpoint
CREATE TABLE "lots" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "lots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"item_id" bigint NOT NULL,
	"lot_no" text NOT NULL,
	"made_date" date NOT NULL,
	"expiry" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lots_item_lot_no_unique" UNIQUE("item_id","lot_no")
);
--> statement-breakpoint
CREATE TABLE "order_parts" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "order_parts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"line_id" bigint NOT NULL,
	"step_id" bigint,
	"item_id" bigint NOT NULL,
	"unit_qty" numeric(24, 10) NOT NULL,
	"supply" text,
	"price" numeric(18, 4)
);
--> statement-breakpoint
CREATE TABLE "order_steps" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "order_steps_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"line_id" bigint NOT NULL,
	"seq" integer NOT NULL,
	"process_id" bigint,
	"name" text NOT NULL,
	"inspect" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock" (
	"item_id" bigint NOT NULL,
	"warehouse_id" bigint NOT NULL,
	"state" text NOT NULL,
	"lot_id" bigint,
	"qty" numeric(18, 6) NOT NULL,
	CONSTRAINT "stock_key_unique" UNIQUE NULLS NOT DISTINCT("item_id","warehouse_id","state","lot_id")
);
--> statement-breakpoint
CREATE TABLE "stock_closings" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_closings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"remark" text DEFAULT '' NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"modified_by" bigint,
	"modified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"month" date NOT NULL,
	CONSTRAINT "stock_closings_month_unique" UNIQUE("month")
);
--> statement-breakpoint
CREATE TABLE "stock_ledger" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_ledger_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"date" date NOT NULL,
	"item_id" bigint NOT NULL,
	"warehouse_id" bigint NOT NULL,
	"state" text NOT NULL,
	"lot_id" bigint,
	"qty" numeric(18, 6) NOT NULL,
	"doc_id" bigint NOT NULL,
	"line_id" bigint,
	"reverses" bigint,
	"offset_of" bigint,
	"offset_lot_id" bigint,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_ledger_reverses_unique" UNIQUE("reverses"),
	CONSTRAINT "stock_ledger_state_check" CHECK ("stock_ledger"."state" in ('ok', 'wait', 'bad', 'hold')),
	CONSTRAINT "stock_ledger_qty_check" CHECK ("stock_ledger"."qty" <> 0)
);
--> statement-breakpoint
ALTER TABLE "prices" ADD COLUMN "source_line_id" bigint;--> statement-breakpoint
ALTER TABLE "prices" ADD COLUMN "prev_price" numeric(18, 4);--> statement-breakpoint
ALTER TABLE "closings" ADD CONSTRAINT "closings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closings" ADD CONSTRAINT "closings_modified_by_users_id_fk" FOREIGN KEY ("modified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closings" ADD CONSTRAINT "closings_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_lines" ADD CONSTRAINT "doc_lines_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_lines" ADD CONSTRAINT "doc_lines_modified_by_users_id_fk" FOREIGN KEY ("modified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_lines" ADD CONSTRAINT "doc_lines_doc_id_docs_id_fk" FOREIGN KEY ("doc_id") REFERENCES "public"."docs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_lines" ADD CONSTRAINT "doc_lines_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_lines" ADD CONSTRAINT "doc_lines_source_line_id_doc_lines_id_fk" FOREIGN KEY ("source_line_id") REFERENCES "public"."doc_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_lines" ADD CONSTRAINT "doc_lines_part_id_order_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."order_parts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_lines" ADD CONSTRAINT "doc_lines_step_id_order_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."order_steps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_lines" ADD CONSTRAINT "doc_lines_lot_id_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_lines" ADD CONSTRAINT "doc_lines_defect_type_id_defect_types_id_fk" FOREIGN KEY ("defect_type_id") REFERENCES "public"."defect_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc_lines" ADD CONSTRAINT "doc_lines_closing_id_closings_id_fk" FOREIGN KEY ("closing_id") REFERENCES "public"."closings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs" ADD CONSTRAINT "docs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs" ADD CONSTRAINT "docs_modified_by_users_id_fk" FOREIGN KEY ("modified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs" ADD CONSTRAINT "docs_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs" ADD CONSTRAINT "docs_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs" ADD CONSTRAINT "docs_to_warehouse_id_warehouses_id_fk" FOREIGN KEY ("to_warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs" ADD CONSTRAINT "docs_copied_from_docs_id_fk" FOREIGN KEY ("copied_from") REFERENCES "public"."docs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "docs" ADD CONSTRAINT "docs_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lots" ADD CONSTRAINT "lots_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_parts" ADD CONSTRAINT "order_parts_line_id_doc_lines_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."doc_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_parts" ADD CONSTRAINT "order_parts_step_id_order_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."order_steps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_parts" ADD CONSTRAINT "order_parts_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_steps" ADD CONSTRAINT "order_steps_line_id_doc_lines_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."doc_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_steps" ADD CONSTRAINT "order_steps_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock" ADD CONSTRAINT "stock_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock" ADD CONSTRAINT "stock_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock" ADD CONSTRAINT "stock_lot_id_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_closings" ADD CONSTRAINT "stock_closings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_closings" ADD CONSTRAINT "stock_closings_modified_by_users_id_fk" FOREIGN KEY ("modified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_lot_id_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_doc_id_docs_id_fk" FOREIGN KEY ("doc_id") REFERENCES "public"."docs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_line_id_doc_lines_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."doc_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_reverses_stock_ledger_id_fk" FOREIGN KEY ("reverses") REFERENCES "public"."stock_ledger"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_offset_of_stock_ledger_id_fk" FOREIGN KEY ("offset_of") REFERENCES "public"."stock_ledger"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_offset_lot_id_lots_id_fk" FOREIGN KEY ("offset_lot_id") REFERENCES "public"."lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "doc_lines_doc_index" ON "doc_lines" USING btree ("doc_id");--> statement-breakpoint
CREATE INDEX "doc_lines_item_index" ON "doc_lines" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "doc_lines_source_index" ON "doc_lines" USING btree ("source_line_id");--> statement-breakpoint
CREATE INDEX "doc_lines_part_index" ON "doc_lines" USING btree ("part_id");--> statement-breakpoint
CREATE INDEX "doc_lines_closing_index" ON "doc_lines" USING btree ("closing_id");--> statement-breakpoint
CREATE INDEX "docs_kind_index" ON "docs" USING btree ("kind","doc_date");--> statement-breakpoint
CREATE INDEX "order_parts_line_index" ON "order_parts" USING btree ("line_id");--> statement-breakpoint
CREATE INDEX "order_steps_line_index" ON "order_steps" USING btree ("line_id");--> statement-breakpoint
CREATE INDEX "stock_ledger_key_index" ON "stock_ledger" USING btree ("item_id","warehouse_id","state","lot_id","date");--> statement-breakpoint
CREATE INDEX "stock_ledger_doc_index" ON "stock_ledger" USING btree ("doc_id");--> statement-breakpoint
CREATE INDEX "stock_ledger_line_index" ON "stock_ledger" USING btree ("line_id");--> statement-breakpoint
CREATE INDEX "stock_ledger_offset_index" ON "stock_ledger" USING btree ("offset_of");--> statement-breakpoint
CREATE INDEX "stock_ledger_date_index" ON "stock_ledger" USING btree ("date");--> statement-breakpoint
ALTER TABLE "prices" ADD CONSTRAINT "prices_source_line_id_doc_lines_id_fk" FOREIGN KEY ("source_line_id") REFERENCES "public"."doc_lines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prices_source_index" ON "prices" USING btree ("source_line_id");