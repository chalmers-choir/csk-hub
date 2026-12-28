import { storedFiles } from "@chalmers-choir/storage/files"
import { pgTable, text, uuid } from "drizzle-orm/pg-core"
import { user } from "./auth"

export const memberAvatar = pgTable("member_avatar", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id),
  fileId: uuid("file_id")
    .notNull()
    .unique()
    .references(() => storedFiles.liveId)
})
