CREATE TYPE "registration_question_topic" AS ENUM('meal', 'diet', 'alcohol');--> statement-breakpoint
ALTER TABLE "event_registration_question" ADD COLUMN "topic" "registration_question_topic";