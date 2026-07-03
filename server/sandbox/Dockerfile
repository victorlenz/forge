# Codegen sandbox: the Claude Code CLI and nothing else. Each job runs one throwaway
# container that can see only the job workspace (mounted at /work) and the credentials
# dir (mounted at /home/node/.claude). Build once: docker build -t forge-codegen .
FROM node:22-slim

RUN npm install -g @anthropic-ai/claude-code \
    # Pre-seed the CLI's state file so it doesn't warn (and write backups into the
    # mounted credentials dir) on every containerized run.
    && echo '{"hasCompletedOnboarding":true}' > /home/node/.claude.json \
    && chown node:node /home/node/.claude.json

# Non-root: the CLI refuses permission-bypass modes as root, and least privilege costs nothing.
USER node
WORKDIR /work

ENTRYPOINT ["claude"]
