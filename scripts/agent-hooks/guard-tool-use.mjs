#!/usr/bin/env node
// Claude Code PreToolUse hook (.claude/settings.json). It blocks edits to files an agent must not change and
// shell commands that bypass the repo's guardrails. Instructions in AGENTS.md are requests; this is the
// enforcement. Exit code 2 blocks the call and sends stderr back to the agent, so each message says what to do
// instead. It fails closed: input it can't read is blocked too, and settings.json sets onFailure to block, so a
// crash or a timeout blocks rather than lets the call through. Change it in one edit: a half-edited hook that
// crashes blocks every later edit, this file's included.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { escalationProblems } from '../check-skills.mjs';

const BLOCKED = 2;
// Monitor runs a shell command too, and a Bash matcher also fires for it.
const SHELL_TOOLS = new Set(['Bash', 'PowerShell', 'Monitor']);
// A skill that Claude may edit without asking must not be able to grant itself more: tool permissions, hooks,
// or inline shell that runs when the skill loads. Only SKILL.md is read that way; helper scripts beside it aren't.
const SKILL_FILE = /(^|\/)\.claude\/skills\/.+\/SKILL\.md$/;
const FILE_RULES = [
  {
    test: (path) => /(^|\/)\.env(\.[^/]+)?$/.test(path) && !/(^|\/)\.env\.example$/.test(path),
    reason: 'holds local secrets. Add the variable name to .env.example and ask the user to set the value.',
  },
  {
    test: (path) => /(^|\/)\.git\//.test(path),
    reason: "is git's internal state. Use git commands instead.",
  },
  {
    test: (path) => /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/.test(path),
    reason: 'is written by the package manager. Change package.json and run the install command instead.',
  },
  {
    test: (path) => /\.(pem|key|p12|pfx)$/i.test(path) || /(^|\/)id_(rsa|dsa|ecdsa|ed25519)/.test(path),
    reason: 'looks like a private key. Keys never go in the repo; ask the user.',
  },
];
// Setting core.hooksPath to anything but the repo's own .githooks, unsetting it (--unset, or `git config unset`
// since git 2.46) or removing the core section turns the hooks off.
const HOOKS_PATH_CHANGE =
  /\bcore\.hooksPath\s*=|\bgit\b[^;&|\n]*\bconfig\b[^;&|\n]*(\bunset\b[^;&|\n]*\bcore\.hooksPath\b|\bremove-section\s+core\b|\bcore\.hooksPath\s+(?!["']?(\.\/)?\.githooks\/?["']?(\s|$|[;&|]))[^\s;&|-])/i;
const SHELL_KEYWORDS = new Set(['then', 'do', 'else', '!', 'time']);
// Short options of git commit that take a value: in a group such as -am, everything after one is the value.
const COMMIT_VALUE_OPTIONS = new Set(['m', 'c', 'C', 'F', 't', 'S', 'u']);

function groupHasNoVerify(group) {
  for (const option of group) {
    if (option === 'n') return true;
    if (COMMIT_VALUE_OPTIONS.has(option)) return false;
  }
  return false;
}

// The index of the git subcommand: the first word after git that isn't an option, skipping the values of -C and
// -c, after any VAR=value assignments and shell keywords in front of git. -1 when the words don't run git.
function gitSubcommandIndex(words) {
  let index = 0;
  while (index < words.length && (SHELL_KEYWORDS.has(words[index]) || /^[A-Za-z_]\w*=/.test(words[index]))) index++;
  if (!/^git(\.exe)?$/i.test(words[index] ?? '')) return -1;
  for (index += 1; index < words.length; index++) {
    if (words[index] === '-C' || words[index] === '-c') index++;
    else if (!words[index].startsWith('-')) return index;
  }
  return -1;
}

// git commit -n is --no-verify, alone or grouped (-an). Quoted text is a message, not options.
function skipsCommitHooks(command) {
  const unquoted = command.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""');
  return unquoted.split(/[;&|\n(){}]/).some((part) => {
    const words = part.trim().split(/\s+/);
    const subcommand = gitSubcommandIndex(words);
    if (subcommand < 0 || words[subcommand] !== 'commit') return false;
    return words.slice(subcommand + 1).some((word) => /^-[^-]/.test(word) && groupHasNoVerify(word.slice(1)));
  });
}

const COMMAND_RULES = [
  {
    // git accepts any unique prefix of a long option, so --no-veri is --no-verify.
    test: (command) => /(^|\s)--no-veri(f|fy)?(?=\s|$)/i.test(command) || HOOKS_PATH_CHANGE.test(command) || skipsCommitHooks(command),
    reason: 'skips the git hooks that check secrets and docs. Fix what the hook reports instead.',
  },
  {
    // Unique prefixes count here too: --del is --delete, --mirr is --mirror, --force-w is --force-with-lease.
    test: (command) =>
      /\bgit\b[^;&|\n]*\bpush\b[^;&|\n]*\s(-f|-d|--force(-w[\w-]*)?|--de(l(e(te?)?)?)?|--mi(r(r(or?)?)?)?)(=\S*)?(?=\s|$)|\bgit\b[^;&|\n]*\bpush\b[^;&|\n]*\s[+:]\S/.test(command),
    reason: 'rewrites or deletes shared history. Ask the user to run it.',
  },
  {
    test: (command) => /(^|[\s'"=/<>])\.env(?!\.example)(\.[\w.-]+)?(?=$|[\s'";|&)<>])/.test(command),
    reason: 'touches .env, which holds local secrets. Read .env.example for the variable names, and ask the user for values.',
  },
];

function editedPaths(event) {
  const input = event.tool_input ?? {};
  return [input.file_path, input.notebook_path].filter((path) => typeof path === 'string');
}

function applyEdit(text, { old_string, new_string, replace_all } = {}) {
  if (typeof old_string !== 'string' || typeof new_string !== 'string') return text;
  if (old_string === '') return new_string + text;
  return replace_all ? text.split(old_string).join(new_string) : text.replace(old_string, () => new_string);
}

// The file as the edit would leave it, so a key split between an edit and the text already there is still seen.
function fileAfterEdit(event, path) {
  const input = event.tool_input ?? {};
  if (event.tool_name === 'Write') return String(input.content ?? '');
  const current = existsSync(path) ? readFileSync(path, 'utf8') : '';
  if (Array.isArray(input.edits)) return input.edits.reduce(applyEdit, current);
  return applyEdit(current, input);
}

function shellCommand(event) {
  return SHELL_TOOLS.has(event.tool_name) ? String(event.tool_input?.command ?? '') : '';
}

export function violations(event) {
  const found = [];
  for (const rawPath of editedPaths(event)) {
    const path = rawPath.replace(/\\/g, '/');
    const rule = FILE_RULES.find(({ test }) => test(path));
    if (rule) found.push(`Blocked edit of ${path}: it ${rule.reason}`);
    if (SKILL_FILE.test(path)) {
      const problems = escalationProblems(fileAfterEdit(event, rawPath));
      if (problems.length) found.push(`Blocked edit of ${path}: ${problems.join('; ')}`);
    }
  }
  const command = shellCommand(event);
  for (const { test, reason } of COMMAND_RULES) {
    if (test(command)) found.push(`Blocked command: it ${reason}`);
  }
  return found;
}

function main() {
  let event;
  try {
    event = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    console.error(
      'guard-tool-use: could not parse the hook input; blocking the call. Check that Claude Code is 2.1.326 or later, and tell the user.',
    );
    process.exit(BLOCKED);
  }
  const found = violations(event);
  if (found.length) {
    console.error(found.join('\n'));
    process.exit(BLOCKED);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
