# How `gh pr view` picks a PR

For [#25](https://github.com/TxHawks/pi-right-hand/issues/25).

All line references are to cli/cli v2.108.0. "Simulated" means the real `gh` binary talking to a local fake API over `http_unix_socket`; everything else ran against GitHub.

## Answers

**1. Several PRs on one branch: any open PR wins, otherwise the newest-created.**
- `finder.go:404` fetches the 30 newest PRs for that head name, in any state. `finder.go:425-437` moves open ones to the front and returns the first match.
- **Old merged, newer open:** the open one. In microsoft/playwright, `roll-deps` returned #45239 OPEN over #44970 MERGED.
- **Old open, newer closed:** the old open one. Simulated only: #1 OPEN beat #3 CLOSED and #2 MERGED. I found no live example.
- **None open:** the newest. withastro/astro `changeset-release/next` returned #19030 CLOSED over #18766 MERGED.
- **Inferred:** an open PR older than the 30 newest for that head name would be missed. The 30 include forks' PRs, which are filtered out afterwards.

**2. Default branch: normally only an open PR whose head is that repo's own default branch.**
- Closed and merged PRs are skipped there (`finder.go:431-434`).
- Strangers' fork PRs don't match, because their label is `owner:branch` (`queries_pr.go:309-314`, `find_refs_resolution.go:106-110`). In cli/cli on `trunk`, fork PR #15453 was open from a `trunk` head, yet the result was exit 1, `no pull requests found for branch "trunk"`.
- **Exception:** if the local default branch pushes to a fork while the base repo is upstream, the name becomes `owner:trunk` and the closed/merged filter no longer applies. With `branch.trunk.pushRemote` set to a fork, `gh` returned that fork's old #14872 CLOSED.

**3. Detached or never pushed: both exit 1.**
- **Detached:** `could not determine current branch: failed to run git: not on any branch`
- **Never pushed:** `no pull requests found for branch "never-pushed-zz-123"`
- `gh` doesn't check that the branch was pushed. An unpushed branch that reuses an old PR's head name gets that old PR; the no-tracking test in answer 6 shows this.

**4. Exit code separates only "logged out" (4). The rest are exit 1 and differ only in stderr.**

| Case | Exit | stderr |
|---|---|---|
| No PR | 1 | `no pull requests found for branch "X"` |
| Offline, closed proxy port | 1 | `Post "https://api.github.com/graphql": proxyconnect tcp: dial tcp 127.0.0.1:1: connect: connection refused` |
| Offline, DNS failure (bad proxy hostname) | 1 | `error connecting to nonexistent.invalid`<br>`check your internet connection or https://githubstatus.com` |
| Logged out | 4 | `To get started with GitHub CLI, please run:  gh auth login`<br>`Alternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.` |
| Invalid token | 1 | `HTTP 401: Bad credentials (https://api.github.com/graphql)`<br>`Try authenticating with:  gh auth login -h github.com` |
| Rate limited, GraphQL error (simulated) | 1 | `GraphQL: API rate limit exceeded for user ID 1.` |
| Rate limited, HTTP 403 (simulated) | 1 | `HTTP 403: You have exceeded a secondary rate limit. Please wait a few minutes before you try again. (https://api.github.com/graphql)` |
| Not a git repo | 1 | `failed to run git: fatal: not a git repository (or any of the parent directories): .git` |
| Git repo, no remotes | 1 | `no git remotes found` |
| Only a GitLab remote | 1 | ``none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login` `` |
| URL to a missing PR | 1 | `GraphQL: Could not resolve to a PullRequest with the number of 99999999. (repository.pullRequest)` |
| URL to a missing repo | 1 | `GraphQL: Could not resolve to a Repository with the name 'cli/nonexistent-zzz'. (repository)` |

- For rate limits, the server message text is my assumption; the `GraphQL:` and `HTTP 403:` wrapping is what `gh` really printed.
- Real offline DNS failure should name `api.github.com` (inferred from `cmd.go:309-315`).
- Exit codes are mapped in `cmd.go:201-250`.

**5. URL from a non-git folder: yes.** Exit 0, `{"number":1,"state":"MERGED","url":"https://github.com/cli/cli/pull/1"}`. A URL skips the git lookup (`finder.go:117-128`).

**6. After merge and remote branch deletion: yes, still found.**
- cli/cli `bagtoad/ghsa-intake-form` no longer exists on the remote, and `gh` returned #15431 MERGED, with or without tracking config.
- The lookup uses the head name stored on the PR. If that branch is the default branch, the filter in answer 2 applies.
- I recreated the local branch name in a clone rather than merging a PR myself.

## Also found
- **Success can write to stderr.** When `gh` detects it's run by an agent and the PR is open, exit 0 comes with a multi-line `hint: if you need to wait for this pull request…` (`hint.go:14-26`).
- **`gh` documents an alternative to polling.** That hint and `view.go:68-70` point to `gh event listen`, which reports merged, closed and reopened events for a PR URL. Its help says it creates a subscription that expires after 24 hours, so I didn't run it.

## Files Retrieved
1. `pkg/cmd/pr/shared/finder.go` (111-297, 384-440): PR selection
2. `pkg/cmd/pr/shared/find_refs_resolution.go` (96-170, 317-394): branch to head repo and name
3. `internal/ghcmd/cmd.go` (201-334): exit codes and error text
4. `pkg/cmd/pr/view/view.go` (111-165), `hint.go` (14-26): caller and agent hint
5. `pkg/cmd/factory/default.go` (163-187, 336-344), `remote_resolver.go` (28-95): base repo, branch and remote errors

## Key Code
`finder.go:426-434`: the open-first sort, then the `Matches(...)` and default-branch checks.

## Architecture
`viewRun` → `Find` → URL: `findByNumber`; no argument: current branch → push target → `findForRefs`. A branch whose merge ref is `refs/pull/N/head` goes straight to PR N (`finder.go:145-150`, not tested).

## Start Here
`pkg/cmd/pr/shared/finder.go:384`, which holds the selection rules.