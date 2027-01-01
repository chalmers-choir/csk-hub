import { useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { markDisplayedPostRead } from "../queries"

/**
 * Marks the Post read once it is on screen. An effect rather than part of the page's load, so
 * preloading a Post does not mark it read before the User has opened it. The badge and the feed
 * the User came from refresh at once, without waiting for the live update.
 */
export function PostReadMarker({ postId }: { postId: string }) {
  const queryClient = useQueryClient()
  useEffect(() => {
    void markDisplayedPostRead(queryClient, postId)
  }, [postId, queryClient])
  return null
}
