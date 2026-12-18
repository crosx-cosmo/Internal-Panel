import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT_DIR = process.cwd();
const STANDALONE_SERVER = path.join(ROOT_DIR, '.next', 'standalone', 'server.js');
const STANDALONE_NEXT_SERVER = path.join(
  ROOT_DIR,
  '.next',
  'standalone',
  'node_modules',
  'next',
  'dist',
  'server',
  'next-server.js'
);
const STANDALONE_CODE_FRAME = path.join(
  ROOT_DIR,
  '.next',
  'standalone',
  'node_modules',
  'next',
  'dist',
  'compiled',
  'babel',
  'code-frame.js'
);
const STATIC_DIR = path.join(ROOT_DIR, '.next', 'static');
const BUILD_ID_FILE = path.join(ROOT_DIR, '.next', 'BUILD_ID');
const SOURCE_HASH_FILE = path.join(ROOT_DIR, '.next', 'SOURCE_HASH');

const IGNORED_DIRS = new Set([
  '.next',
  '.next-dev',
  '.playwright-cli',
  'aistudio',
  'node_modules',
  '.git',
  'coverage',
  '.aistudio',
  'scripts',
  'dist',
]);

// Files touched automatically by `next dev`, TypeScript language server, or ESLint
// that do not alter compiled production output.
const IGNORED_FILES = new Set([
  'next-env.d.ts',
  'tsconfig.json',
  'tsconfig.tsbuildinfo',
  '.eslintcache',
  '.DS_Store',
  '.dev.pid',
  '.env.example',
  'DEPLOY.md',
  'crosx_supabase_setup.sql',
]);

function shouldIgnoreEntry(name) {
  if (IGNORED_DIRS.has(name) || IGNORED_FILES.has(name)) return true;
  if (
    name.endsWith('.log') ||
    name.endsWith('.tsbuildinfo') ||
    name.endsWith('.test.ts')
  ) {
    return true;
  }
  return false;
}

function collectSourceFiles(dir, relativePrefix = '', results = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    if (shouldIgnoreEntry(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    const relPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;
    try {
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        collectSourceFiles(fullPath, relPath, results);
      } else if (stat.isFile()) {
        results.push({ fullPath, relPath, mtimeMs: stat.mtimeMs });
      }
    } catch {
      // Ignore transient files
    }
  }
  return results;
}

function computeWorkspaceSourceHash(files) {
  const hash = crypto.createHash('sha256');
  for (const file of files) {
    try {
      const content = fs.readFileSync(file.fullPath);
      hash.update(file.relPath);
      hash.update('\0');
      hash.update(content);
      hash.update('\0');
    } catch {
      // Ignore transient read errors
    }
  }
  return hash.digest('hex');
}

function hasValidStandaloneArtifacts() {
  try {
    if (!fs.existsSync(BUILD_ID_FILE)) return false;
    if (!fs.existsSync(STANDALONE_SERVER)) return false;
    if (!fs.existsSync(STANDALONE_NEXT_SERVER)) return false;
    if (!fs.existsSync(STANDALONE_CODE_FRAME)) return false;
    if (!fs.existsSync(STATIC_DIR)) return false;
    const staticEntries = fs.readdirSync(STATIC_DIR);
    return staticEntries.length > 0;
  } catch {
    return false;
  }
}

function writeSourceHash(hashValue) {
  try {
    fs.writeFileSync(SOURCE_HASH_FILE, hashValue, 'utf8');
    const now = new Date();
    if (fs.existsSync(STANDALONE_SERVER)) {
      fs.utimesSync(STANDALONE_SERVER, now, now);
    }
    if (fs.existsSync(BUILD_ID_FILE)) {
      fs.utimesSync(BUILD_ID_FILE, now, now);
    }
  } catch {
    // Ignore write/utimes errors
  }
}

function runNextBuild(currentHash) {
  const nextBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'next');
  const result = spawnSync(nextBin, ['build'], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }

  if (currentHash) {
    writeSourceHash(currentHash);
  }
}

// On Vercel, always execute a direct `next build` with zero local caching
if (process.env.VERCEL) {
  runNextBuild('');
  process.exit(0);
}

const sourceFiles = collectSourceFiles(ROOT_DIR);
const currentSourceHash = computeWorkspaceSourceHash(sourceFiles);

if (process.argv.includes('--update-hash-only') && hasValidStandaloneArtifacts()) {
  writeSourceHash(currentSourceHash);
  const buildId = fs.readFileSync(BUILD_ID_FILE, 'utf8').trim();
  console.log(
    `✓ Stamped workspace source hash (${currentSourceHash.slice(0, 12)}) for standalone build (${buildId}).`
  );
  process.exit(0);
}

if (process.env.FORCE_NEXT_BUILD === '1' || !hasValidStandaloneArtifacts()) {
  runNextBuild(currentSourceHash);
  process.exit(0);
}

let savedHash = '';
try {
  if (fs.existsSync(SOURCE_HASH_FILE)) {
    savedHash = fs.readFileSync(SOURCE_HASH_FILE, 'utf8').trim();
  }
} catch {
  savedHash = '';
}

if (savedHash && savedHash === currentSourceHash) {
  const buildId = fs.readFileSync(BUILD_ID_FILE, 'utf8').trim();
  console.log(
    `✓ Production standalone build (${buildId}) matches workspace source hash (${currentSourceHash.slice(0, 12)}).`
  );
  process.exit(0);
}

const artifactMtimeMs = Math.min(
  fs.statSync(STANDALONE_SERVER).mtimeMs,
  fs.statSync(BUILD_ID_FILE).mtimeMs
);
const latestSourceMtimeMs = sourceFiles.reduce(
  (max, file) => (file.mtimeMs > max ? file.mtimeMs : max),
  0
);

if (!savedHash && latestSourceMtimeMs <= artifactMtimeMs) {
  writeSourceHash(currentSourceHash);
  const buildId = fs.readFileSync(BUILD_ID_FILE, 'utf8').trim();
  console.log(
    `✓ Production standalone build (${buildId}) is up to date; stamped source hash (${currentSourceHash.slice(0, 12)}).`
  );
  process.exit(0);
}

runNextBuild(currentSourceHash);
