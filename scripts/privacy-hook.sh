#!/usr/bin/env bash
# Claude Code PreToolUse hook (.claude/settings.json): before a command or GitHub tool sends text off this computer
# (git commit/push, gh, curl, a GitHub tool: PR text, comments), check it with scripts/privacy-scan.ts --hook.
# Other commands go straight through, so this costs nothing for them.
cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/..}" || exit 0
input=$(cat)
tool=$(printf "%s" "$input" | jq -r ".tool_name // empty")
if [ "$tool" = "Bash" ]; then
  cmd=$(printf "%s" "$input" | jq -r ".tool_input.command // empty")
  printf "%s" "$cmd" | grep -qE "(^|[^[:alnum:]_-])(gh|curl|wget)([^[:alnum:]_-]|$)|git[^|;&]*(commit|push|tag)|https?://" || exit 0
fi
[ -x node_modules/.bin/vite-node ] || exit 0
printf "%s" "$input" | node_modules/.bin/vite-node scripts/privacy-scan.ts -- --hook
