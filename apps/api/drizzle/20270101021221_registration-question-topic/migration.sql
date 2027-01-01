CREATE TYPE "registration_question_topic" AS ENUM('food', 'drinks', 'song');--> statement-breakpoint
DROP INDEX "event_registration_question_event_id_idx";--> statement-breakpoint
ALTER TABLE "event_registration_question" ADD COLUMN "topic" "registration_question_topic";--> statement-breakpoint
ALTER TABLE "event_registration_question" ADD CONSTRAINT "event_registration_question_event_topic_unique" UNIQUE("event_id","topic");