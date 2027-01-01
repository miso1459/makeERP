-- 수불은 고치거나 지울 수 없다.
CREATE FUNCTION protect_stock_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'stock_ledger is append-only';
END $$;
--> statement-breakpoint
CREATE TRIGGER stock_ledger_protect BEFORE UPDATE OR DELETE OR TRUNCATE ON "stock_ledger"
	FOR EACH STATEMENT EXECUTE FUNCTION protect_stock_ledger();
--> statement-breakpoint
-- 월 재고 마감을 한 달까지는 수불을 더할 수 없다.
CREATE FUNCTION check_stock_closed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF EXISTS (SELECT 1 FROM stock_closings WHERE month + interval '1 month' > NEW.date) THEN
		RAISE EXCEPTION '%', to_char(NEW.date, 'YYYY-MM') USING ERRCODE = 'ME001';
	END IF;
	RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER stock_ledger_closed BEFORE INSERT ON "stock_ledger"
	FOR EACH ROW EXECUTE FUNCTION check_stock_closed();
--> statement-breakpoint
-- 현재고는 여기서만 바뀐다.
CREATE FUNCTION apply_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	INSERT INTO stock (item_id, warehouse_id, state, lot_id, qty)
	VALUES (NEW.item_id, NEW.warehouse_id, NEW.state, NEW.lot_id, NEW.qty)
	ON CONFLICT (item_id, warehouse_id, state, lot_id) DO UPDATE SET qty = stock.qty + excluded.qty;
	RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER stock_ledger_apply AFTER INSERT ON "stock_ledger"
	FOR EACH ROW EXECUTE FUNCTION apply_stock();
