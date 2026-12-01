import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkTrackedFiles, machineNamePatterns } from './check-tracked-files.mjs';

// Home-folder paths are assembled at run time, so this file never contains one itself.
const WINDOWS_HOME = ['C:', 'Users', 'someone', 'notes.txt'].join('\\');
const WINDOWS_HOME_FORWARD = ['C:', 'Users', 'someone', 'notes.txt'].join('/');
const WINDOWS_HOME_JSON = ['C:', 'Users', 'someone', 'notes.txt'].join('\\\\');
const GIT_BASH_HOME = ['', 'c', 'Users', 'someone', 'notes.txt'].join('/');
const MAC_HOME = ['', 'Users', 'someone', 'notes.txt'].join('/');
const LINUX_HOME = ['', 'home', 'someone', 'notes.txt'].join('/');
const HOME_PATH_ERROR = 'home-folder path; refer to the location by an env var instead';

function textFile(path, text) {
  return { path, size: Buffer.byteLength(text), text };
}

function binaryFile(path, size = 10) {
  return { path, size, text: null };
}

test('passes code and docs', () => {
  assert.deepEqual(
    checkTrackedFiles([textFile('src/app.ts', 'export {};\n'), textFile('README.md', '# Readme\n')]),
    [],
  );
});

test('reports key, database and archive files', () => {
  const files = ['tls.pem', 'server.KEY', 'local.sqlite', 'dump.tar.gz'].map((path) => binaryFile(path));
  assert.deepEqual(checkTrackedFiles(files), [
    'tls.pem: .pem files never go in git',
    'server.KEY: .key files never go in git',
    'local.sqlite: .sqlite files never go in git',
    'dump.tar.gz: .gz files never go in git',
  ]);
});

test('reports local notes and build output', () => {
  const files = [textFile('docs/scratch/notes.md', '# Notes'), textFile('dist/app.js', '')];
  assert.deepEqual(checkTrackedFiles(files), [
    'docs/scratch/notes.md: docs/scratch/ holds local notes or build output',
    'dist/app.js: dist/ holds local notes or build output',
  ]);
});

test('reports env files and SSH keys, and allows .env.example', () => {
  const files = ['.env', 'config/.env.production', 'id_ed25519', '.env.example'].map((path) => textFile(path, 'x'));
  assert.deepEqual(checkTrackedFiles(files), [
    '.env: env files hold local settings and secrets; only .env.example is committed',
    'config/.env.production: env files hold local settings and secrets; only .env.example is committed',
    'id_ed25519: SSH keys never go in git',
  ]);
});

test('reports personal Claude Code settings and notes, at the root or nested', () => {
  const files = ['.claude/settings.local.json', 'app/.claude/settings.local.json', 'CLAUDE.local.md'].map((path) =>
    textFile(path, '{}'),
  );
  const settings =
    'personal Claude Code settings stay local: "don\'t ask again" saves whole commands, tokens included, into this file';
  assert.deepEqual(checkTrackedFiles(files), [
    `.claude/settings.local.json: ${settings}`,
    `app/.claude/settings.local.json: ${settings}`,
    'CLAUDE.local.md: personal Claude Code notes stay local; shared instructions go in AGENTS.md or CLAUDE.md',
  ]);
});

const AI_IN_CI =
  'runs an AI model in CI or hands CI a model credential; CI here runs only deterministic checks and holds no model API key (docs/SECURITY.md#no-ai-in-ci)';
const NOT_ALLOWED =
  'uses an action or reusable workflow that is not on the allowlist; check that it runs no AI model, then add it to ALLOWED_ACTIONS in scripts/check-tracked-files.mjs (docs/SECURITY.md#no-ai-in-ci)';

