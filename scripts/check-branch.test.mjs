import assert from 'node:assert/strict';
import { test } from 'node:test';
import { branchProblem } from './check-branch.mjs';

test('refuses a commit on main once the repository has a first commit', () => {
  assert.equal(
    branchProblem({ branch: 'main', hasCommits: true }),
    'commits go on a branch, not main: run git switch -c <type>/<short-name>, then commit again (AGENTS.md boundaries)',
  );
});

test("allows a new repository's first commit on main, and every other branch", () => {
  assert.equal(branchProblem({ branch: 'main', hasCommits: false }), null);
  assert.equal(branchProblem({ branch: 'feat/login', hasCommits: true }), null);
  assert.equal(branchProblem({ branch: 'mainline', hasCommits: true }), null);
});

test('allows commits with no branch checked out, such as during a rebase', () => {
  assert.equal(branchProblem({ branch: '', hasCommits: true }), null);
});
