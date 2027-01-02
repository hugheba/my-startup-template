# Commands and Git hooks with the dev container

An agent or an editor can stay on your machine and run the project commands in the dev container. `scripts/dc.sh` does this for the current worktree.

## Run a command in the container

```bash
scripts/dc.sh pnpm verify
scripts/dc.sh pnpm -F web exec vitest run lib/utils
```

- The script starts the container if necessary, and then runs the command in the same folder. Output and exit code are those of the command. Exit code 125 means that the container did not start.
- It needs Docker and the [Dev Container CLI](https://github.com/devcontainers/cli). Install the version that CI uses, `DEVCONTAINER_CLI_VERSION` in [`.devcontainer/.env`](../.devcontainer/.env): `npm install --global @devcontainers/cli@<version>`.
- **Each worktree gets its own container, database and host ports.** So two worktrees can run at the same time. The ports start with a free block from 330, and the [dashboard](dev-container-services.md#dev-dashboard) has the correct links. `docker ps` shows the ports. VS Code uses the same container if you open the same folder.
- **To build the container again**, delete it with `docker rm --force <container>`, and run `dc.sh` again. The database stays, because it is in a volume.
- **The first start downloads the images of the services**, in each worktree, because each container has its own Docker.
- The end-to-end tests need the browser one time in each new container: `scripts/dc.sh pnpm -F web exec playwright install --with-deps --only-shell chromium`.
- **Before you delete a worktree, delete its container and volumes**, because nothing else does. This also deletes its database. In the worktree, on your machine:

  ```bash
  id="$(docker ps -aq --filter "label=devcontainer.local_folder=$PWD")"
  volumes="$(docker inspect -f '{{range .Mounts}}{{if eq .Type "volume"}}{{println .Name}}{{end}}{{end}}' "$id")"
  docker rm --force "$id" && echo "$volumes" | xargs docker volume rm
  ```

## Give a secret to one command

The project works without a secret. If a command needs one, give `dc.sh` its **name**, never its value:

```bash
scripts/dc.sh -e GH_TOKEN gh pr list                                # from your shell
fnox exec --only NAME -- ./scripts/dc.sh -e NAME <command>          # from fnox
```

[fnox](https://fnox.jdx.dev) is optional. The value is only in the environment of the command and of the processes that it starts. If the name has no value, the command runs without it, and there is no message.

Do not use `remoteEnv`, `containerEnv` or `devcontainer exec --remote-env` for a secret: they write the value into the process list of your machine.

## Git hooks

`pnpm install` installs the hooks, and [`lefthook.yml`](../lefthook.yml) has their jobs. `scripts/lefthook.sh` chooses where the jobs run:

| `node_modules` comes from   | You commit on your machine                                                                                                | You commit in the container                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| an install on your machine  | The jobs run on your machine.                                                                                             | The commit stops. Run `pnpm install` there first. |
| an install in the container | The jobs run in the container. A stopped container starts.                                                                | The jobs run there.                               |
| nothing: a new worktree     | The container starts for the first time, and the jobs run in it. This can take many minutes, so run `pnpm install` first. | The commit stops.                                 |

- **When the jobs cannot run, the commit stops.** Run `pnpm install`, or start Docker.
- **Do not set `LEFTHOOK_BIN`.** It wins over `scripts/lefthook.sh`, and a wrong program there skips all checks.
- **Commit on your machine if you sign your commits.** With `dc.sh` the container does not have your key, so a commit there is not signed, or it stops if the repository asks for a signature.
- **`git rebase --continue` does not run the jobs after you solve a conflict.** Git does this with each hook program. Look at your solution yourself; the secret scan in CI also checks these commits.
- **A fresh clone has no hooks before the first `pnpm install`.** Until then nothing checks a commit. CI checks it later.
- **All worktrees of a clone share the hooks.** After an install with this version, a commit in a worktree with an older branch stops: `scripts/lefthook.sh: No such file or directory`. Merge `main` into that branch.

## Limits

- **The container has full rights (`privileged`)**, because Docker runs inside it. Code in it can take control of the Docker machine.
- **The services stop with the container**, because they run inside it.
- **This protects against mistakes, not against hostile code.** The container can write to the Git folder that all worktrees share, also to its hooks and its config. A hook that code in the container changed runs on your machine at the next commit.
- **Never run `git worktree prune` in the container.** It does not see the other worktrees, and removes their Git data.
- A fetch or push over SSH does not work with `dc.sh`, because your keys are not in the container. Do it on your machine.
