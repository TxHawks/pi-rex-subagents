# `refs/pull/N/merge` and conditional requests, measured

For [#25](https://github.com/TxHawks/pi-right-hand/issues/25).

Measured 2027-01-01, 11:17-11:33 UTC (a public holiday). Read-only.

**Short answer**
- Every open PR found without a `merge` ref had a merge conflict. It is uncommon: 4 of the 577 newest open PRs.
- A conflict that appears later does not normally remove the ref: 283 of 301 conflicting PRs still had it.
- After a merge or close, the ref was gone at the next 10 s poll or the one after, in 17 of 17 cases.
- No ref vanished while its PR stayed open.
- The rare opposite error exists: 4 of 1,197 merged/closed PRs still had the ref, one of them 65 days after closing.

## 1. Open PRs without a `merge` ref (newest 100 per repo; cli/cli had only 77 open)

| Repo | Sample | Lack ref | Conflicting in sample |
|---|---|---|---|
| cli/cli | 77 | 1 | 27 |
| microsoft/vscode | 100 | 0 | 1 |
| NixOS/nixpkgs | 100 | 0 | not known (83 UNKNOWN) |
| withastro/astro | 100 | 2 | 6 |
| rust-lang/rust | 100 | 1 | 3 |
| home-assistant/core | 100 | 0 | 1 |
| **Total** | **577** | **4 (0.7%)** | |

- **Conflicts:** all 4 are `CONFLICTING`. None of the 456 `MERGEABLE` PRs lacked the ref.
- **Drafts:** not a cause. 1 of the 4 is a draft; the other drafts in the sample had the ref.
- **Brand new:** not seen as a cause. 13 PRs opened during the polling all had the ref when first looked up, at ages 18-208 s. Under 18 s was not measured.

## 2. Open PRs that conflict now

Older open PRs (100 oldest per repo; all of cli/cli; for nixpkgs, the 100 most recently updated with its merge-conflict label):

| Repo | Conflicting | Still have ref | Lack it |
|---|---|---|---|
| NixOS/nixpkgs | 100 | 92 | 8 |
| rust-lang/rust | 87 | 84 | 3 |
| microsoft/vscode | 56 | 55 | 1 |
| cli/cli | 27 | 26 | 1 |
| withastro/astro | 26 | 23 | 3 |
| home-assistant/core | 5 | 3 | 2 |
| **Total** | **301** | **283 (94%)** | **18 (6%)** |

- **The ref goes stale; it is not deleted.** In 279 of the 283, the `merge` commit was built from the PR's current head. So that head once merged cleanly, the conflict came later, and the ref stayed. Some of these commits date from 2020-2022.
- In the other 4, the ref was built from an older head, so a later push did not remove it either.
- **Why 18 lack it (inferred):** probably no clean merge since opening or reopening. Two of them (home-assistant 147270 and 173610) had been closed and reopened, which fits "closing deletes the ref, and reopening with a conflict does not recreate it".
- I did not watch a PR go from clean to conflicting live.
- 118 PRs in this sample (89 home-assistant, 29 vscode) stayed `UNKNOWN` but had the ref. They are not in the table. The 3 `UNKNOWN` PRs without a ref were re-queried, turned out conflicting, and are in it. This slightly overstates the "lack" share.

## 3. Merged/closed PRs that still have the ref

| | Sample | Still have `merge` |
|---|---|---|
| Merged | 600 | 1 |
| Closed unmerged | 597 | 3 |
| **Total** | **1,197** | **4 (0.3%)** |

| PR | State | Time since closing |
|---|---|---|
| home-assistant/core 200325 | merged | 46 h |
| microsoft/vscode 301124 | closed | 19 h |
| NixOS/nixpkgs 592304 | closed | 108 h |
| rust-lang/rust 150745 | closed | 65 days |

- All four `merge` commits predate the close, so the refs were left behind, not recreated. For 200325 the gap was 7 s.
- The samples are the 100 most recently *updated* of each kind, not strictly the most recently closed; some closed years ago.

## 4. Timing

microsoft/winget-pkgs (418 PRs watched) and NixOS/nixpkgs (406), every 10 s for 13 minutes. 79 polls per repo, no failures, median 0.28 s per request for about 400 PRs (about 55 KB).

| | winget-pkgs | nixpkgs |
|---|---|---|
| Merged / closed while watched | 12 / 1 | 4 / 0 |
| Ref vanished | 13 of 13 | 4 of 4 |
| First poll without ref, after `closedAt`: min / median / max | 2.5 / 6.5 / 12.3 s | 2.6 / 6.6 / 12.5 s |

- The ref was last seen at most 2.6 s after `closedAt`. So the real delay is a few seconds at most, and most of the measured delay is the 10 s poll interval.
- Vanished while the PR stayed open: 0. Vanished and came back: 0.
- The ref's SHA changed 13 times without vanishing (3 of them on the poll just before a merge was seen). Only presence matters, not the SHA.
- 12 of the 17 events came from one winget-pkgs batch, merging about every 14 s. Only 1 was a close without merge.

## 5. Conditional request (`If-None-Match` on `issues/N`)

- **After a merge:** 6 winget-pkgs PRs. All 6 returned 200 with `state: closed` on the first request after the merge; none gave a stale 304.
  - Five were first asked 7-13 s after `closedAt`, so those are upper bounds.
  - One (523906) was being polled anyway: 304 at 18 s before the merge, 200 within 2 s after it.
- **While open:** 6 PRs, every 60 s for 13 minutes: 69 x 304 and 3 x 200. The 3 changes were one each on three winget-pkgs PRs; the 3 nixpkgs PRs never changed.
- **After closing:** 523906 changed once more, 27 s after its merge.
- **Cost:** in sequential requests, `X-Ratelimit-Used` did not rise on a 304 and rose by 1 on a 200. `gh api` exited 1 on every 304 where I recorded the exit code.

## 6. Private repositories over HTTPS

- With `-u "x-access-token:$(gh auth token)"`: HTTP 200 for 5 of 5, in 0.22-0.26 s. Without login: HTTP 401 for 5 of 5.
- Branch refs came back for 4 of 5; the fifth returned no refs.
- PR refs: one repo returned 3 `pull/N/head` refs and no `merge`. The other four returned no PR refs. **So a `merge` ref on a private repository was not seen**, and I did not check whether those 3 PRs are open.

## Not measured
- Conflict appearing live; refs on PRs younger than 18 s; how a reopened PR's ref behaves over time.
- A normal working day, or a GitHub incident.
- A private repository with an open, mergeable PR; GitHub Enterprise.

## API use
About 180 by my count, under 300: 110 REST (75 of them 304s), about 62 GraphQL requests/points, and a few `rate_limit` calls. `gh pr list` may send extra feature-detection queries, which I did not trace; at one per call the total is about 225. GitHub's own counters disagreed with each other, so I did not rely on them. The plain git requests (about 190) are not API requests.
