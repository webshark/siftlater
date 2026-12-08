# Self-hosted MCP implementation and rollout

SiftLater serves its own read-only MCP endpoint at `POST /api/mcp`. Each installation issues its own credentials, uses its own Postgres database, and shows its own domain on the approval screen. Owners enable the feature with `SIFT_MCP=on` and a canonical `SITE_URL`. [Owner setup walkthrough](../README.md#connect-an-ai-assistant-to-your-library)

## What a connected app can read

| Tool | Result |
| --- | --- |
| `search` | Keyword matches in the signed-in owner’s saved items, with summaries and original links |
| `list_items` | Saves filtered by library tab or topic |
| `get_item` | An item’s summary, personal note and takeaways, plus paged article text or transcript when requested |
| `list_topics` | Topic counts and library tab totals |

Search and list return up to 20 items per call. Opening an item through MCP leaves its viewed status alone. The response includes an explicit selection of fields. Screenshot bytes, share tokens, imported profile notes and messaging credentials stay private. Saved text is passed to the client as untrusted reference material. Adding links, publishing shares and editing saves are outside the current tool set.

## How a connection works

1. An unauthenticated call receives a bearer challenge pointing to protected-resource metadata. The client discovers the instance’s OAuth endpoints and registers its callback. Supported callbacks include ChatGPT’s connector and a local desktop app’s loopback listener.
2. The browser signs in with the installation’s existing owner password. The consent screen names the account, explains the library-wide read permission and offers approval or cancellation. A desktop connection can be given a recognizable name.
3. Approval creates a five-minute, single-use authorization code. The token exchange checks the client, redirect URI, resource and S256 PKCE verifier. Access tokens last an hour. Refresh tokens rotate within the connection’s 30-day lifetime. Reuse of a spent refresh token invalidates that connection.
4. Each MCP request authenticates the bearer token, checks the account is active and scopes the database queries to its user ID. Each owner has a limit of 60 calls per minute. Disconnecting deletes that connection and invalidates both access and refresh credentials.

The MCP transport is stateless Streamable HTTP with JSON responses. The `mcp_connections` table stores consent and token hashes. Registration is signed with the installation’s session secret. Discovery uses the configured origin independently of request headers.

## Upgrade and validation

- The database migration adds the connections table and its user index. Existing libraries start with MCP off. Docker runs migrations through Compose; Vercel and manual deployments use the existing pre-deploy migration path.
- With MCP off, the MCP endpoint and OAuth endpoints return 404 and Settings hides Connected apps. Turning it off pauses all connections. Disconnect a grant before switching off if it should stay revoked after re-enabling.
- For release testing, check a fresh database and an upgrade from the previous schema. Check the off state, then enable MCP, connect a client, read a known save, cancel a second approval, and disconnect the first connection. Its next request should require authorization again.
- The automated database suite covers code exchange, refresh rotation, account isolation, disabled accounts and revocation. A client-specific sign-in also depends on that client and its ability to reach the configured origin.
