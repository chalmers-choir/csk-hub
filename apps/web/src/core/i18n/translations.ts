import type { useTranslations } from "use-intl"

export { useFormatter, useTimeZone, useTranslations } from "use-intl"
export { createFormatter, createTranslator } from "use-intl/core"

/**
 * Translates any key of the catalogue (`t("Posts.title")`). The router context carries one, for
 * route options that cannot use hooks, such as a page's `head`.
 */
export type Translator = ReturnType<typeof useTranslations<never>>
