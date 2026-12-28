CREATE TABLE "flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"payment_id" uuid,
	"withdrawal_id" uuid,
	"reason" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"result" text,
	"note" text,
	CONSTRAINT "flags_about_one" CHECK (num_nonnulls("flags"."payment_id", "flags"."withdrawal_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "flags" ADD CONSTRAINT "flags_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flags" ADD CONSTRAINT "flags_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flags" ADD CONSTRAINT "flags_withdrawal_id_withdrawals_id_fk" FOREIGN KEY ("withdrawal_id") REFERENCES "public"."withdrawals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flags" ADD CONSTRAINT "flags_reviewed_by_admins_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "flags_payment" ON "flags" USING btree ("kind","payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "flags_withdrawal" ON "flags" USING btree ("kind","withdrawal_id");--> statement-breakpoint
CREATE INDEX "flags_waiting" ON "flags" USING btree ("shop_id") WHERE "flags"."reviewed_at" is null;--> statement-breakpoint
CREATE INDEX "payments_shop_paid" ON "payments" USING btree ("shop_id","paid_at");--> statement-breakpoint
CREATE INDEX "payments_unchecked" ON "payments" USING btree ("created_at") WHERE "payments"."checked_at" is null;--> statement-breakpoint
CREATE INDEX "withdrawals_unchecked" ON "withdrawals" USING btree ("created_at") WHERE "withdrawals"."checked_at" is null;--> statement-breakpoint
-- Only what happens from now on is checked. Years of old payments would bury the new flags.
UPDATE "payments" SET "checked_at" = now();--> statement-breakpoint
UPDATE "withdrawals" SET "checked_at" = now();
