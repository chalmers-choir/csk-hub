/** A layout-independent marker; its parent control supplies the accessible description. */
export function NotificationAttentionDot() {
  return (
    <span
      data-slot="notification-attention"
      className="pointer-events-none absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-warning ring-2 ring-background"
      aria-hidden="true"
    />
  )
}
