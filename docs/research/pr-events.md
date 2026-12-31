# Can GitHub push pull request events to the extension?

Research for [#24](https://github.com/TxHawks/pi-rex-subagents/issues/24). Options only; the choice belongs to [#25](https://github.com/TxHawks/pi-rex-subagents/issues/25). Terms follow `GLOSSARY.md`. The polling it compares with is settled in [#7](https://github.com/TxHawks/pi-rex-subagents/issues/7).

Checked on 2027-01-01 with gh 2.108.0, git 2.98.0, pi 1.12.0 and macOS 27.2.1, logged in as `TxHawks`.

**How claims are marked**

- **[E1]**–**[E6]**: seen in an experiment, listed [at the end](#experiments). All were read-only.
- `cli:` is a path inside [cli/cli at v2.108.0](https://github.com/cli/cli/tree/v2.108.0), `ghw:` a path inside [cli/gh-webhook](https://github.com/cli/gh-webhook), `pi:` a path inside `@earendil-works/pi-coding-agent@1.12.0`.
- *Reported*: users or GitHub staff say so in a discussion or issue. I didn't test it.
- *Inferred*: my conclusion, not tested.

## Summary

1. **No push option covers a whole repository without admin rights.** Repository webhooks, `gh webhook forward` and GitHub Apps all need an admin or owner to set them up.
2. **GitHub can push merges and closes for one PR.** This is `gh event listen`, part of GitHub Event Streams. It needs only read access and no public address. It is a preview with a waitlist, one subscription covers one PR, and events during a disconnect are lost.
3. **Nothing pushes "a PR was opened" to a user who isn't an admin.** Event Streams can't: it needs the PR's URL first. The nearest thing is on the Mac itself: `gh pr create` prints the PR's URL, and pi shows the extension that output.
4. **Every push option still needs a lookup next to it**, to catch up after sleep or a restart. So push adds to #7's polling and doesn't replace it.
5. **The rate limit is no reason to leave polling.** #7 costs about 12 of 5,000 points per hour for each agent it is polling for. What push would improve is the delay, up to 5 minutes today.
6. **One request per repository works**, with `gh pr list` or a conditional request. But one pi would then have to poll for all agents.

## Comparison

"PR" means one PR at a time, "repo" the whole repository.

| Option | Reports | Scope | Rights | Extra parts | Limits | Delay | Missed while asleep or closed | Status |
|---|---|---|---|---|---|---|---|---|
| **1. Polling from #7** (`gh pr view` per agent) | Opened, merged, closed | PR | Read | None | 1 of 5,000 points per lookup | Up to 5 min | Nothing: it reads the current state | Stable |
| **2. One `gh pr list` per repository** | Opened, merged, closed | Repo | Read | One pi that polls for all agents | 1 point per lookup. Newest 30 PRs by default | Up to the interval | Nothing, if the PR is still on the list | Stable |
| **3. One conditional request per repository** (`pulls`) | Opened, merged, closed | Repo | Read | As 2, plus storing the ETag | Free if nothing changed. A push to the repository counts as a change | Up to the interval | As 2 | Stable |
| **4. Repository events API** | Opened, merged, closed | Repo | Read | As 3, plus remembering which events were seen | At most once per 60 s. Last 300 events, 30 days | 9–46 s seen, up to 6 h documented | Nothing, within those limits | Stable |
| **5. Notifications API** | "Something happened", not what | Account | Read | A lookup after each notification | At most once per 60 s | Not measured | Own actions never showed up | Stable |
| **6. `gh event listen`** | Merged or closed. **Not opened** | PR | Read, and an account let into the preview | One `gh` process per PR, restarts, a lookup at each connect | 100 subscriptions, 24 h each | Near-instant (*inferred*) | Everything | **Preview**, waitlist |
| **7. `gh webhook forward`** | Opened, merged, closed | Repo | **Repository admin** | A `gh` extension and a process | One person per repository | Near-instant (*inferred*) | Not determined | "Not supported" outside testing |
| **8. Repository webhook** | Opened, merged, closed | Repo | **Repository admin** | A public address: server or tunnel | 20 webhooks per event type | Near-instant | Failed, and only resent by hand or by script within 3 days | Stable |
| **9. GitHub App** | Opened, merged, closed | All repositories it is installed on | **Organization owner, or repository admin** | An app, a public server, and a link from it to the Mac | One webhook per app | Near-instant | As 8 | Stable |
| **10. Watching the agent's own commands** | Opened, only by the agent itself | PR | None | One event handler in pi | None | Instant | Nothing: the agent isn't running then | Stable |

Sources are in the sections below.

## 1. The polling from #7

- **Cost.** One lookup costs 1 point [E3], out of 5,000 per hour ([docs](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api)). Every 5 minutes is 12 per hour, plus one each time an agent without a PR stops working. Ten agents being polled at once cost about 120, or 2.4%.
- That budget belongs to the user, not to the extension. Everything else that uses their login shares it.
- **A shorter interval is the cheapest way to cut the delay.** Every minute is 60 points per hour for each agent, so 600 for ten. It adds no parts.
- **Opening is often found quickly already.** #7 looks when an agent stops working, and an agent often opens its PR just before that (*inferred*). The full 5 minutes only apply if it carries on working, or if someone else opens the PR.
- **Sleep is harmless.** The first lookup after waking reads the current state.

## 2. Cheaper polling: one request per repository

### `gh pr list`

```sh
gh pr list --state all --limit 100 --json number,state,headRefName,url
```

- It returns every field needed to match a PR to a branch and see its state. It costs 1 point, also for 100 PRs, and took about 1 s [E3]. The answer for 30 PRs was 7 KB [E3].
- It returns the newest PRs by creation date (`gh` sends `orderBy: CREATED_AT`) [E3]. In NixOS/nixpkgs, 100 PRs covered 7 hours. In most repositories that is weeks.
- One GraphQL request can also ask for several branches by name, for 1 point in total [E3]. That avoids the "newest 100" problem, but means writing the query ourselves.
- Two forks can have a branch with the same name, so also compare `headRepositoryOwner`.

### A conditional request (ETag)

`GET /repos/OWNER/REPO/pulls?state=all&sort=updated&direction=desc`, sent with the `ETag` of the last answer. If nothing changed, GitHub answers `304`, which doesn't count against the rate limit ([docs](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests)). Confirmed: three `304`s left the counter unchanged [E2].

- **In a busy repository it helps less.** Each PR in the answer contains details of its repository, such as the time of the last push and the number of open issues. When those change, so does the ETag, even if no PR did [E2]. In NixOS/nixpkgs 30 of 74 requests returned everything again, on a quiet holiday evening. In cli/cli and microsoft/vscode, 1 or 2 of 25 did [E2].
- **Full answers are large**: 620 KB for 30 PRs of cli/cli, against 7 KB from `gh pr list` [E2, E3].
- `gh api` exits with 1 on a `304` and prints `gh: HTTP 304` [E2]. The extension would have to store the ETag and handle that.

So it saves points that #7 isn't short of, and adds code.

### What both change in #7

- In #7 each agent's pi looks up its own PR (*inferred* from "an agent whose PR was merged sends its starter a message"). One request per repository only makes sense if one pi asks for all of them. That would be the assistant, which starts every agent.
- `/link-agent-pr` can link a PR in another repository, so there can still be more than one request.

## 3. The repository events API

`GET /repos/OWNER/REPO/events` ([docs](https://docs.github.com/en/rest/activity/events)).

- It lists `PullRequestEvent` with `opened`, `closed` or `merged` ([docs](https://docs.github.com/en/rest/using-the-rest-api/github-event-types#pullrequestevent)), and the payload includes the branch name [E1]. Read access was enough on repositories that aren't mine [E1].
- **It is polling too**, made for conditional requests. `X-Poll-Interval` was 60 s, and GitHub asks callers to obey it.
- **The documented delay is 30 seconds to 6 hours**: "This API is not built to serve real-time use cases". In a 25-minute test I saw 9–46 s, including the wait for the next poll, for four changes. The `pulls` list, polled more often, showed the same four after 8–9 s [E1]. That is far too small a sample to rule out long delays.
- It keeps up to 300 events from the last 30 days, so it can catch up after sleep.
- Every star, comment and push is an event too, so the ETag changes often. In the test, 20 of 25 requests returned everything again [E1].

It has the work of option 3 plus a possible long delay, and gains nothing over it.

## 4. The notifications API

`GET /notifications` ([docs](https://docs.github.com/en/rest/activity/notifications)). One request covers the whole account.

- **It misses the user's own actions.** Agents use the user's login, so GitHub sees the user opening the PR. Of the 3 PRs I could check, all opened by this account, none was in its notifications, including 2 that it also merged itself [E4].
- A notification gives a reason, such as `author` or `subscribed`, and not what happened. A lookup must follow.
- Which notifications arrive depends on the user's own settings and watched repositories.
- The docs say only a classic personal access token works. The normal `gh` login worked too [E4].

This can't meet the need.

## 5. GitHub Event Streams: `gh event listen`

GitHub's own answer to this question: "your client doesn't need a public endpoint the way webhooks do. This makes Event Streams a good fit for agents and tools running on a developer's machine" ([docs](https://docs.github.com/en/integrations/how-tos/using-github-event-streams)). Announced on [2026-11-17](https://github.blog/changelog/2026-11-17-github-event-streams-is-now-in-preview). It needs gh 2.105.0 or later.

```sh
gh event listen --resource https://github.com/OWNER/REPO/pull/57 \
  --event com.github.pull_request.state.changed.v1
```

The command waits, prints one line of JSON when the state changes, and exits.

### What it covers

- **One PR per subscription.** A repository URL is rejected (`cli:docs/event-listen-preview.md`). There is no event for an opened PR.
- `state.changed` also fires when a PR is reopened, marked ready or turned into a draft. The event doesn't say which, so `gh pr view` must follow, and the command must start again if the PR is still open.
- **Rights:** read access to the PR.
- **Limits:** 100 active subscriptions per user, each for 24 hours. `gh event listen` renews an expired one by itself.

### Access

- **Accounts are let in from a waitlist.** Others get `403`. An organization can't enable it for its members' own logins.
- **This account has access, but only through `gh`.** The same request, with the same login, returned `200` as `gh` and `403` "not enabled for this account" with another `User-Agent` [E5]. Another user [reported the same](https://github.com/orgs/community/discussions/211595) on 2026-12-18. The docs describe building your own client and don't mention this.
- So today the extension can't hold the streams itself. It would need one `gh` process per PR. Users report 43–46 MB each, and GitHub suggests settings that save about 30% (*reported*, same discussion).

### Sleep, restarts and lost events

- **Nothing is replayed.** Events are lost before the stream opens and during any disconnect.
- `gh` treats a stream as dead after 45 s without data and reconnects, waiting at most 30 s between tries (`cli:pkg/cmd/event/listen/listen.go`). It should recover by itself after the Mac wakes (*inferred*).
- Each time it connects it prints `Listening for events.` to stderr. **The extension has to look up the PR at that moment**, or it can miss a merge that happened during sleep.
- A lost login or missing access ends the command, so the extension needs #7's polling as a fallback, or accepts not knowing.

### Where it is going

GitHub staff wrote on 2026-11-30 that replay is planned "over the next few months", and that listening to a whole repository or organization is being considered for the "medium-term" ([discussion](https://github.com/orgs/community/discussions/211595)). The docs warn of breaking changes "with short notice".

### What it would add to #7

It would replace only the third row of #7's table: an agent that has a PR and has sent `done`. That agent's pi would start the command, look up the PR each time it connects or reports, and stop it when the PR is merged, closed or no longer linked. The lookups at the start and the fallback stay.

## 6. Repository webhooks

### `gh webhook forward`

- A separate `gh` extension. It creates a webhook in the repository and receives its events over a WebSocket, so it needs no public address (`ghw:webhook/forward.go`, `ghw:webhook/create_webhook.go`).
- **It needs repository admin**, like any repository webhook ([docs](https://docs.github.com/en/webhooks/using-webhooks/creating-webhooks#creating-a-repository-webhook)). Without it, GitHub answers `404` even when listing webhooks [E6].
- **Only one person at a time** can use it per repository, and it is "not supported for use in production environments" ([docs](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/using-the-github-cli-to-forward-webhooks-for-testing)).
- **It doesn't reconnect.** The retry code never runs, because it checks for an error type that has been wrapped. I read this in the code (`ghw:webhook/forward.go`, and `IsCloseError` in gorilla/websocket 1.5.0). A user reports a disconnect about every 5 minutes ([issue 43](https://github.com/cli/gh-webhook/issues/43), open).
- It changes the repository's settings. The code never deletes the webhook when it stops.

### A webhook of our own

- GitHub sends events in "near real-time" ([docs](https://docs.github.com/en/webhooks/about-webhooks)). They go to a public URL, never to `localhost` ([docs](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/troubleshooting-webhooks)). A Mac behind a home or office network needs a server or a tunnel such as ngrok.
- It needs repository admin. In organizations on GitHub Enterprise Cloud, a custom role can also include "Manage webhooks" ([docs](https://docs.github.com/en/enterprise-cloud@latest/organizations/managing-user-access-to-your-organizations-repositories/managing-repository-roles/about-custom-repository-roles)).
- An organization webhook covers all repositories, but only an organization owner can create one ([docs](https://docs.github.com/en/webhooks/using-webhooks/creating-webhooks#creating-an-organization-webhook)).
- An event that isn't answered within 10 seconds has failed. GitHub doesn't send it again by itself ([docs](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries)). It can be resent for 3 days ([docs](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/redelivering-webhooks)).
- A repository can have 20 webhooks for each event type ([docs](https://docs.github.com/en/webhooks/types-of-webhooks)).

## 7. A GitHub App

- An app has one webhook with one public URL ([docs](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/using-webhooks-with-github-apps)). Someone has to run a server that passes events on to each user's Mac.
- **Installing it in an organization** takes an owner. A repository admin can do it for their repositories, unless the owner has turned that off. Others can only send a request ([docs](https://docs.github.com/en/apps/using-github-apps/installing-a-github-app-from-a-third-party#requirements-to-install-a-github-app)).
- An app can use Event Streams too, but still one PR at a time.

This is a hosted service, by far the most to build and maintain.

## 8. Noticing it on the Mac

### The agent's own commands

- Pi's `tool_result` event gives an extension the command and output of every bash call (`pi:docs/extensions.md:1040-1067`). `gh pr create` prints the new PR's URL to stdout (`cli:pkg/cmd/pr/create/create.go:1143`).
- So the extension could look for `gh pr create` in the command and then run #7's lookup at once. A false match only costs one extra lookup (*inferred*).
- It works for everyone: no preview, no rights, no process.
- **It misses PRs opened any other way**, such as in the browser. #7's other lookups still find those.
- It can also notice `gh pr merge` and `gh pr close`, but only when the agent runs them. The user usually merges in the browser, so merges still need polling or push.

### `git push`

- A push doesn't mean there is a PR. GitHub answers the first push of a branch with a link for creating one.
- Git has no hook that runs after a push. `pre-push` runs before it. `reference-transaction` runs on every change of any ref, including fetches ([docs](https://git-scm.com/docs/githooks)).
- Hooks are shared by all worktrees of a repository. Adding one changes the user's setup and can collide with their own.

Watching the bash output does the same job with less.

## 9. Which options look strongest

Judged by how much each adds, as a late event is recoverable:

| | Improves | Adds |
|---|---|---|
| **#7 as it is** | – | Nothing |
| **#7 with a shorter interval** | The delay for merges, for example to 1 minute | Nothing. 60 points per hour for each agent |
| **#7 plus watching for `gh pr create`** | Opened PRs are seen at once | One event handler that triggers the existing lookup |
| **#7 plus `gh event listen`** | Merges and closes are seen at once | A `gh` process per waiting agent, restarting it, a lookup at each connect, and the fallback |

- The first three work for every user in every repository they can read. They can also be combined.
- `gh event listen` is the only real push that works without admin rights. It may be worth another look once it covers a whole repository, replays events and is open to everyone. Today it saves up to 5 minutes per merge, for users in the preview.
- `gh pr list` per repository is worth it only if the number of requests becomes a problem.
- The options that need admin rights fail in the case the question names: organizations where the user isn't an admin.

## 10. Not determined

These would have needed a subscription, a webhook or a PR, which this research wasn't allowed to create:

- How fast `gh event listen` reports a merge, and how it behaves after the Mac sleeps.
- Whether creating a subscription works for this account. Listing them does [E5].
- How much memory `gh event listen` uses. The numbers above are from users.
- What happens to events, and to the webhook itself, after `gh webhook forward` stops.

Also open:

- When Event Streams leaves preview, and whether it will cost anything. I found no date or price. The announcement says the preview is on all plans.
- Whether the block on clients other than `gh` is intended.
- How often the events API is slower than what I saw. My test had 4 changes, on one evening, in one public repository. The one private repository I tried answered, but had no recent PR events.
- Whether notifications arrive when someone else merges the user's PR. There was no such PR in the period I could check.

## Experiments

- **E1:** polled NixOS/nixpkgs for 25 minutes, the `pulls` list every 20 s and `events` every 60 s, and compared when each first showed a change with the time GitHub recorded for it. Also read `events` of cli/cli and of one private repository.
- **E2:** sent the same `pulls` request with its `ETag`, and read the status and rate-limit headers. Then repeated it for 25 minutes on NixOS/nixpkgs, cli/cli, microsoft/vscode and this repository, and compared the answers whenever the ETag changed.
- **E3:** read the rate-limit headers after repeated `gh pr list` and `gh pr view` calls, and ran GraphQL queries that also returned their own cost: one for the newest 100 PRs, one for three branches by name.
- **E4:** listed all notifications of this account (255, back to 2026-10-04) and looked for the PRs it had opened in that period.
- **E5:** `gh event subscription list`, then `GET /event-subscriptions` with gh's `User-Agent` and with another one.
- **E6:** `GET /repos/OWNER/REPO/hooks` on this repository, where the user is an admin, and on cli/cli, where they aren't.
