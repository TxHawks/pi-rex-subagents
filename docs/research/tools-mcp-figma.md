# Figma through MCP, for an agent whose tools run in a container

**A worked example, not a list of what v1 supports.** It shows what a network server with a login, and a server inside a Mac app, need from the general design. Other projects need others.

For [Can extension tools, MCP servers and CLI tools run in an agent's container?](https://github.com/TxHawks/pi-rex-subagents/issues/15) It builds on [the MCP report](tools-mcp.md) and doesn't repeat it. Terms follow `GLOSSARY.md`.

Checked on 2026-12-30 with pi 1.12.0 and `figma-developer-mcp` 0.13.3. I registered nothing, logged in nowhere, and didn't contact the Figma app.

**Tested**: a real pi against small servers I wrote that behave like Figma's, or the real `figma-developer-mcp` in a container with a fake Figma API. **Read**: from source or docs. **Inferred**: my conclusion. **Reported**: measured by others, not confirmed by Figma. `pi:` and `mcp:` are paths as in the MCP report, `fl:` one inside [`GLips/Figma-Context-MCP`](https://github.com/GLips/Figma-Context-MCP/tree/7591d31afb610c013b070a799fc82eb777bdf9bb).

## The answer

1. **Figma's hosted server refuses pi today.** It accepts only [clients in its catalog](https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/), and [pi isn't there](https://www.figma.com/mcp-catalog/). Apart from the client's name, pi's login works with a server that has Figma's metadata (tested).
2. **The server in the desktop app needs no login or approval.** It reads only the file in the app's active tab (reported), so it doesn't suit agents that work while the user switches files.
3. **One desktop tool writes to the Mac:** `get_design_context`, through `dirForAssetWrites`. As far as other projects report, refusing that parameter is enough today. Figma's docs don't mention it.
4. **For v1: support both by address, and start with the desktop server.** The hosted one then needs no more work once Figma accepts pi.

## Figma's two servers

| | Hosted | Desktop app |
| --- | --- | --- |
| Address, both streamable HTTP | `https://mcp.figma.com/mcp` | [`http://127.0.0.1:3845/mcp`](https://developers.figma.com/docs/figma-mcp-server/local-server-installation/) |
| Login | OAuth. One scope, `mcp:connect`, for reading and writing ([metadata](https://mcp.figma.com/.well-known/oauth-protected-resource)) | None. Must be turned on in Dev Mode |
| Needs | Any plan. Full seat to write outside drafts | App open, and a Dev or Full seat on any plan but Starter |
| Reaches | Every file the account can open, by link | The active tab (reported by [two](https://github.com/layatai/figma-screenshot/blob/e45c69309b1cd7f09f9586052b160be89831f0bf/references/mcp-protocol.md) [projects](https://github.com/1aGh/maude/blob/1b306f8f07fda3f127513b4d2715edc54a3b0738/.ai/archive/decisions/DDR-219-codegen-is-a-per-frame-tool-not-an-ingestion-route.md)) |
| Reads | `get_design_context`, `get_screenshot`, `get_metadata`, `get_variable_defs`, `download_assets`, `get_comments`, `search_design_system` and others | The first four, `get_motion_context`, `get_figjam`, and some for Code Connect and shaders |
| Writes | `use_figma` runs code that can edit or delete anything in a file. Also `create_new_file`, `upload_assets`, `generate_image` (costs credits) and about 15 more | `add_code_connect_map`, `send_code_connect_mappings` |

Tools are from [Figma's list](https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts/). One project saw only six on the desktop server, all reading. **[Limits](https://developers.figma.com/docs/figma-mcp-server/rate-limits-access/):** 20 reads a month on Starter or with a View or Collab seat, 200 a day with a Dev seat (600 on Enterprise), 5,000 or more with a Full seat. All agents of the user presumably share them (*inferred*).

## Can pi use the hosted server?

- **Figma's [metadata](https://api.figma.com/.well-known/oauth-authorization-server)** offers a registration address. It lists no support for client metadata documents or for clients without a secret. So pi registers itself, as `pi` (read; `mcp:dist/oauth/client-settings.js`).
- **Figma answers 403 to names it doesn't know** (reported for [pi](https://github.com/earendil-works/pi/issues/10226), [`pi-mcp-adapter`](https://github.com/nicobailon/pi-mcp-adapter/issues/49) and [OpenCode](https://github.com/anomalyco/opencode/issues/65863)).
- **The name is the only obstacle I found.** My server copied the metadata and these rules. As `pi`, `pi mcp login` failed with "registration failed with status 403: Forbidden". With a name on its list, registering, login and refreshing the token all worked (tested).
- **Pi's docs show a way around it:** `"oauth": { "clientName": "Claude Code" }`, with Figma as the example (`pi:docs/mcp.md:168`). A `pi-mcp-adapter` user reported in June that this worked. It presents pi as another product, against Figma's rule, and Figma [can end access at any time](https://www.figma.com/legal/developer-terms/). Our extension shouldn't set or suggest it. If the user has it in their own `mcp.json`, that is their choice, and agents would use that login.
- **The proper way** is for pi's makers to join Figma's [waitlist](https://form.asana.com/?k=kBG-ejRQTdY8x_H6a4vM3Q&d=10497086658021). OpenCode is approved by now.

## The desktop server

- **`dirForAssetWrites` takes an absolute path on the Mac.** With the app's image setting on "Download assets", images are written there. Without the parameter, [the call fails and nothing is written](https://github.com/yuichiroharai/figma-mcp-downloader/issues/1). With "Local server", the parameter does nothing (both reported). Figma also reportedly refuses folders that aren't on the app's "Allowed directories" list. Leave that list empty.
- **Is refusing it enough?** Yes, for the tools and parameters known today. It held for direct calls and from `codemode` (tested). But the app updates itself, and a new parameter would pass. So list single tools, never `*`.
- **The container must not reach port 3845.** The same port serves the tools without a login, so `bash` could call them directly, with `dirForAssetWrites`. By default a container [does reach the Mac's `localhost`](https://github.com/TxHawks/pi-rex-subagents/blob/research/sandboxed-subagents/docs/research/sandbox-podman.md). The `blackhole` route closes that, so it is required here. The prototype sets it, but [the container ticket](https://github.com/TxHawks/pi-rex-subagents/issues/13) hasn't decided on it yet. It doesn't cover services that listen on all of the Mac's addresses. A container still reached one at the Mac's address in the local network (tested with a service of my own).
- **Wrong file:** the tools take a layer ID but no file. IDs such as `1:2` exist in many files, so after a tab change an agent can get another file's layer without an error (reported).

**Images and long results**
- **Images from the desktop server:** results contain addresses such as `http://localhost:3845/assets/<hash>.svg`, which the container can't open. Our extension can fetch them on the Mac, copy them in and put the new path in the result. This worked in about 20 lines, also for `codemode` (tested, with a folder in place of the container). It must accept only that port, `/assets/` and a hash, without redirects, because text in a design can contain any address.
- **From the hosted one:** `download_assets` returns temporary web addresses, so `curl` in the container should do (*inferred*). No hosted tool in Figma's docs takes a path on the Mac.
- **Long results:** over 20 KB, pi saves the text on the Mac and names a path that the container doesn't have (tested). One phone screen was reported as 33 KB. So these files must be copied in too. The same copying serves the servers in the container.

## With a personal access token: Framelink

`figma-developer-mcp` calls Figma's normal API. It has two tools: `get_figma_data` reads, and `download_figma_images` writes files.

- **The token** acts as the user and [can't be limited to certain files](https://help.figma.com/hc/en-us/articles/8085703771159). It lasts [90 days at most](https://developers.figma.com/docs/rest-api/changelog/). `file_content:read` is the only [scope](https://developers.figma.com/docs/rest-api/scopes/) its calls need (read; `fl:src/services/figma.ts`). An organization's admin can make a [plan token](https://developers.figma.com/docs/rest-api/plan-access-tokens/) limited to chosen files. I didn't check whether Framelink accepts one.
- **Files:** `localPath` must be inside `--image-dir`. `/etc/x` and `../outside` were refused, but a symlink led out of it (tested). `--skip-image-downloads` removes the tool (tested).
- **In the container:** images land where the agent needs them. But every command there can read the token, and with it all the user's files. One copy took 121 MB, and each pi has its own (tested). It adds 68 MB to the image, plus Node.
- **On the Mac:** the token stays outside. It can run once as a local HTTP server, with the token sent as a header from `mcp.json` (read; `fl:src/server.ts:141-175`). For us it is then a network server like the others. Use `--skip-image-downloads`, so agents get no images from it. It sends usage data unless started with `--no-telemetry`.

## One login for all agents

**Yes.** The user logs in once in their normal pi, and agents reuse it if the server's name, address and pi folder are the same. A second pi process used the login and refreshed the token, even without `clientName` in its settings (tested). Pi locks the refresh, so agents don't break each other's login (read; `pi:dist/extensions/mcp/oauth.js:76`). If the login ends, only the hidden pane says so, and our extension must pass that on. The desktop server needs no login.

## Options

All need what the MCP report recommends: our own reader for `mcp.json`, and a check of each call.

| Option | Cost beyond that | Exposes |
| --- | --- | --- |
| **1. Desktop server** | Copying in long results and `localhost` images. The `blackhole` route | The file in the active tab. With the parameter refused, no writing |
| **2. Hosted, once pi is accepted** | Copying in long results | Every file the account can open. With reading tools only, no writing |
| **3. Hosted, under another client's name** | The same | The same, and Figma can cut it off |
| **4. Framelink on the Mac** | Copying in long results. The user keeps it running | Every file the account can open. No images |
| **5. Framelink in the container** | Everything for stdio servers in the container, and memory | The token itself, to every command |

In all of them, text in a design reaches the model and could steer the agent. An agent with internet access can send out what it reads.

## Recommendation for v1

**If the user needs Figma, start with 1. Then 2 works without more code.** Leave 5 out. 4 needs nothing more from us, so the docs can mention it.
- **Only copying the `localhost` images goes beyond the general design.** It could be an option of any listed server, limited to that server's own address and a path, so that our extension doesn't have to know Figma (*inferred*).
- Tell the user the limit of 1 plainly: keep the right file in front while an agent reads it. If that doesn't fit how they work, only 2, 3 or 4 helps, and 3 is their own decision.
- Offer only reading tools in the example, but don't hard-code that. Figma's terms say integrations "must allow data to flow both directions".

```json
{
  "mcp:figma-desktop": {
    "get_design_context": { "refuse": ["dirForAssetWrites"] },
    "get_screenshot": {}, "get_metadata": {}, "get_variable_defs": {}
  },
  "mcp:figma": { "get_design_context": {}, "get_screenshot": {}, "get_metadata": {}, "get_variable_defs": {}, "download_assets": {} }
}
```

- Pi writes the first name as `mcp__figma_desktop__…`, so compare with `-` changed to `_`. **The image** needs only `curl` with CA certificates, which is already planned.

## Not determined

- Whether Figma still accepts `Claude Code` from pi, when it might approve pi, and how long its login lasts.
- The real desktop server: its current tools, parameters and "Allowed directories" check. A look at its tool list, with the user's permission, would settle this.
- Whether the hosted server's image addresses open without a login.
