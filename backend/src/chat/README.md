# Advanced chat integration for johuber (#102)

The backend uses the existing authenticated socket, conversation list and history endpoints.
Apply the Prisma migration and rebuild shared before starting the backend. The normal
`make dev` path handles both. All event schemas and types come from `@pointblank/shared`.

## Match lines

`chat:message`, `GET /api/chat/:userId` and `GET /api/chat`'s `lastMessage` share
`ChatMessagePayload`. A server-authored line has one of these values in `message.system`.

| Value | Render in ChatThread |
| --- | --- |
| `{ type: "match_start", matchId }` | Match started |
| `{ type: "match_end", matchId, result }` | For `completed` or `forfeit`, use `result.winnerId` and `result.roundWins[userId]` for the winner and score. Label forfeits. For `terminated`, show that the match stopped without a winner. |

Render these as centered lines before the normal bubble and invite logic. Branch on
`system` alone. Anyone can type the fallback text in `content`. The sender and recipient
fields identify the two players in roster order, so the existing partner lookup works.
In `ChatState`, exclude system lines from DM unread badges, clearing send errors and invite
confirmation. Both players get the same line on all tabs. Bot matches and blocked pairs
get none. The usual history cap and retention apply.

## Typing and read receipts

In `ChatProvider`, use `parsePayload` for incoming events and remove listeners on cleanup.
The server derives the acting user from the socket. The fields differ by direction.

| Event | Emit from the client | Receive from the server |
| --- | --- | --- |
| `chat:typing` | `{ recipientUserId }` | `{ senderUserId }` on the recipient's tabs |
| `chat:read` | `{ senderUserId, messageIds }` | `{ senderUserId, recipientUserId, messageIds, readAt }` on both users' tabs |

- While typing a nonempty draft, send a volatile pulse at most once a second while connected.
  Show typing only for the open partner. Restart a `CHAT_TYPING_TTL_MS` timer on each pulse.
  Clear on timeout, incoming message, thread change or disconnect. No stop event is needed.
- Batch visible, unread incoming DMs in the active, focused thread. Send 1 to
  `CHAT_CONVERSATION_CAP` message IDs per event. Skip system lines. Fetching history alone
  never marks messages read. Recheck visible messages when focus or connectivity returns.
- Apply the ISO `readAt` timestamp by message ID. Show read status on sent DMs. Only newly
  read IDs are echoed. On reconnect, merge `readAt` from history even for already known IDs.
  Keep a known timestamp if an older page arrives without it.
- Typing and read signals are silently ignored across a block or above their separate per-user
  limits of 5 pulses and 10 read batches per 5 seconds. Invalid payloads produce `exception`.
  A blocked DM or challenge still returns `chat:error` with code `BLOCKED` to the sending tab.

## Browser checks

Use two accounts and a second tab. Check typing expiry, focus and unread behavior, receipt
sync after reload, a challenge followed by a forfeit, and the profile link. Block in each
direction and confirm the refusal appears while past history stays readable. Check the
console for warnings and errors throughout.
