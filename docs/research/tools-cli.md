# CLI tools in an agent's container

For [Can extension tools, MCP servers and CLI tools run in an agent's container?](https://github.com/TxHawks/pi-rex-subagents/issues/15) The image and the container's lifetime are decided in [What is in an agent's container, and how long does it live?](https://github.com/TxHawks/pi-rex-subagents/issues/13) Terms follow `GLOSSARY.md`.

Checked on 2026-12-30 with podman 6.2.1 on an arm64 Mac (its Linux VM has 2 GiB of memory), gh 2.108.0 on the Mac and 2.46.0 in the container, and mise 2026.12.21.

**How claims are marked**
- **[C1]**–**[C10]**: tested, listed [at the end](#experiments). Only dummy logins were used.
- Links go to docs, source or advisories, which I read but didn't run. *Inferred* is my conclusion.
- "Podman notes" are an [earlier report on podman](https://github.com/TxHawks/pi-rex-subagents/blob/research/sandboxed-subagents/docs/research/sandbox-podman.md).

## Answer

1. **Ship a small image, and let each project have a Containerfile that adds to it.** Run `podman build` before every agent starts. When nothing changed it takes 0.14 seconds, so no rebuild rules are needed [C1].
2. **An agent can install the rest itself.** `apt-get` needs root in the container [C2]. A single program or an npm package in a folder of its own doesn't [C10]. A small tool took 3 seconds, Node 8 seconds [C2]. The next agent has to do it again.
3. **Put no login in the container.** Every command in it can read or use whatever is there [C5]. The agent commits, and the assistant fetches the branch, pushes it and opens the pull request on the Mac. That worked without any login inside [C6].
4. **Refuse tools that only exist for the Mac.** A list of allowed commands looks safe but isn't: `git` and `gh` alone can read any file on the Mac, and run any program [C7].
5. **Tests that need a database can install it as a package.** Real containers inside the container also work, but need a protection weakened [C8, C10].

## How tools get in

| Option | Cost | Exposes |
|---|---|---|
| **One image from the extension** | One Containerfile to keep up to date. Build and first download: about 10 s, 229 MB [C1] | Nothing new |
| **Image name set by the user** | One setting. The user builds it, and must remember to rebuild | What the image's author put in it |
| **Containerfile set by the user** | One setting and one `podman build` call. The user writes the file | The same, plus the build itself (next section) |
| **`devcontainer.json`** | A second tool that starts the container its own way. It needs [Node 22.12](https://github.com/devcontainers/cli/blob/2e62051db877ec9fb151f836e25fa685c0283c29/package.json#L18) or a [separate install](https://github.com/devcontainers/cli/blob/2e62051db877ec9fb151f836e25fa685c0283c29/README.md), and can't yet stop or remove containers | **Commands on the Mac**, and any Mac folder |
| **mise** | 205 MB for the program. `.nvmrc` is ignored until a [setting](https://mise.jdx.dev/dev-tools/versions.html#idiomatic-version-files) is on. Node took 8 s per agent [C2] | Nothing new, it runs in the container |
| **Nix or devbox** | Nix's own store in the image ([168 MB](https://hub.docker.com/r/nixos/nix/tags) compressed). Only useful to projects that already use it. Devbox can [write a Dockerfile](https://www.jetify.com/docs/devbox/cli-reference/devbox-generate-dockerfile), which then needs no support from us | Nothing new |
| **Setup command, run once per container** | A setting, a wait, and handling failures. Every agent repeats the work, unless the result is saved as an image | Nothing new, if it runs in the container |
| **The agent installs what it needs** | Nothing to build. Seconds to minutes per agent, and root for `apt-get` [C2] | Nothing new |

- **Sharing between agents.** Image layers are shared and can't be changed by an agent. A shared cache folder can be, so one agent could plant a program for the next (*inferred*). Don't share one in v1.
- **Starting** a container from a built image takes about 0.16 s [C1].
- **amd64-only tools** run through emulation. A shell loop was 13 times slower. A static program ran as it is. A normal one first needed `libc6:amd64` and `libstdc++6:amd64`, which took 2 seconds to install [C3]. Podman's faster way, Rosetta, is [off by default](https://github.com/containers/podman/blob/v6.2.1/RELEASE_NOTES.md) since 5.6.

## Whose instructions are they?

The agent already runs the repository's code in its container, so a repository's image adds little there. **The build and the start are different, because they happen outside the agent's container.**

**While building,** a Containerfile could:
- **Reach services on the Mac's `localhost`** [C4]. The podman notes block that with a `blackhole` network, but podman refuses such networks for builds without root [C4]. `--network=none` doesn't close it either: a `RUN --network=host` line and an `ADD` from a web address both still got through [C10].
- **Copy files out of any other image** in the user's podman, and read or change build caches that other builds share [C4].
- **Read everything in the build folder,** including files git ignores, such as `.env` [C4].
- It could *not* read Mac files outside that folder, through links or mounts [C4]. Secrets, SSH and Mac folders only get in if the command line passes them, so the extension must not pass any.
- Podman has had holes here: a malicious Containerfile could reach the machine that builds, in [2024](https://github.com/advisories/GHSA-874v-pj72-92f3) and [2025](https://github.com/advisories/GHSA-5vpc-35f4-r8w6).

**While running,** an image chooses its own `git`, `rg` and environment. One line in it ran before every `bash` command [C4]. That stays inside. But before podman 5.8.4 and 6.0.0, an image could [copy environment variables](https://github.com/podman-container-tools/podman/security/advisories/GHSA-4hq8-gpf5-8p68) from where podman runs into the container. The advisory doesn't say whether that means the Mac or the VM. So check podman's version, and start it with a minimal environment.

**`devcontainer.json` goes much further.** [`initializeCommand`](https://github.com/devcontainers/spec/blob/main/docs/specs/devcontainerjson-reference.md) runs on the Mac, and `mounts`, `runArgs` and `privileged` can open any Mac folder that the VM can see. Using only its `image` or `build` fields would be safe, but much of what people put in it would then be ignored (*inferred*).

**Can an agent change it for the next one?** Yes, if the extension reads the file from an agent's clone, or from a branch the user merged. No, if the setting and the file are the user's own, outside the repository, or if the user approves every change (*inferred*).

## What other tools do

| | Default image | More tools | Logins |
|---|---|---|---|
| **Claude Code, [dev container](https://code.claude.com/docs/en/devcontainer)** | Node 20, git, gh, jq, zsh, firewall tools | Edit the Dockerfile in the repository | In the container. The docs advise tokens for one repository, or short-lived ones |
| **Claude Code, [in the cloud](https://code.claude.com/docs/en/cloud-environments)** | Many languages, Docker, PostgreSQL, Redis, gh | Setup script. The result is saved for about two days | A proxy outside adds the GitHub login. It refuses GraphQL, so **`gh pr` and `gh issue` don't work** |
| **[Docker Sandboxes](https://docs.docker.com/sandboxes/)** | git, gh, Docker, curl, jq, ripgrep, make, SSH | "Kits": a Dockerfile plus settings | A proxy on the Mac adds them. The SSH agent is forwarded by default |
| **[OpenAI Codex](https://learn.chatgpt.com/docs/environments/cloud-environments)** | [Older cloud version](https://github.com/openai/codex-universal): many languages. On the Mac it uses no container | Install script, saved with the environment | Cloud: a proxy replaces a placeholder. The older version removes secrets before the agent starts |
| **[Sandcastle](https://github.com/mattpocock/sandcastle/blob/07e7d9626187d0c9deb73b7ad4a053057716d583/docs/guide/guide-podman.md)** | Node, git, curl, jq, gh, the agent | Edit `.sandcastle/Containerfile`, then rebuild by hand | Environment variables, readable by everything inside |

- Those that keep logins out use a proxy, and each runs its own virtual machine or cloud. None of these is a small thing to copy (*inferred*).
- Claude Code's [Bash sandbox](https://code.claude.com/docs/en/sandboxing) uses no image. Commands run on the Mac with limits, and its docs say it "isn't a security boundary".

## Tools that need a login

Anything in the container, including a dependency's install script, can read what is there and send it out. Passing a token to a single command doesn't help: another command read it while that one ran [C5].

| Option | Cost | Who can use it, and for what | Works with podman's VM? |
|---|---|---|---|
| **The user's own token,** as variable or file | One setting | Every command, for everything the user can do on GitHub, also after the agent is gone | Yes [C5] |
| **A narrow token** | The user makes one per repository, on GitHub's website | Every command, but only for that repository | Yes [C5] |
| **SSH agent forwarding** | A relay to build and keep running | Every command can use every key in it, while it runs. The key can't be copied. Git only, not `gh` | Not directly: the Mac's socket is refused. Through the VM it needs `label=disable`. A relay over `podman exec` worked [C9] |
| **A proxy on the Mac** that adds the login | The most: a relay, a proxy, rules per service, and setup for each tool | Every command, for what the rules allow. The token can't be copied | Partly tested, see below |
| **The assistant does it on the Mac** | One fetch command with fixed arguments. Fetching the agent's work is needed anyway | Nobody in the container | Yes [C6] |
| **A tool of the extension does it on the Mac** | One tool with fixed arguments | The agent, for that one action | The same steps [C6] |

- **A token that can push is worth more than it looks.** GitHub says anyone with write access [can read all secrets](https://docs.github.com/en/actions/reference/security/secure-use) of the repository's Actions, except environment secrets that wait for a reviewer. The way there is a pushed workflow (*inferred*). That takes a classic token with the [`workflow` scope](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps), which `gh auth login` [asks for](https://github.com/cli/cli/blob/v2.108.0/pkg/cmd/auth/shared/git_credential.go#L49-L52) when it also sets up git, or a narrow token with write access to [Workflows](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens). Without that, pushed code can still get the secrets that an existing workflow gives it (*inferred*). A read-only token for the same repository adds little, because the clone is already inside (*inferred*).
- **Narrow GitHub tokens have [gaps](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#fine-grained-personal-access-tokens-limitations).** They don't work for public repositories where the user isn't a member, for outside collaborators, or for GitHub Packages.
- **The proxy is easier than expected for `gh` and git.** `gh` can send its requests unencrypted to a [local socket](https://github.com/cli/go-gh/blob/0ffb6537d8fd07d107560ab33d094c415ed06a5e/pkg/api/http_client.go), and git can be pointed at a plain web address, so no certificate is needed [C7]. The hard part is the rules. `gh pr` sends everything to one GraphQL address [C7], so a proxy must read the query to tell listing from merging. The `blackhole` network also blocks the way to the Mac, so the traffic has to go over `podman exec`.
- **Pushing from the Mac:** fetching the branch took 0.23 s. The server half of git runs in the container, so hooks and git settings planted there didn't run on the Mac [C6], and neither did a replaced `git-upload-pack` [C10]. That holds only if:
  - **The branch is never checked out on the Mac.** Fetching into a new, empty bare repository makes sure of that. With hooks kept in the repository, such as `.husky`, a push from a checkout of the branch ran the agent's hook [C10].
  - **The extension chooses the branch name,** and passes it as `refs/heads/<name>`. A "name" like `--upload-pack=…` ran a command on the Mac, and a valid name can contain shell commands [C10].
  - **`protocol.ext.allow=always` is set for that one fetch only.** Git refuses `podman exec` as an `ext::` address without it. With it, `git submodule update` ran a command from the agent's `.gitmodules`. A two-line script passed as `--upload-pack` worked without the setting [C10].
- **A push can start CI with the agent's code** and the secrets those workflows use. So the user should see all changes first, not only those to workflows. Git LFS files don't come along with the fetch (*inferred*).
- **`gh` without a login doesn't work at all,** not even for public repositories [C7]. The assistant can put the issue in the task. Public data can also be read with `curl`, up to [60 requests an hour](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api).
- **Private npm packages** have no way around a token inside, short of a proxy. npm has [read-only tokens](https://docs.npmjs.com/about-access-tokens) for chosen packages. GitHub Packages only takes a [classic token](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry), which covers every package the user can read (*inferred*). `.npmrc` can take the token from a variable.
- **Cloud CLIs:** [AWS](https://docs.aws.amazon.com/cli/latest/reference/configure/export-credentials.html) and [Google](https://docs.cloud.google.com/sdk/gcloud/reference/auth/print-access-token) can print the current login's credentials on the Mac, to pass in as variables. They carry all of that login's rights. Leave them out of v1.

## Tools that only exist for the Mac

| Option | Cost | Exposes |
|---|---|---|
| **Refuse them** | Nothing. The command isn't found, and a line in the prompt can say why | Nothing |
| **A list of commands that run on the Mac** | A way to call the Mac, exact matching of arguments, and copying files both ways | Whatever the listed programs can do, as below |

- `git` ran other programs through its own options, and `git diff --no-index` printed a file outside any repository. `gh gist create` and `gh api -F body=@file` would have uploaded a Mac file, and `gh` aliases can run shell commands [C7].
- `osascript` runs any script. `open` starts any app with any arguments and can write its output to a file (both from their man pages). `xcodebuild` runs [scripts from the project](https://developer.apple.com/documentation/xcode/running-custom-scripts-during-a-build), which the agent can edit. `pbpaste` reads what the user last copied, perhaps a password.
- The clone isn't on the Mac, so `xcodebuild` would have nothing to build until it is copied out.
- Codex has such a list, matched on the [first words of a command](https://learn.chatgpt.com/docs/agent-configuration/rules), and calls it experimental. It can ask the user each time. A hidden agent can't do that easily.
- Projects for Apple platforms are better served by a subagent of the assistant, which has no container.

## Containers inside the container

| Option | Cost | Exposes |
|---|---|---|
| **Install the database as a package** | Nothing. PostgreSQL was installed in 8 s and answered [C8] | Nothing |
| **Podman inside the container** | A 690 MB image, and two extra options: `--device /dev/fuse` and `--security-opt label=disable` | SELinux no longer holds the container. Normally it blocks the VM's files and sockets even if the container gets to them: podman's own socket, mounted in, answered only with `label=disable`. `label=type:container_engine_t` with `unmask=ALL` also worked and still blocked that socket, but uncovers parts of `/proc` [C10]. It saw only its own containers, and the `blackhole` network still held [C8] |
| **The extension starts a database next to it** | A setting, and starting and removing more containers | Nothing new. Podman can [share a container's network](https://docs.podman.io/en/latest/markdown/podman-run.1.html). Not tested |
| **Podman's own socket in the container** | One mount | **Everything**: the user's other containers, and any Mac folder the VM sees. Podman's docs say it allows [arbitrary code execution](https://docs.podman.io/en/latest/markdown/podman-system-service.1.html) |

- With podman inside, its Docker-compatible socket answered and a PostgreSQL container was ready in 4 seconds [C8]. Compose should work on top of that (*inferred*).
- Each project's containers share the agent's memory limit.

## Recommendation for v1

1. **Default image:** Debian slim with `git`, `ripgrep`, `fd`, `curl`, `ca-certificates` and `procps`. Debian already has `bash`, `tar`, `setsid`, `flock` and `sha256sum`, which the prototype uses. No languages, no `gh`, no mise.
2. **One way to add more, for each project:** a setting with the path of a Containerfile, which starts `FROM` the default image. It is safest if both are the user's own, outside the repository. **A Containerfile found in the clone is never built automatically.** An existing image is then a file with one `FROM` line.
   - If a repository may say what its agents need, a setup command that runs in the container exposes nothing new. A Containerfile does, because the build isn't contained. So the user would have to approve its exact content, and again after each change (*inferred*).
3. **Never read `devcontainer.json`,** and never pass mounts, secrets or run arguments from a repository.
4. **`git push` and `gh`:** not in the container. The agent reports `done`, and the assistant fetches its branch under the three conditions above, pushes and opens the pull request. A command of the extension should do the fetch, so that the assistant doesn't put it together from the agent's text. If that proves slow, add one tool of our own that pushes only the agent's own branch, without force.
5. **One escape hatch:** a setting with names of environment variables to pass in, empty by default. Without it, projects with private packages can't install anything. Its docs must say that everything in the container can read them.
6. **Mac-only tools, and containers in the container:** refuse the first and leave out the second.

**The trusted-tools setting needs nothing for CLI tools.** They all go through `bash`, which stays in the container.

## Facts for the container ticket

- **When to build:** at the first agent, and again before each one. Only that agent waits: about 10 s the first time, then 0.14 s, or 0.26 s for the default plus a user's file [C1]. Starting the assistant doesn't need it.
- **Updates:** a cached build never fetches newer packages. Something has to rebuild from scratch now and then.
- **Build folder:** use the folder the Containerfile is in, not the repository. An empty one also worked, with the file sent as input [C1].
- **Root:** needed for `apt-get` [C2]. Root in the container is the VM's normal account [C8], which can write to the Mac's home folder if something breaks out (podman notes). Root can also read a key passed to any process in the container, through `su` even one of another user. A normal user can only read those of its own processes [C10]. So another user would be safer, but couldn't use `apt-get`.
- **`--init`:** start the container with it. Without it, three short commands left nine dead process entries, with it none [C10].
- **Size:** with compilers, Python, `gh` and mise the image was 762 MB instead of 229 MB [C1].
- **Podman version:** require 5.8.4, or 6.0.0 and later. If podman runs with root, [5.8.8 or 6.1.3](https://github.com/podman-container-tools/podman/security/advisories/GHSA-2cvf-wqm6-wr9g).

## Not determined

- A real push, pull request or private package, because no login was used.
- The whole proxy at once. Its parts were tested separately.
- `devcontainer.json` in practice, compose, a database next to the container, and Docker instead of podman.
- Building without reaching the Mac's `localhost`. None of the options tried closes it.
- Times on a slow connection. All of these had a fast one.

## Experiments

One container at a time, limited to 600 MB. All were removed afterwards, and the scripts were not kept.
- **C1:** built a small image (the recommended list plus an SSH client) and a larger one, rebuilt them unchanged, and timed three starts.
- **C2:** mise with an `.nvmrc` and a `mise.toml`, and `apt-get` as root and as a normal user.
- **C3:** the same shell loop on arm64 and amd64, and amd64 builds of `jq` and Node in an arm64 container.
- **C4:** Containerfiles that tried the Mac's `localhost`, another image, a shared cache, links out of the build folder, and an environment that hooks `bash`.
- **C5:** a dummy token for the whole container, and one for a single command, read by another.
- **C6:** committed in a container with planted hooks and settings, fetched on the Mac through `podman exec`, and pushed to a local repository.
- **C7:** `gh` with an empty configuration and a placeholder token against a fake API on a socket, on the Mac and in the container. Git against a fake server, and git options that run programs.
- **C8:** podman's own image with six sets of options, a nested PostgreSQL, the network from inside, and PostgreSQL as a package.
- **C9:** a throwaway SSH agent and key, mounted directly, through the VM with and without `label=disable`, and relayed over `podman exec`.
- **C10:** added while checking this report. Builds with `--network=none`, git with a hostile container, branch name, submodule and hook folder, nested podman with another SELinux type, reading keys as three users, installing without root, and `--init`.