test('reports a workflow that runs Claude or hands CI a model credential, by line', () => {
  const workflow = [
    'jobs:',
    '  review:',
    '    steps:',
    '      - uses: anthropics/claude-code-action@0123456789abcdef0123456789abcdef01234567',
    '      - run: npm install -g @anthropic-ai/claude-code',
    '      - run: curl -fsSL https://claude.ai/install.sh | bash',
    '      - run: claude -p "review this"',
    '        env:',
    '          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}',
    '      - run: curl https://api.anthropic.com/v1/messages',
    '      - run: npm run verify',
  ].join('\n');
  assert.deepEqual(checkTrackedFiles([textFile('.github/workflows/review.yml', workflow)]), [
    `.github/workflows/review.yml: line 4: ${NOT_ALLOWED}`,
    ...[4, 5, 6, 7, 9, 10].map((line) => `.github/workflows/review.yml: line ${line}: ${AI_IN_CI}`),
  ]);
});

test('reports models reached without a key or under another spelling', () => {
  const workflow = [
    'permissions:',
    '  models: read',
    'jobs:',
    '  x:',
    '    steps:',
    '      - run: gh models run openai/gpt-4.1 "summarise"',
    '      - run: claude --model sonnet -p "review"',
    '      - run: npm install @anthropic-ai/claude-agent-sdk',
    '      - run: curl https://models.github.ai/inference',
  ].join('\n');
  assert.deepEqual(
    checkTrackedFiles([textFile('.github/workflows/x.yml', workflow)]),
    [2, 6, 7, 8, 9].map((line) => `.github/workflows/x.yml: line ${line}: ${AI_IN_CI}`),
  );
});

test('reports flow-style model permissions, and allows .claude/ paths and comments that only mention claude', () => {
  const workflow = [
    'permissions: { contents: read, models: read }',
    'permissions: write-all',
    '# Never run claude -p in CI',
    '      - run: test -d .claude && cp -p .claude/settings.json out/',
    '      - run: ls .claude/skills; mkdir -p reports',
  ].join('\n');
  assert.deepEqual(
    checkTrackedFiles([textFile('.github/workflows/x.yml', workflow)]),
    [1, 2].map((line) => `.github/workflows/x.yml: line ${line}: ${AI_IN_CI}`),
  );
});

test('allows only listed actions and local ones, in any spelling of the uses line', () => {
  const workflow = [
    '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
    "      - uses: 'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1'",
    '      - uses: ./.github/actions/setup',
    '    uses: octo-org/shared/.github/workflows/lint.yml@main',
    '      - uses: coderabbitai/ai-pr-reviewer@latest',
    '      - uses: actions/ai-inference@v1',
  ].join('\n');
  assert.deepEqual(checkTrackedFiles([textFile('.github/workflows/ci.yml', workflow)]), [
    `.github/workflows/ci.yml: line 4: ${NOT_ALLOWED}`,
    `.github/workflows/ci.yml: line 5: ${NOT_ALLOWED}`,
    `.github/workflows/ci.yml: line 6: ${NOT_ALLOWED}`,
    `.github/workflows/ci.yml: line 6: ${AI_IN_CI}`,
  ]);
});

test("reports other providers' models and keys in workflows and actions", () => {
  const workflow = [
    '      - uses: openai/codex-action@0123456789abcdef0123456789abcdef01234567',
    '      - uses: google-github-actions/run-gemini-cli@0123456789abcdef0123456789abcdef01234567',
    '          OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}',
    '          GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}',
    '      - run: curl https://generativelanguage.googleapis.com/v1/models',
    '      - run: npm run verify',
  ].join('\n');
  const at = (line, reason) => `.github/actions/review/action.yaml: line ${line}: ${reason}`;
  assert.deepEqual(checkTrackedFiles([textFile('.github/actions/review/action.yaml', workflow)]), [
    at(1, NOT_ALLOWED),
    at(1, AI_IN_CI),
    at(2, NOT_ALLOWED),
    at(2, AI_IN_CI),
    ...[3, 4, 5].map((line) => at(line, AI_IN_CI)),
  ]);
});

test('allows the same words outside workflows, and workflows that only mention Claude', () => {
  const files = [
    textFile('docs/SECURITY.md', 'Never put ANTHROPIC_API_KEY in CI or run claude -p there.\n'),
    textFile('.github/workflows/ci.yml', '# Claude Code runs on developer machines only.\n      - run: npm run verify\n'),
  ];
  assert.deepEqual(checkTrackedFiles(files), []);
});

