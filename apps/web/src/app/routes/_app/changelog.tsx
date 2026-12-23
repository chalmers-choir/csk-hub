import { createFileRoute } from "@tanstack/react-router"
import { ChangelogScreen } from "@/features/home"

export const Route = createFileRoute("/_app/changelog")({ component: ChangelogScreen })
