ALTER TABLE "closings" ALTER COLUMN "in_amount" SET DATA TYPE numeric(18, 2);--> statement-breakpoint
ALTER TABLE "closings" ALTER COLUMN "return_amount" SET DATA TYPE numeric(18, 2);--> statement-breakpoint
ALTER TABLE "closings" ALTER COLUMN "paid_amount" SET DATA TYPE numeric(18, 2);--> statement-breakpoint
ALTER TABLE "closings" ALTER COLUMN "carry_in" SET DATA TYPE numeric(18, 2);--> statement-breakpoint
ALTER TABLE "closings" ALTER COLUMN "amount" SET DATA TYPE numeric(18, 2);--> statement-breakpoint
ALTER TABLE "closings" ALTER COLUMN "carry_out" SET DATA TYPE numeric(18, 2);--> statement-breakpoint
ALTER TABLE "doc_lines" ALTER COLUMN "amount" SET DATA TYPE numeric(18, 2);--> statement-breakpoint
ALTER TABLE "doc_lines" ADD COLUMN "divisor" numeric(18, 6) DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE "item_units" ADD COLUMN "per_base" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "qty_scale" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "price_scale" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "amount_scale" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "doc_lines" ADD CONSTRAINT "doc_lines_divisor_check" CHECK ("doc_lines"."divisor" > 0);--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_scale_check" CHECK ("settings"."qty_scale" between 0 and 6 and "settings"."price_scale" between 0 and 4 and "settings"."amount_scale" between 0 and 2);