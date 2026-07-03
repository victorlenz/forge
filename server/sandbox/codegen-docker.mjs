// CODEGEN_COMMAND wrapper: runs the Claude Code CLI inside the forge-codegen container
// instead of on the host, so the coding agent can only see the job workspace and the
// credentials dir. Cross-platform (the server spawns `node` with this script first).
//
// The server sets cwd to the job workspace and passes the claude flags as our argv;
// we forward both into `docker run`. stdio is inherited, so the prompt piped to our
// stdin reaches the CLI and its JSON result flows back on stdout untouched.
//
// Setup (see README.md): build the image, then seed the credentials dir:
//   ~/.forge-claude/.credentials.json  (a copy of ~/.claude/.credentials.json)
// Mounting a dedicated dir — not the real ~/.claude — keeps host settings, memory,
// and hooks out of the agent's reach; the dir is writable so OAuth token refresh works.

import { spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";

const IMAGE = process.env.FORGE_CODEGEN_IMAGE ?? "forge-codegen";
const claudeHome = process.env.FORGE_CLAUDE_HOME ?? path.join(homedir(), ".forge-claude");
const workspace = process.cwd();

const dockerArgs = [
  "run", "--rm", "--interactive",
  "--volume", `${workspace}:/work`,
  "--workdir", "/work",
  "--volume", `${claudeHome}:/home/node/.claude`,
  "--cap-drop=ALL",
  "--pids-limit", "256",
  "--memory", "2g",
  IMAGE,
  ...process.argv.slice(2),
];

const child = spawn("docker", dockerArgs, { stdio: "inherit" });
child.on("error", (error) => {
  console.error(`codegen-docker: failed to spawn docker: ${error.message}`);
  process.exit(1);
});
child.on("close", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
