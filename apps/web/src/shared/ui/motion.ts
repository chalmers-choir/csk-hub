/** How the app moves. `MotionConfig` in `main.tsx` applies the visitor's reduced-motion setting to all of it. */

export const springs = {
  /** For surfaces that turn into one another, such as a button opening into its menu. */
  morph: { type: "spring", bounce: 0.15, visualDuration: 0.25 },
  /** For a mark that follows the current choice. */
  glide: { type: "spring", bounce: 0.2, visualDuration: 0.3 },
  /** For things that settle into place, such as items in a new list. */
  settle: { type: "spring", bounce: 0.2, duration: 0.45 },
  /** For height. It has no bounce, since an overshoot past 0 springs back open before the content is removed. */
  unfold: { type: "spring", bounce: 0, duration: 0.4 },
  /** For a small confirmation, such as the tick on an answer. */
  pop: { type: "spring", stiffness: 500, damping: 18 }
} as const

/** Content that comes into focus as its surface opens. */
export const blurIn = {
  initial: { opacity: 0, filter: "blur(8px)" },
  animate: { opacity: 1, filter: "blur(0px)" },
  exit: { opacity: 0, filter: "blur(8px)" }
} as const
