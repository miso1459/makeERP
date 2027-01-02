CREATE TABLE "stock_closing_lines" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_closing_lines_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"closing_id" bigint NOT NULL,
	"item_id" bigint NOT NULL,
	"warehouse_id" bigint NOT NULL,
	"state" text NOT NULL,
	"lot_id" bigint,
	"qty" numeric(18, 6) NOT NULL,
	CONSTRAINT "stock_closing_lines_unique" UNIQUE NULLS NOT DISTINCT("closing_id","item_id","warehouse_id","state","lot_id")
);
--> statement-breakpoint
ALTER TABLE "docs" ADD COLUMN "auto_confirmed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "role_screens" ADD COLUMN "can_price" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "role_screens" ADD COLUMN "can_confirm" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "role_screens" ADD COLUMN "can_close" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "role_screens" ADD COLUMN "can_edit_others" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_closing_lines" ADD CONSTRAINT "stock_closing_lines_closing_id_stock_closings_id_fk" FOREIGN KEY ("closing_id") REFERENCES "public"."stock_closings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_closing_lines" ADD CONSTRAINT "stock_closing_lines_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_closing_lines" ADD CONSTRAINT "stock_closing_lines_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_closing_lines" ADD CONSTRAINT "stock_closing_lines_lot_id_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- 추가 권한이 할 수 있는 일이 늘거나 줄지 않게 프로그램마다 옮긴다. 전에는 수주, 발주, 조정, 실사, 불량처리를 can_approve로 확정했다.
UPDATE "role_screens" s SET
	"can_price" = r."can_price",
	"can_confirm" = s."scope" = 'write' AND CASE
		WHEN s."screen" IN ('sales-orders', 'purchase-orders', 'sub-orders', 'adjust', 'count', 'disposals') THEN r."can_approve"
		WHEN s."screen" IN ('shipments', 'sales-returns', 'receipts', 'purchase-returns', 'supply-issues', 'sub-receipts', 'work-orders', 'move') THEN r."can_confirm"
		ELSE false END,
	"can_close" = s."scope" = 'write' AND r."can_approve" AND s."screen" IN
		('sales-orders', 'purchase-orders', 'sub-orders', 'work-orders', 'sales-closing', 'purchase-closing', 'sub-closing', 'stock-closing'),
	"can_edit_others" = s."scope" = 'write' AND r."can_edit_others"
FROM "roles" r WHERE r."id" = s."role_id";--> statement-breakpoint
UPDATE "role_screens" s SET "scope" = 'read' FROM "roles" r
	WHERE r."id" = s."role_id" AND s."screen" IN ('provisional', 'sales-provisional') AND NOT r."can_confirm";--> statement-breakpoint
DELETE FROM "role_screens" WHERE NOT "can_price" AND "screen" IN
	('prices', 'provisional', 'sales-provisional', 'purchase-closing', 'sub-closing', 'sales-closing', 'purchase-amounts', 'sales-amounts');--> statement-breakpoint
-- 전에는 사용자가 확정하고 취소하던 전표다. 지금도 사용자가 취소할 수 있게 한다.
UPDATE "docs" SET "auto_confirmed" = true WHERE "status" IN ('waiting', 'confirmed')
	AND "kind" NOT IN ('sales_order', 'purchase_order', 'subcontract_order', 'stock_adjust', 'stock_count', 'disposal');--> statement-breakpoint
-- 이미 마감한 달의 월말 수량을 채운다.
INSERT INTO "stock_closing_lines" ("closing_id", "item_id", "warehouse_id", "state", "lot_id", "qty")
	SELECT c."id", g."item_id", g."warehouse_id", g."state", g."lot_id", sum(g."qty")
	FROM "stock_closings" c JOIN "stock_ledger" g ON g."date" < c."month" + interval '1 month'
	GROUP BY c."id", g."item_id", g."warehouse_id", g."state", g."lot_id" HAVING sum(g."qty") <> 0;--> statement-breakpoint
ALTER TABLE "roles" DROP COLUMN "can_price";--> statement-breakpoint
ALTER TABLE "roles" DROP COLUMN "can_confirm";--> statement-breakpoint
ALTER TABLE "roles" DROP COLUMN "can_approve";--> statement-breakpoint
ALTER TABLE "roles" DROP COLUMN "can_edit_others";