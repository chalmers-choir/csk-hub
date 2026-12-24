---
status: accepted
---

# Messages are encrypted with a key on the server

Hub encrypts the text of Messages before saving it, with a key that is kept outside the database, and decrypts it for people who may read the Conversation. Someone who gets a copy of the database or a backup can't read Messages without the key.

This is not end-to-end encryption. Whoever runs Hub or has the key can still read Messages, and we must not tell members otherwise. End-to-end encryption would take that away, but members would need a way to recover their history on a new device, new members of a Group Conversation couldn't be shown its history without another member's device, and push notifications couldn't show the text as simply. That is a much larger project than the risk justifies.

## Consequences

- **Losing every copy of the key loses every Message.** The key is backed up apart from the database, since together they protect nothing.
- **Each value names the key that encrypted it.** A new key can be put first while the old ones still decrypt, so nothing needs to be encrypted again. An old key is needed for as long as its Messages are.
- **Each value is bound to its place**, the Conversation and the Message's sequence in it. Text moved to another place can't be decrypted there.
- **The text is stored once.** The delivery outbox only points to the Message, and delivery reads the text when it is needed.
- **The database can't look inside.** It refuses plain text, but only the API can refuse a blank Message, and a future search needs another solution than a text search in PostgreSQL.
- **Everything else stays readable**: participants, group names, times and read positions, which Hub sorts and filters by.

Messages from before this decision were test data, and were deleted rather than converted.
