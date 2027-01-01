# Lighter ways to learn that a PR was merged or closed

Follow-up to [pr-events.md](pr-events.md), for [#25](https://github.com/TxHawks/pi-right-hand/issues/25).

**Checked afterwards:** the request in section A works. Limited with `ref-prefix`, it returned about 140 bytes in 0.2 s. A `304` for `/issues/N` did not raise `X-Ratelimit-Used`, and a `200` raised it by 1. More measurements are in [pr-merge-refs.md](pr-merge-refs.md).

Options only. Checked on 2027-01-01.

**Limit of this run:** there was no shell. I could not run `git`, `gh` or `curl`, set request headers, measure time or use the user's token. Tests are plain HTTP GETs without a login. Commands to close the gaps are at the end.

**How claims are marked**

- **[T]** tested in this run (see [Experiments](#experiments)).
- **[S]** read in source code. **[D]** GitHub's or a project's docs.
- *Reported*: someone else says so. *Inferred*: my conclusion, not tested.

## Summary

1. **Yes, one option looks lighter: ask git for the PR's refs.** An open PR has `refs/pull/N/head` and usually `refs/pull/N/merge`. After a merge or a close, only `head` is left **[T]**. This uses no API points, needs only read access, and one request can cover every PR in a repository.
2. **It is still polling, and it is a trigger, not an answer.** It does not say merged or closed. Do one `gh pr view` when `merge` disappears.
3. **Plain `git ls-remote origin refs/pull/N/head` is the wrong way to do it.** `ls-remote` downloads every ref and filters on the Mac **[S]**. For cli/cli that is 418 KB per call **[T]**. The request must send `ref-prefix`, which means either `git fetch` (which also downloads objects) or about 40 lines that speak git's `ls-refs` (*inferred*).
4. **The targeted request is untested.** I could not send a POST. That is the main thing to verify.
5. **A conditional request for `/issues/N` is the second candidate.** It says merged or closed by itself, and a `304` is free **[D]**. It is one request per PR.
6. **Nothing new pushes.** `gh event listen` is still one PR per process. No live channel of GitHub's own clients is open to third parties, and none I could read reports merges.

## Comparison

All need only read access unless noted. "Baseline" is `gh pr view` per agent every 5 minutes.

| Option | Reports | API cost | Per | Extra parts | Delay | Status |
|---|---|---|---|---|---|---|
| Baseline | merged, closed | 12 points/h per agent | PR | none | ≤5 min | stable |
| **A. git `ls-refs` with `ref-prefix`** | "merged or closed"; 1 lookup to tell which | 0, plus 1 per event | repo | ~40 lines of protocol, fallback | the interval, e.g. 1 min | documented protocol; `merge` ref is not a promise |
| A2. `git ls-remote` unfiltered | as A | as A | repo | a `git` process | interval | works, downloads all refs |
| A3. `git ls-remote --branches <repo> <branch>` | head branch deleted | 0, plus 1 | branch | very little | interval | misses closes |
| **B. Conditional `GET /issues/N`** | merged, closed | 0 while unchanged | PR | store ETag | interval | stable |
| B2. Conditional `GET /pulls/N` | merged, closed | 0 only while PR **and repo** are unchanged | PR | as B | interval | stable, poor in busy repos |
| C. `gh event listen` | merged, closed | 0 | PR | 1 process per PR | near-instant | preview |
| D. Codiff's local Inbox | merged, closed | 0 to read | watched repos | Codiff running | ~1–3 min | depends on the user's setup |
| E. Actions workflow → `ntfy` | opened, merged, closed | 0 | repo | workflow file in each repo, third-party relay | near-instant | needs a commit to every repo |
| F. Notification email | merged, closed | 0 | account | mailbox access | near-instant | needs user setup |
| G. GitHub's Slack app | opened, merged, closed | 0 | repo | Slack app, likely org approval, own Slack reader | near-instant | heavy |
| H. Atom feeds | commits on the base branch | 0 | branch | a feed token | unknown | indirect |
| I. GitHub clients' live channels | no merge event seen | – | – | – | – | undocumented |

## A. The git protocol

### What changes in the refs [T]

| State | `refs/pull/N/head` | `refs/pull/N/merge` | head branch |
|---|---|---|---|
| Open (including a draft) | present | present | present |
| Merged, merge commit (cli/cli #15293) | present | **gone** | deleted there (auto-delete or by hand) |
| Merged, squash, from a fork (bubbletea #1994) | present | **gone** | lives in the fork |
| Closed without merging (6 in cli/cli) | present | **gone** | not checked |
| Merged, rebase | not tested | not tested | – |

- Every open PR I looked up in the two repositories had a `merge` ref, and every merged or closed one did not. The merged and closed PRs were recent, up to about three weeks old.
- The docs example shows that `refs/pull/N/head` can be fetched for inactive PRs too ([docs](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/checking-out-pull-requests-locally)).
- **Branch deletion** is only automatic after a merge, only if an admin turned it on, and for fork PRs only if the fork has it on and the merger can write to the fork ([docs](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-the-automatic-deletion-of-branches)). A deleted branch is a hint, not a test for "merged".
- **Merged or closed?** Not from refs alone. With a merge commit or rebase one could test whether the base branch contains the work, but that needs objects, and squash defeats it (*inferred*). One API lookup is simpler.

### Caveats on the `merge` ref

- GitHub says not to depend on git for **updates** to `merge` refs, "because this content becomes outdated without warning" ([docs](https://docs.github.com/en/rest/guides/using-the-rest-api-to-interact-with-your-git-database#checking-mergeability-of-pull-requests)). That is about its content. I found no promise about when it is removed.
- A PR with a conflict may never get a `merge` ref (*reported*, [buildkite/agent#4254](https://github.com/buildkite/agent/pull/4254)). A GitHub support answer once called these refs undocumented (*reported*, 2017, [Drone forum](https://drone.discourse.group/t/github-claims-that-merge-refs-are-undocumented-feature/10791)).
- So: treat "was there, now gone" as a reason to look, and keep a slow `gh pr view` (say every 30 minutes) for PRs that never had one.
- **How soon** it disappears: not measured. *Reported*: "shortly after PR close" ([diff-diff#417](https://github.com/igerber/diff-diff/pull/417)).

### `ls-remote` does not filter on the server [S]

- `ls-remote` turns `refs/pull/N/head` into the pattern `*/refs/pull/N/head` and matches it locally. It only sends `ref-prefix` for `--branches` and `--tags` ([ls-remote.c, v2.53.0](https://github.com/git/git/blob/v2.53.0/builtin/ls-remote.c)). I read v2.53.0, not the user's 2.98.0.
- With no `ref-prefix`, none is sent ([connect.c](https://github.com/git/git/blob/master/connect.c)), so the server lists everything.
- `git fetch <remote> <refspec>` does send prefixes, but also adds `refs/tags/` unless tags are off, and then downloads objects ([fetch.c](https://github.com/git/git/blob/master/builtin/fetch.c)).

### What a call costs

| Repository | Full listing |
|---|---|
| cli/cli (~5,000 PRs) | 417,724 bytes, 6,265 lines **[T]**. Every minute would be ~600 MB a day |
| NixOS/nixpkgs | 495,816 refs, 6–10 s (*reported*, [nix#15470](https://github.com/NixOS/nix/pull/15470)) |

With `ref-prefix refs/pull/N/` the answer should be two lines per PR (*inferred* from the [protocol](https://git-scm.com/docs/protocol-v2#_ls_refs)). The spec allows a server to ignore the prefix.

### How to send it (not tested)

- **HTTPS:** `POST https://github.com/O/R.git/git-upload-pack` with header `Git-Protocol: version=2`, Basic auth with the `gh` token, and a body with `command=ls-refs` and one `ref-prefix` per PR. No process at all: Node's `fetch` can do it.
- **SSH:** `ssh -o SendEnv=GIT_PROTOCOL git@github.com git-upload-pack 'O/R.git'` with the same body on stdin. One short `ssh` process per call.
- `git ls-remote` works over both. The user's git setup already has the credentials.

### Is it rate limited?

- It is not part of the REST or GraphQL limits.
- *Reported* by a GitHub employee, relaying the git infrastructure team: "There's no documented rate limit on it, but they have server-side protection that would throttle it in bulk anyway" ([nix#15470](https://github.com/NixOS/nix/pull/15470)). The same answer calls listing ~495k refs to find one **more** expensive for GitHub than one REST call. That argues for `ref-prefix`.
- GitHub recommends at most 15 git read operations per second per repository, for everyone together ([docs](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits)). One a minute per user is far below.
- Unauthenticated HTTPS git has its own limits; logged-in use is not affected by that change ([changelog](https://github.blog/changelog/2025-05-08-updated-rate-limits-for-unauthenticated-requests/)).

### "Opened"

- The head branch's ref shows the branch exists, not that there is a PR.
- *Inferred, untested idea:* also ask for a number range, e.g. `ref-prefix refs/pull/155` and `refs/pull/156`, and look for a `head` equal to the agent's branch tip. It is clumsy at digit boundaries. Watching for `gh pr create` (existing research) is simpler.

### What it adds

One loop per repository (so one pi that polls for all agents, as with option 2 of the existing research), a small protocol client or a `git` call, token or SSH handling, and the slow fallback. It saves 12 points per agent per hour and cuts the delay to about a minute.

## B. Conditional requests for one PR

- A `304` does not count if the request carries an `Authorization` header ([docs](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests)). The existing research confirmed this for the `gh` token on the list endpoint. Not retested.
- **`/pulls/N` is a poor choice.** It embeds the head and base repository, with star count, open issue count and `pushed_at` **[T]**. Any of these changing changes the answer. *Reported* the same way in [coder#32191](https://github.com/coder/coder/pull/32191).
- **`/issues/N` is better.** It has no embedded repository, and has `state` and `pull_request.merged_at` **[T]**. That is enough to tell open, merged and closed apart. It should only change when the PR itself does: comments, labels, reactions, title, or an author's profile (*inferred*).
- **`/pulls/N/merge`** answers `204` if merged and `404` if not ([docs](https://docs.github.com/en/rest/pulls/pulls#check-if-a-pull-request-has-been-merged)). It can't tell closed from open, and a `404` is not a free `304`. Not useful.
- **How often an open PR's ETag changes by itself:** not measured.
- **A new token means a new ETag** (*reported*, [github/docs#34689](https://github.com/github/docs/issues/34689)). `gh` 2.108.0 makes expiring, auto-refreshing logins the default for new `gh auth login` ([releases](https://github.com/cli/cli/releases/tag/v2.108.0)). Expect one full `200` per PR after each refresh (*inferred*). `gh api` also exits 1 on `304`.
- **Adds:** ETag storage and an HTTP call. Ten PRs every minute would be 600 requests an hour, nearly all free. Whether `304`s count toward secondary limits I did not establish.
- For comparison, the existing research found that one GraphQL query for several branches costs 1 point. One such query a minute for all agents is 60 points an hour, with no new protocol.

## C. `gh event listen`: several PRs at once?

- **No.** `--resource` is a single string flag, so it cannot be repeated usefully; `--event` can. `--subscription` takes one ID ([listen.go, v2.108.0](https://github.com/cli/cli/blob/v2.108.0/pkg/cmd/event/listen/listen.go)) **[S]**.
- A subscription covers one PR, and there is one stream URL per subscription. I found no user-wide stream ([docs](https://docs.github.com/en/integrations/how-tos/using-github-event-streams), [preview doc](https://github.com/cli/cli/blob/v2.108.0/docs/event-listen-preview.md)).
- A client of one's own could hold many streams, possibly over one HTTP/2 connection (*inferred*). The existing research found the API closed to non-`gh` clients for this account.
- 2.108.0 is the newest release listed. It adds `comment.created` events, nothing about scope ([releases](https://github.com/cli/cli/releases)).
- The docs add that events can be lost "during a short window immediately after you create the subscription".

## D. Anything local

### Codiff

The user has the Codiff skill installed. It says `codiff inbox show 'owner/repo#42' --json` returns cached `closed`, `merged` and `observedAt`.

- Codiff asks GitHub about each watched repository every three minutes and checks notifications about once a minute ([guide](https://github.com/nkzw-tech/codiff/blob/main/web/guide/background-updates.md)).
- Reading its cache costs nothing extra. Its own polling already spends the user's budget.
- Only useful if the background Inbox runs and watches the repository. I did not check either. Its webhooks need a GitHub App on the repository.
- **Adds:** a dependency on another tool, its CLI output and its settings.

### A normal `git fetch`

- It moves the base branch. A default merge or squash commit usually names `#N`; a rebase merge need not (*inferred*). With pruning on, a deleted head branch disappears.
- Watching local `refs/remotes` is free, but only news if someone fetches. The user or an agent may not for hours.

I could not list what else runs on the Mac.

## E. An Actions workflow and an `ntfy`-like relay

- A workflow on `pull_request_target` with `types: [opened, closed]` posts to a topic; the extension holds one stream. `ntfy` allows up to 150 topics on one connection and can replay cached messages with `since=` ([docs](https://docs.ntfy.sh/subscribe/api/)). This also catches up after sleep.
- `pull_request` is not enough: it does not run while a PR has a conflict, and runs from forks get no secrets ([docs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)). `pull_request_target` must not check out PR code.
- Needs the file merged into **each repository**, which the user may not be allowed or welcome to do, plus Actions minutes and a relay. A public topic's name is its only secret, and repository and PR names leave GitHub.

## F. Email

- Mail has a reason header or `Cc`, e.g. `state_change`, `author`, `your_activity`, and the repository in `List-Id` ([docs](https://docs.github.com/en/subscriptions-and-notifications/reference/email-notification-headers)). The docs describe `state_change` as "closed or opened" and do not mention merges.
- The user is the PR's author, so a merge by someone else should mail them. Their own merges need the "Your own updates" setting ([docs](https://docs.github.com/en/subscriptions-and-notifications/get-started/configuring-notifications)). Not tested.
- The extension would need to read the user's mailbox. Much code and access for little.

## G. Slack

- `/github subscribe OWNER/REPO` posts repository events to a channel ([docs](https://docs.github.com/en/integrations/how-tos/slack/integrate-github-with-slack)). Organisations that restrict apps need an owner's approval.
- The extension would then need its own way to read Slack. Not suitable.

## H. Atom feeds

- I found no feed of pull requests.
- `GET /feeds` returns private feed URLs only with Basic authentication, because they use "older, non revocable auth tokens" ([docs](https://docs.github.com/en/rest/activity/feeds)). The listed feeds are account and organisation timelines.
- `commits/<branch>.atom` shows merge commits, not closes. For private repositories, sending an `Authorization` header gives `404` (*reported*, [nixpkgs#493019](https://github.com/NixOS/nixpkgs/issues/493019)).

## I. Live channels of GitHub's own clients (information only)

| Client | What it uses | Merge event? |
|---|---|---|
| GitHub Desktop | "Alive" WebSocket via `/alive_internal/` and `/desktop_internal/` endpoints | **No.** It handles only failed checks, reviews and comments ([alive-store.ts](https://github.com/desktop/desktop/blob/development/app/src/lib/stores/alive-store.ts), [api.ts](https://github.com/desktop/desktop/blob/development/app/src/lib/api.ts)) **[S]** |
| github.com | WebSocket at `alive.github.com`, reverse-engineered by third parties ([example](https://github.com/Hacksore/github-websocket-api)) | not checked |
| GitHub Mobile | push | not among the push types: mentions, assignments, review requests, deployment approvals ([docs](https://docs.github.com/en/subscriptions-and-notifications/get-started/configuring-notifications)) |
| VS Code PR extension | polling, see below | – |

None is documented for third parties. The [Terms of Service](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service) section H allows suspension for "abuse or excessively frequent requests" to the API. I found no clause in the Terms naming internal endpoints, and did not read the Acceptable Use Policies. Using them would mean posing as GitHub's client and could break at any time. I would not.

## How comparable tools do it

| Tool | How | Interval |
|---|---|---|
| GitHub Desktop | refreshes the PR list while focused ([source](https://github.com/desktop/desktop/blob/development/app/src/lib/stores/helpers/pull-request-updater.ts)) | 30 min, at least 2 min |
| VS Code PR extension | polls; skips when unfocused ([reviewManager.ts](https://github.com/microsoft/vscode-pull-request-github/blob/main/src/view/reviewManager.ts)); open PR view refreshes every 60 s ([changelog](https://github.com/microsoft/vscode-pull-request-github/blob/main/CHANGELOG.md)) | 5 min, backing off to 30 |
| gh-dash | refetches its lists ([docs](https://www.gh-dash.dev/configuration/defaults/)) | 30 min |
| Codiff | polls per repository; optional GitHub App webhooks through its server ([guide](https://github.com/nkzw-tech/codiff/blob/main/web/guide/background-updates.md)) | 3 min |
| Conductor | polls through `gh`, slower for inactive workspaces ([changelog](https://www.conductor.build/changelog/page/10), [0.50.0](https://www.conductor.build/changelog/0.50.0-steering)) | not published |
| Graphite | a GitHub App installed on the organisation, with its own servers ([docs](https://graphite.com/docs/authenticate-with-github-app)) | – |

I found none that uses git refs to detect merges. I did not search for that exhaustively.

## Corrections to the existing research

Nothing I checked is wrong. Two additions:

- Its "one request per repository" section could include git: 0 points, and no "newest 100" problem.
- Its advice that a shorter interval is the cheapest improvement still holds. Option A buys free polling at the price of more code and an unpromised behaviour.

## What stayed open

1. Does GitHub honour `ref-prefix` for `refs/pull/N/` over HTTPS and SSH, and what do time and bytes come to?
2. How many seconds after a merge or close does `merge` disappear? Is it ever left behind?
3. Rebase merges, reopening, and PRs with conflicts.
4. Do private repositories and organisations with SAML behave the same?
5. How often does the `/issues/N` ETag change on an open, quiet PR?
6. Whether Codiff's Inbox is running for the user.

### Commands for someone with a shell (all read-only)

```sh
# 1. Is the filter honoured, and what does it cost? Expect 2 ref lines.
R=cli/cli; N=15498   # pick an open PR
body() { printf '0014command=ls-refs\n'; printf '0001'
  p="ref-prefix refs/pull/$N/"; printf '%04x%s\n' $((${#p}+5)) "$p"; printf '0000'; }
LOGIN="x-access-token:$(gh auth token)"
body | curl -sS -u "$LOGIN" -H 'Git-Protocol: version=2' \
  -H 'Content-Type: application/x-git-upload-pack-request' \
  --data-binary @- -w '\n%{size_download} bytes %{time_total}s\n' \
  "https://github.com/$R.git/git-upload-pack"

# 2. Compare with the unfiltered call.
GIT_TRACE_PACKET=1 git ls-remote https://github.com/$R "refs/pull/$N/*" 2>&1 | wc -l

# 3. Timing: run 1 every 10 s on a PR about to merge, then compare with
gh pr view $N -R $R --json state,mergedAt,closedAt

# 4. ETag stability of one PR.
gh api -i repos/$R/issues/$N | grep -i '^etag'
gh api -i repos/$R/issues/$N -H 'If-None-Match: <etag>' | head -1
```

## Experiments

All read-only, without a login.

- **Ref listings:** `GET https://github.com/{cli/cli,charmbracelet/bubbletea}.git/info/refs?service=git-upload-pack` (protocol v0). Looked up open, merged and closed PRs in them. PR states came from github.com's PR list pages.
- **API requests: 4**, all unauthenticated: `pulls/15293` and `issues/15502` of cli/cli, `pulls/1994` and one commit of bubbletea. **None used the user's 5,000.**
- One later github.com web page returned `429`; I did not retry it.
