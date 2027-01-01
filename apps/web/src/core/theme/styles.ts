export const styles = ["modern", "retro"] as const

export type Style = (typeof styles)[number]

export function isStyle(value: unknown): value is Style {
  return styles.some((style) => style === value)
}
