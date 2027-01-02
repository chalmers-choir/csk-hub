import sharp from "sharp"
import type { Db } from "@/core/db"
import type { ManagedStorage } from "@/core/storage"
import { changeAvatar } from "@/features/members/avatar"
import { accountId } from "./accounts"

const portraits = [
  { id: accountId("admin"), background: "#e8d8f5", hair: "#59435b", shirt: "#745293", skin: "#dba983" },
  { id: accountId("webmasteriet"), background: "#d5ebf8", hair: "#56352b", shirt: "#3b7fa1", skin: "#f1c8a0" },
  { id: accountId("medlem"), background: "#e1efdf", hair: "#a16336", shirt: "#487a59", skin: "#ae7959" },
  { id: "csk-seed-singer-020", background: "#fce8ce", hair: "#323034", shirt: "#ad6b35", skin: "#e9ba92" }
]

/** Original illustrated avatars for the fictional people, never downloaded portraits or external URLs. */
export async function seedDemoAvatars(database: Db, files: ManagedStorage, origin: string) {
  for (const { id, background, hair, shirt, skin } of portraits) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <rect width="512" height="512" fill="${background}"/>
      <path d="M42 512v-32c0-106 90-150 214-150s214 44 214 150v32" fill="${shirt}"/>
      <rect x="214" y="290" width="84" height="85" rx="31" fill="${skin}"/>
      <ellipse cx="256" cy="214" rx="112" ry="139" fill="${hair}"/>
      <ellipse cx="256" cy="238" rx="96" ry="115" fill="${skin}"/>
      <path d="M145 222c0-88 35-137 112-137 63 0 109 45 109 122-59-4-109-34-132-63-14 42-53 69-89 78" fill="${hair}"/>
      <circle cx="219" cy="240" r="7" fill="#342b2b"/><circle cx="293" cy="240" r="7" fill="#342b2b"/>
      <path d="M226 289q30 26 60 0" fill="none" stroke="#70443e" stroke-width="5" stroke-linecap="round"/>
    </svg>`
    const bytes = await sharp(Buffer.from(svg)).webp({ quality: 85 }).toBuffer()
    await changeAvatar(database, files, origin, id, bytes)
  }
}
