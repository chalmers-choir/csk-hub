import { defaultLocale, type Locale } from "@csk-hub/shared/core/i18n/locales"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { isDeepStrictEqual } from "node:util"
import { and, eq, inArray, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { post, postContent } from "@/core/db/schema/posts"

export type PostVariant = { locale: Locale; title: string; body: RichTextDocument }
export type LocalizedPostContent = {
  title: string
  body: RichTextDocument
  originalLocale: Locale
  translations: PostVariant[]
}

export function postVariants(content: LocalizedPostContent): PostVariant[] {
  return [{ locale: content.originalLocale, title: content.title, body: content.body }, ...content.translations]
}

export function localizedVariant(content: LocalizedPostContent, locale: Locale) {
  return (
    content.translations.find((variant) => variant.locale === locale) ?? {
      locale: content.originalLocale,
      title: content.title,
      body: content.body
    }
  )
}

export function joinContent(locale: Locale = defaultLocale) {
  return and(
    eq(postContent.postId, post.id),
    eq(
      postContent.locale,
      sql`coalesce((select pc.locale from post_content pc where pc.post_id = ${post.id} and pc.locale = ${locale}), ${post.originalLocale})`
    )
  )
}

export function readVariants(database: Database, id: string) {
  return database
    .select({ locale: postContent.locale, title: postContent.title, body: postContent.body })
    .from(postContent)
    .where(eq(postContent.postId, id))
    .orderBy(postContent.locale)
}

export function variantsChanged(previous: PostVariant[], next: PostVariant[]) {
  return previous.some(
    (variant) =>
      !isDeepStrictEqual(
        variant,
        next.find(({ locale }) => locale === variant.locale)
      )
  )
}

export async function saveVariants(tx: Transaction, id: string, next: PostVariant[], previous: PostVariant[] = []) {
  const removed = previous
    .filter((variant) => !next.some(({ locale }) => locale === variant.locale))
    .map(({ locale }) => locale)
  const changed = next.filter(
    (variant) =>
      !isDeepStrictEqual(
        variant,
        previous.find(({ locale }) => locale === variant.locale)
      )
  )
  if (changed.length)
    await tx
      .insert(postContent)
      .values(changed.map((variant) => ({ postId: id, ...variant })))
      .onConflictDoUpdate({
        target: [postContent.postId, postContent.locale],
        set: { title: sql`excluded.title`, body: sql`excluded.body` }
      })
  if (removed.length)
    await tx.delete(postContent).where(and(eq(postContent.postId, id), inArray(postContent.locale, removed)))
}
