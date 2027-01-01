# Prototype: testing with a real rex and real pis

Throwaway, for [How is the extension tested?](https://github.com/TxHawks/pi-right-hand/issues/21), where the decisions are. Tried on 2027-01-02 with pi 1.12.0. The rex server under test was 1.1.0-preview.4 on the Mac and 1.1.0-snapshot.3975 on Linux.

It shows that a separate rex server can run real pis on a scripted model in hidden panes, that clicks and typing reach them through rex, and that many such tests can run side by side. It doesn't contain the extension.

| File | What it is |
|---|---|
| `lab.ts` | Starts the rex server and the pis, and removes them |
| `scripted-model.ts` | Loaded into each pi: the model, a line to click, and the log the tests wait on |
| `basic.test.ts` | A click, typing, showing and hiding a pane, and a stand-in for `gh` |
| `measure.sh 12` | 24 test files with three pis each, 12 at once |
| `linux.sh` | Both on Linux with 4 cores, in podman |

```bash
export PI_CLI=<pi's folder>/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js
node --test basic.test.ts
```

## Measured

| | Files at once | Time for 24 files |
|---|---|---|
| Mac, 18 cores | 4 | 16 s |
| | 8 | 9.5 s |
| | 12 | 8 s |
| Three suites side by side on the Mac | 17 each | 18 s each |
| Linux, 4 cores on the same Mac | 1 | 50 s |
| | 2 | 26 s |
| | 3 | 19 to 25 s |

- Each file needs about 310 MB while it runs. With 4 at once under a limit of 1.3 GB, Linux killed 5 pis and 9 files timed out. The six runs in which I checked that nothing was killed all passed. Three earlier ones had timeouts too, before I was counting.
- A rex server starts in 0.07 s, so sharing one between tests saves nothing.
- Ctrl-C leaves no process behind, only folders in `/tmp`.
- Not measured on GitHub's own machines.
