import { markPostRead } from "@csk-hub/api-client"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { latestPostsQuery, latestUnreadPostsQueryKey, newsFeedQueryKey, postUnreadQueryKey } from "../queries"

/**
 * Marks the Post read once it is on screen. An effect rather than part of the page's load, so
 * preloading a Post does not mark it read before the User has opened it. The badge and the feed
 * the User came from refresh at once, without waiting for the live update.
 */
export function PostReadMarker({ postId }: { postId: string }) {
  const queryClient = useQueryClient()
  useEffect(() => {
    // A failure is the network; the badge simply stays until the next visit.
    markPostRead({ path: { postId } })
      .then(({ data }) => {
        if (!data?.changed) return
        void queryClient.invalidateQueries({ queryKey: postUnreadQueryKey })
        void queryClient.invalidateQueries({ queryKey: newsFeedQueryKey })
        queryClient.setQueryData(latestPostsQuery.queryKey, (posts) => posts?.filter((post) => post.id !== postId))
        void queryClient.invalidateQueries({ queryKey: latestUnreadPostsQueryKey })
      })
      .catch(() => {})
  }, [postId, queryClient])
  return null
}
