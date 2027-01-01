export const AVATAR_SIZE = 512
// A lossless 512 × 512 RGBA PNG can exceed one MiB before base64 encoding.
export const MAX_AVATAR_BYTES = 1_100_000
export const MAX_AVATAR_BASE64_LENGTH = 4 * Math.ceil(MAX_AVATAR_BYTES / 3)
