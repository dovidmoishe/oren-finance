ALTER TABLE "user_preferences" ADD COLUMN "trade_receipts" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "receipt_wallets" text[] DEFAULT '{}' NOT NULL;
--> statement-breakpoint
CREATE INDEX "user_preferences_receipt_wallets" ON "user_preferences" USING gin ("receipt_wallets") WHERE "trade_receipts";
--> statement-breakpoint
ALTER TABLE "notification_jobs" DROP CONSTRAINT "notification_jobs_kind_check";
--> statement-breakpoint
ALTER TABLE "notification_jobs" ADD CONSTRAINT "notification_jobs_kind_check" CHECK ("kind" IN ('brief', 'brief-email', 'alert-email', 'reminder-email', 'receipt-email'));
