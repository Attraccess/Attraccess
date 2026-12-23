# MCP Server (AI Clients)

<!-- llms-description: Explains how to connect MCP clients with API tokens or OAuth, how permissions choose the tools and how to revoke an app. -->

Connect an AI assistant such as Claude Code to Attraccess and ask it things like "Which machines are free?" or "Put the laser cutter into maintenance". The assistant works under your name and can never do more than you may do yourself.

The connection uses the [Model Context Protocol](https://modelcontextprotocol.io/) (MCP), a common language between AI assistants and other programs.

```mermaid
sequenceDiagram
  accTitle: An AI assistant answers a question with data from Attraccess
  participant Y as You
  participant K as AI assistant
  participant A as Attraccess
  Y->>K: Which machines are free?
  K->>A: calls the tool getAllResources
  A->>A: checks your permissions
  A-->>K: the machines you may see
  K-->>Y: The 3D printer and the band saw
```

There are two ways to connect:

| Way                                     | Choose it when                                                                  | Needs                                            |
| --------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------ |
| [OAuth](#connect-with-oauth)            | the assistant offers to sign in. You approve it in the browser, nothing to copy | an `https` address (or localhost)                |
| [API token](#connect-with-an-api-token) | the assistant or your own agent can only send a fixed token                     | the permission `users.api-tokens.manage`, Valkey |

You find the address of your instance, with a copy button and the ways to sign in that work on it, under **Account → Advanced → AI clients (MCP)**.

What to know:

- **Endpoint:** `https://<your-attraccess>/api/mcp` (Streamable HTTP, tools only).
- **Tools:** one tool per REST operation. The tool name is the operation ID from the OpenAPI document (for example `getAllResources`). The tools are generated from the running API, so they always match it. A client only sees the tools its permissions allow: a tool it could not use does not appear in the list, and calling it fails like calling an unknown tool.
- **Every call is a REST call.** Validation, permission checks, audit log entries and error messages are exactly those of the REST endpoint. A REST error (400, 403, 404, ...) comes back as a tool error that contains the HTTP status and message.

## Connect with an API token

1. Create a token under **Account → Advanced → API tokens** (you need the `users.api-tokens.manage` permission) and give it only the permissions the client needs ([API Reference](developer/api-reference.md#authentication)).
2. Send it as `Authorization: Bearer <token>`.

```bash
claude mcp add --transport http attraccess https://your-attraccess/api/mcp \
  --header "Authorization: Bearer <token>"
```

API tokens (and so MCP access with them) need Valkey (`VALKEY_URL`) for their request rate limit.

A token can use exactly the permissions on its allow-list that its owner still holds. If the owner loses a permission, or `users.api-tokens.manage`, the next call is refused. Revoked, expired and deleted-owner tokens get `401`.

## Connect with OAuth

MCP clients that support the MCP authorization flow need no token. They find everything on their own:

1. The client calls `/api/mcp` without credentials and gets `401` with a `WWW-Authenticate` header that points at the protected-resource metadata (`/.well-known/oauth-protected-resource/api/mcp`).
2. It reads `/.well-known/oauth-authorization-server` and registers itself (Dynamic Client Registration, RFC 7591). Only public clients with PKCE (`S256`) are supported. Redirect URIs must use `https`, or `http` on `localhost`, `127.0.0.1` or `[::1]`, with 1 to 10 URIs and no fragment. The client then sends the MCP endpoint URL as `resource` (RFC 8707) with the authorization request and every token request, refreshes included; anything else is refused with `invalid_target`. `state` may be up to 1024 characters long.
3. The browser opens the Attraccess consent page. If you are not signed in you sign in first (including two-factor authentication or SSO) and return to the page. The page shows the app's name, where it returns to and the permissions it asks for. An app that registered itself gets a warning, because Attraccess cannot confirm its name. The page refuses to work inside a frame.

   You choose what the app gets, the same way as for an API token: the permission picker starts with what the app asked for (everything you can do, if it named nothing) and lists only permissions you hold now. You can allow less or more than the app asked for, but never more than you may do yourself. A section titled "N tools enabled" lists the tools the current selection gives the app and updates as you change it. **Allow** stays disabled while nothing is selected. Some tools need no particular permission because they check access per item (for example your own resources or doors), so they are enabled for every selection; each call is still checked against your permissions.

4. **Allow** sends the client a one-time authorization code (valid for 2 minutes) that it exchanges for tokens at the token endpoint. **Deny** sends it `access_denied`. A consent request that nobody answers expires after 10 minutes.

If the app is unknown or asks to return to an address it did not register, Attraccess shows an error page and never sends the browser to that address. Errors in the request of a self-registered app with an `https` redirect URI are shown on that page too; operator-registered apps and apps on this device (`localhost`) get the error back as an OAuth error redirect.

Access tokens last 15 minutes. Refresh tokens rotate on every use and stop working after 7 days in total. If an already-used refresh token is presented again, the whole connection is revoked. Tokens are stored only as keyed hashes derived from the [main secret](settings/security.md#main-secret), so [changing it](settings/security.md#changing-the-main-secret) ends all OAuth connections, just like all sign-in sessions.

A client can name the permissions it needs as a space-separated `scope`. Without a scope it asks for all your permissions. The consent page marks permissions you do not have. The permissions you select are what the connection gets, and the token response reports them as `scope`. If the approval is sent without a permission selection (an approve call with no body), the requested scope applies; if that exceeds your permissions, or you hold no permissions at all, the client receives `invalid_scope` and no access. At every request the client has the permissions that were granted **and** that you hold right now, so removing a role in Attraccess removes the access on the next call.

An OAuth access token works only at `/api/mcp`. REST endpoints reject it.

Per IP address (per /64 network for IPv6), the endpoints allow 600 requests per minute at `/api/mcp` (each message of a JSON-RPC batch counts), 60 per minute at the discovery, authorization, token and consent endpoints and 20 registrations per hour. With an API token, each tool call counts once against the token's own REST request limit, and so does each MCP request without a tool call.

```mermaid
sequenceDiagram
  accTitle: How an app gets access with OAuth
  participant C as AI app
  participant A as Attraccess
  participant Y as You
  C->>A: call without credentials
  A-->>C: 401 with the address for signing in
  C->>A: registers itself
  C->>Y: opens the consent page in the browser
  Y->>A: signs in, selects permissions, Allow
  A-->>C: one-time code
  C->>A: exchanges the code
  A-->>C: access token and refresh token
```

If the [network restriction](settings/security.md#network-restriction) covers an action, a tool call from outside your networks is refused with `403`, like any other request.

### Connected apps

Under **Account → Advanced → AI clients (MCP)**, the list **Connected AI apps** shows every app you allowed through OAuth with its permissions, when you approved it, when it last connected and when its access expires. Apps that registered themselves are marked as unverified. **Revoke** in the row menu (after a confirmation) ends the connection at once: its access and refresh tokens stop working and the app has to ask again. Only you can see and revoke your own connections, and only from a signed-in browser session; API tokens and MCP clients cannot.

### Static clients

Clients that cannot register themselves can be entered under **Settings → Security**, **MCP OAuth clients**, as a JSON array:

```json
[
  {
    "client_id": "my-agent",
    "client_name": "My agent",
    "redirect_uris": ["http://localhost:8123/callback"]
  }
]
```

`client_name` is optional. The redirect URIs must use `https`, or `http` on this device (`localhost`). An invalid value is refused when you save. A change applies without a restart; removing a client ends its connections.

### HTTPS requirement

OAuth is available only when the public URL (**Application URL** in Settings) uses `https` or points at localhost. On a plain-HTTP LAN address Attraccess still starts and `/api/mcp` works with API tokens, but the OAuth endpoints answer `404` (error `oauth_disabled`) and a warning is logged at startup.

When a reverse proxy sits in front of Attraccess it must forward `/.well-known/*` and `/api/mcp` to the API and must not buffer `/api/mcp`.

## Which operations are tools

Tools come from rules, not from a review list. An operation is a tool when all of these hold:

- It has a unique operation ID and requires a signed-in user (`@Auth` or `@AuthAny`). Public routes (sign-up, login, status and setup pages, public information) and routes with their own token check are not tools.
- It does not need a browser session. Session-only routes are never tools: API-token management, two-factor, passkeys, sign-in sessions, the account of the signed-in user, the OAuth consent and connected-app endpoints.
- It is not marked `@NotAnMcpTool`. Developers put this on endpoints that handle secrets or key material (for example VAPID, secure-boot, metrics and payment keys, registry tokens), set credentials, restart or shut down the host, change firmware or plugin code, or make the server fetch an arbitrary URL (identity provider discovery).
- It passes the technical checks: JSON in and JSON out, no stream or live update, no file or binary download or upload, no provider callback.

Plugin endpoints follow the same rules, so the endpoints of installed plugins appear as tools too (their names look like `ControllerName_method` unless the plugin sets an operation ID). The first-party plugins mark their credential, key and firmware operations as not tools. The list is built once per server process, on first use, so plugins installed later appear after a restart.

> [!WARNING]
> **For plugin and API developers:** a new JSON endpoint with plain `@Auth` becomes a tool without anyone reviewing it, protected only by its permission check. Add `@NotAnMcpTool('reason')` from `@attraccess/plugins-backend-sdk` to every endpoint that should not be reachable by an AI client, and use `@SessionAuth` for actions that only a signed-in person in a browser may do. `apps/api/src/mcp/README.md` has the details.
