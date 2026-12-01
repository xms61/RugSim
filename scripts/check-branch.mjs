#!/usr/bin/env node
// Refuses a commit on main: work goes on a branch and reaches main through a pull request. A new repository's
// first commit is the exception, and so is a commit with no branch checked out (a rebase in progress). The
// pre-commit hook runs it; `npm run verify` doesn't, because CI runs verify on main after each merge.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROTECTED = 'main';

export function branchProblem({ branch, hasCommits }) {
  if (branch !== PROTECTED || !hasCommits) return null;
  return `commits go on a branch, not ${PROTECTED}: run git switch -c <type>/<short-name>, then commit again (AGENTS.md boundaries)`;
}

function gitSucceeds(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function main() {
  const branch = gitSucceeds(['symbolic-ref', '--short', '-q', 'HEAD']) ?? '';
  const hasCommits = gitSucceeds(['rev-parse', '-q', '--verify', 'HEAD']) !== null;
  const problem = branchProblem({ branch, hasCommits });
  if (problem) {
    console.error(`error: ${problem}`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
