# Rate limits for polling a PR, and how VS Code polls

For [#25](https://github.com/TxHawks/pi-right-hand/issues/25).

For about 1 to 15 PRs, every 30 seconds:
- **(a)** `GET /repos/O/R/issues/N` with `If-None-Match`, one request per PR
- **(b)** a git `ls-refs` request limited to the PRs' refs, one request per repository

Links: [RL](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) · [BP](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api) · [Repo limits](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits) · [ToS](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service) · [AUP](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies). **[I]** = inferred.

## 1. Rate limit and suspension risk
- Load **[I]**: (a) at 15 PRs is 30 req/min, about 3% of the per-endpoint cap. (b) is at most 30 req/min in total (15 repos) and 2/min per repo.
- Points (RL): "No more than 900 points per minute are allowed for REST API endpoints"; "Most REST API `GET`, `HEAD`, and `OPTIONS` requests | 1". Some costs are "not shared publicly".
- Concurrency and CPU (RL): "No more than 100 concurrent requests ... shared across the REST API and GraphQL API"; "No more than 90 seconds of CPU time per 60 seconds of real time". Also "subject to change without notice ... for undisclosed reasons".
- 304s: the only exemption stated is primary: "does not count against your primary rate limit if a `304` response is returned and the request was made while correctly authorized" (BP). Nothing says 304s are exempt from secondary limits; **[I]** assume they count. Your `X-Ratelimit-Used` test cannot show this: "There is not a way to check the status of your secondary rate limit" (RL).
- While limited (RL, BP): "Continuing to make requests while you are rate limited may result in the banning of your integration." Wait for `retry-after`, else the reset time if remaining is 0, else at least one minute, then back off exponentially.
- Polling (BP): "subscribe to webhook events instead of polling"; if you must, "Poll only as often as you need to, on a fixed schedule"; "make requests serially". No general minimum interval is given.
- `X-Poll-Interval` (BP): "wait at least that many seconds before you poll the same endpoint again". The [notifications docs](https://docs.github.com/en/rest/activity/notifications) show 60 and say "Please obey the header". **[I]** I found nothing saying `issues/N` sends it; check the live headers.
- Git (Repo limits): "Git read operations (e.g. fetches, clones): The recommended maximum limit is 15 operations per second per repository ... can result in throttled performance for a repository." **[I]** Everyone using the repo shares it; `ls-refs` is not named; 2/min is about 0.2% of it.
- Git, a support reply as [pasted by a user](https://github.com/orgs/community/discussions/44515) (secondhand): "Git operations do not consume part of your API rate limit ... we may delay requests if they come in fast enough to potentially cause overload".
- ToS §H: "Abuse or excessively frequent requests to GitHub via the API may result in the temporary or permanent suspension of your Account's access to the API. GitHub, in our sole discretion, will determine abuse ... We will make a reasonable attempt to warn you via email prior to suspension."
- ToS termination: GitHub may "suspend or terminate your access to all or any part of the Website at any time, with or without cause, with or without notice".
- AUP §4 bans "excessive automated bulk activity, to place undue burden on our servers through automated means". §9: if usage is "significantly excessive in relation to other users of similar features", GitHub may "suspend your Account ... or otherwise limit your activity".
- Reports: I found none of a limit or suspension caused by polling at 30-60 req/min (a limited search, not proof of absence). Nearest: a [user suspended in June 2026](https://github.com/orgs/community/discussions/199461) after VS Code extension sign-in popups "once every 30s-1m"; the author says they are "second guessing" the cause.
- Worst case **[I]**: realistically a temporary 403/429. The text of the terms allows loss of API access or of the account, but I found no case at this rate.
- Other tools **[I]**: anything calling REST or GraphQL as this user (`gh`, the VS Code extension, agents) could be hit. The docs do not say whether a secondary limit is scoped per user, token or app. Git fetch and push are probably unaffected.

## 2. VS Code GitHub Pull Requests timers
Source: `main` at [0f80c742](https://github.com/microsoft/vscode-pull-request-github/tree/0f80c742e1d1947f3a5b60776a170393e795eaf5). Line numbers were counted from file reads, so allow a few lines of error. I saw no `If-None-Match` or `If-Modified-Since` in the code searched, so **[I]** none of these polls is conditional.

| Timer (file:line) | Asks for | Interval and backoff | Unfocused window |
|---|---|---|---|
| Branch/PR state, `src/view/reviewManager.ts:54-56, 248-301` | No active PR: revalidates the branch's PR. Active PR: only the newest PR number (GraphQL `MaxPullRequest`), full refresh if it rose (`:269-277`) | 5 min, doubles to 30 min when unchanged, back to 5 min on change | Skips and stops (`:260-265`); on focus, polls after 15-60 s (`:154-164`) |
| Open issue/PR page, `src/github/issueOverview.ts:263-265, 275-309` | Latest-update times (GraphQL; `src/github/issueModel.ts:428-449`, PR query `LatestUpdates` **[I]**); full reload only if newer | 60 s (`webviewRefreshInterval`); 300 s when hidden with no webview tab of that type active; no backoff | Focus not checked; requests only while the panel is visible |
| Notifications, `src/notifications/notificationsManager.ts:55, 509-549`; `notificationsProvider.ts:83-94` | `GET /notifications`, then resolves each item's model | Off by default; 60 s, then follows `x-poll-interval`; no backoff | No focus check |
| Copilot PRs, `src/github/copilotPrWatcher.ts:247-263, 288-292`; `src/view/prsTreeModel.ts` | Newest PR number, re-search if changed, then REST timeline for each Copilot PR | 2 min if active or focused, else 5 min; no backoff; runs only with an `author:copilot` query (in the defaults) | 5 min; polls on refocus if overdue |
| List auto-refresh, `src/view/prsTreeDataProvider.ts:269-276` | Clears the cache so lists refetch | `autoRefreshQueries` seconds; default 0 (off) | No focus check |

- Also short waits after user actions, not idle polls: stack merge every 3 s for up to 5 min (`src/github/pullRequestModel.ts:143-144`); stack rebase likewise (`src/github/githubRepository.ts`, `STACK_REBASE_POLL_INTERVAL_MS`).

## 3. `refs/pull/N/merge`
- Exists ([Pull requests](https://docs.github.com/en/pull-requests/reference/pull-requests#pull-request-refs-and-merge-branches)): "When you open a pull request, GitHub creates temporary Git references that point to the pull request's head branch and, when possible, to a simulated merge result."
- Reliance ([Git database guide](https://docs.github.com/en/rest/guides/using-the-rest-api-to-interact-with-your-git-database#checking-mergeability-of-pull-requests)): "Please do not depend on using Git directly or `GET /repos/{owner}/{repo}/git/refs/{ref}` for updates to `merge` Git refs, because this content becomes outdated without warning."
- Regeneration, official [changelog, 2026-02-19](https://github.blog/changelog/2026-02-19-changes-to-test-merge-commit-generation-for-pull-requests/): only when the head is pushed, the merge base changes, or "The current test merge commit is older than 12 hours"; viewing the PR page no longer triggers it. The guide above still says viewing does.
- Removal: I found no GitHub statement of when or whether it is removed on merge, close or conflict. Third parties report it [disappears shortly after merge](https://github.com/igerber/diff-diff/pull/417) (unofficial).
- Caveat ([Actions docs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)): for a PR "closed but not merged", `GITHUB_REF` is still `refs/pull/N/merge`. **[I]** This does not prove the ref remains, but absence on close is not documented. Conflicted PRs do not run `pull_request` workflows; the docs read do not say what happens to the ref.
- Staff statements: none found beyond the changelog. Replies in discussions [#214299](https://github.com/orgs/community/discussions/214299) (Nov 2026) and [#24504](https://github.com/orgs/community/discussions/24504) are not identified as staff.
- **[I]** A missing merge ref is not a documented sign that a PR was merged or closed.
