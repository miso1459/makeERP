ALTER TABLE "docs" ADD COLUMN "request_date" date;--> statement-breakpoint
-- 출하검사에 합격했지만 아직 출고를 확정하지 않은 가용 수불. 그 출고의 몫이라 다른 전표가 쓰지 못한다.
CREATE VIEW "stock_kept" AS
	SELECT g."id", g."item_id", g."warehouse_id", g."lot_id", g."qty"
	FROM "docs" s JOIN "doc_lines" sl ON sl."doc_id" = s."id"
		JOIN "doc_lines" l ON l."source_line_id" = sl."id"
		JOIN "docs" d ON d."id" = l."doc_id" AND d."kind" = 'inspection'
		JOIN "stock_ledger" g ON g."line_id" = l."id" AND g."state" = 'ok'
	WHERE s."kind" = 'shipment' AND s."status" = 'waiting';--> statement-breakpoint
-- 다른 전표가 쓸 수 있는 가용 재고
CREATE VIEW "free_stock" AS
	SELECT "item_id", "warehouse_id", "lot_id", sum("qty") AS "qty" FROM (
		SELECT "item_id", "warehouse_id", "lot_id", "qty" FROM "stock" WHERE "state" = 'ok'
		UNION ALL SELECT "item_id", "warehouse_id", "lot_id", -"qty" FROM "stock_kept"
	) x GROUP BY 1, 2, 3;--> statement-breakpoint
UPDATE "docs" d SET "request_date" = h."day" FROM (
	SELECT "doc_id", min("date") AS "day" FROM "stock_ledger" WHERE "state" = 'hold' AND "qty" > 0 AND "reverses" IS NULL GROUP BY 1
) h WHERE h."doc_id" = d."id" AND d."kind" = 'shipment';--> statement-breakpoint
-- 전에는 합격품을 출하대기에 두었다. 검사중인 출고의 합격품을 가용으로 옮긴다.
INSERT INTO "stock_ledger" ("date", "item_id", "warehouse_id", "state", "lot_id", "qty", "doc_id", "line_id")
	SELECT greatest(d."doc_date", (SELECT (max("month") + interval '1 month')::date FROM "stock_closings")),
		l."item_id", s."warehouse_id", m."state", l."lot_id", m."sign" * l."base_qty", d."id", l."id"
	FROM "doc_lines" l JOIN "docs" d ON d."id" = l."doc_id" JOIN "doc_lines" sl ON sl."id" = l."source_line_id" JOIN "docs" s ON s."id" = sl."doc_id"
		CROSS JOIN (VALUES ('hold', -1), ('ok', 1)) m("state", "sign")
	WHERE d."kind" = 'inspection' AND d."status" = 'confirmed' AND s."kind" = 'shipment' AND s."status" = 'waiting' AND l."base_qty" > 0;--> statement-breakpoint
-- 자동확정은 모두 켬이 기본값이다. 새로 들어온 전표도 켠다.
UPDATE "settings" SET "auto_confirm" = "auto_confirm" ||
	'{"sales_order":true,"purchase_order":true,"subcontract_order":true,"stock_adjust":true,"stock_count":true,"disposal":true}'::jsonb;
