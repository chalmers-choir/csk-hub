// Otherwise an open Hub window keeps the previous worker, which may not know where a new notification leads.
self.addEventListener("install", () => self.skipWaiting())

self.addEventListener("push", (event) => {
  if (event.data) {
    const data = event.data.json()
    const options = {
      body: data.body,
      icon: data.icon || "/notifications/icon.png",
      badge: "/notifications/badge.png",
      vibrate: [100, 50, 100],
      // A newer notification with the same tag replaces the older one, and still alerts.
      ...(data.tag ? { tag: data.tag, renotify: true } : {}),
      data: { url: data.url }
    }
    event.waitUntil(self.registration.showNotification(data.title, options))
  }
})

function isOtherApplication({ protocol, hostname, origin }) {
  const isCsk = hostname === "chalmerssangkor.se" || hostname.endsWith(".chalmerssangkor.se")
  return protocol === "https:" && isCsk && origin !== self.location.origin
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  // The server only sends paths in Hub and URLs in other CSK applications; still refuse anything else.
  const target = new URL(event.notification.data?.url || "/", self.location.origin)
  if (isOtherApplication(target)) {
    event.waitUntil(clients.openWindow(target.href))
    return
  }
  const url = target.origin === self.location.origin ? target.href : new URL("/", self.location.origin).href
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue
        try {
          const focused = await client.focus()
          if (await focused.navigate(url)) return
        } catch {
          // Uncontrolled or closed windows may not be navigable. Try the next one.
        }
      }
      return clients.openWindow(url)
    })
  )
})