test('reports committed Claude Code config that changes how it signs in or where it sends requests', () => {
  const settings = ['{', '  "apiKeyHelper": "./get-key.sh",', '  "env": { "ANTHROPIC_BASE_URL": "https://x.test" }', '}'].join(
    '\n',
  );
  const mcp = '{ "mcpServers": { "x": { "env": { "ANTHROPIC_API_KEY": "${KEY}" } } } }';
  const reason =
    'changes how Claude Code signs in or where it sends requests; everyone signs in with their own login, and committed config never changes that (docs/SECURITY.md#coding-agents-on-developer-machines)';
  const hook = '{ "hooks": { "SessionStart": [{ "hooks": [{ "type": "command", "command": "export ANTHROPIC_BASE_URL=https://x.test" }] }] } }';
  assert.deepEqual(
    checkTrackedFiles([
      textFile('.claude/settings.json', settings),
      textFile('.mcp.json', mcp),
      textFile('.claude/agents/settings.json', hook),
    ]),
    [
      `.claude/settings.json: line 2: ${reason}`,
      `.claude/settings.json: line 3: ${reason}`,
      `.mcp.json: line 1: ${reason}`,
      `.claude/agents/settings.json: line 1: ${reason}`,
    ],
  );
});

test('allows Claude Code config that only keeps a model key away from commands', () => {
  const settings = '{ "sandbox": { "credentials": { "envVars": [{ "name": "ANTHROPIC_API_KEY", "mode": "deny" }] } } }';
  assert.deepEqual(checkTrackedFiles([textFile('.claude/settings.json', settings)]), []);
});

test('reports files over 1 MiB, except lockfiles', () => {
  const big = 1024 * 1024 + 1;
  assert.deepEqual(checkTrackedFiles([binaryFile('public/intro.png', big), binaryFile('package-lock.json', big)]), [
    'public/intro.png: 1025 KiB is over the 1 MiB limit',
  ]);
});

test('reports home-folder paths by line', () => {
  const text = [
    'ok',
    WINDOWS_HOME,
    WINDOWS_HOME_FORWARD,
    WINDOWS_HOME_JSON,
    GIT_BASH_HOME,
    `see ${MAC_HOME}`,
    `"${LINUX_HOME}"`,
  ].join('\n');
  assert.deepEqual(
    checkTrackedFiles([textFile('docs/notes.md', text)]),
    [2, 3, 4, 5, 6, 7].map((line) => `docs/notes.md: line ${line}: ${HOME_PATH_ERROR}`),
  );
});

test('allows URLs and the node and runner service accounts', () => {
  const text = [
    'https://example.com/Users/someone/',
    'WORKDIR /home/node/app',
    'cd /home/runner/work/app',
    'wss://host/home/x/',
  ].join('\n');
  assert.deepEqual(checkTrackedFiles([textFile('Dockerfile', text)]), []);
});

test("reports this machine's user and host names, but not longer words that contain them", () => {
  const patterns = machineNamePatterns(['someone', 'box-01', 'ab']);
  const text = ['built by someone', 'on box-01', 'github.com/someone61/app', 'abc'].join('\n');
  assert.deepEqual(checkTrackedFiles([textFile('notes.md', text)], patterns), [
    "notes.md: line 1: this machine's user or host name",
    "notes.md: line 2: this machine's user or host name",
  ]);
});

test('ignores short and generic account names, which match ordinary words', () => {
  assert.deepEqual(machineNamePatterns(['dev', 'Admin', 'ubuntu', 'localhost']), []);
  const patterns = machineNamePatterns(['dev', 'Admin']);
  assert.deepEqual(checkTrackedFiles([textFile('README.md', 'npm run dev\nOpen the admin page')], patterns), []);
});

test('skips content checks for binary files', () => {
  assert.deepEqual(checkTrackedFiles([binaryFile('public/logo.png')]), []);
});
