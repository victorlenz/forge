# Codegen sandbox

Runs each codegen job's Claude Code CLI in a throwaway Docker container. The agent can
see exactly two host paths: the job workspace (`/work`) and a dedicated credentials dir
(`/home/node/.claude`). Server source, `.env`, and your real `~/.claude` are invisible.

## One-time setup

1. Build the image:

   ```sh
   docker build -t forge-codegen server/sandbox
   ```

2. Seed the credentials dir with ONLY the credential file (never point this at your
   real `~/.claude` — it holds your settings, memory, and hooks):

   ```sh
   mkdir ~/.forge-claude
   cp ~/.claude/.credentials.json ~/.forge-claude/
   ```

   (Windows: `%USERPROFILE%\.claude\.credentials.json` → `%USERPROFILE%\.forge-claude\`.)

3. Point the server at the wrapper in `server/.env`:

   ```env
   CODEGEN_COMMAND=node
   CODEGEN_ARGS=["<absolute path to>/server/sandbox/codegen-docker.mjs","-p","--output-format","json","--tools","Read,Write,Edit","--permission-mode","bypassPermissions","--no-session-persistence"]
   ```

   Optional env: `FORGE_CODEGEN_IMAGE` (image name), `FORGE_CLAUDE_HOME` (credentials dir).

## Known limits

- The container needs open egress to reach the Anthropic API; network is NOT restricted.
- The agent can read the mounted credential file. It is writable so OAuth refresh works —
  prefer a dedicated, revocable account/key for codegen.
- If the server times out a job it kills the `docker run` client, not the container;
  a stuck container lingers until it exits on its own (`docker ps` to check).
