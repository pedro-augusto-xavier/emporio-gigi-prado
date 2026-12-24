CREATE TABLE "whatsapp_conversations" (
	"key" text PRIMARY KEY NOT NULL,
	"step" text NOT NULL,
	"data" jsonb NOT NULL,
	"misses" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "whatsapp_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"received_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "whatsapp_conversations_expires_at_idx" ON "whatsapp_conversations" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "whatsapp_messages_received_at_idx" ON "whatsapp_messages" USING btree ("received_at");