import fs from 'node:fs';
import path from 'node:path';
import { buildBackendOnlyArchive } from '../lib/backend-bundle';

const rootDir = process.cwd();
const outDir = path.join(rootDir, 'dist');
const outFile = path.join(outDir, 'crosx-backend-azure.zip');

fs.mkdirSync(outDir, { recursive: true });
const bundle = buildBackendOnlyArchive(rootDir);
fs.writeFileSync(outFile, bundle.zipBuffer);

console.log(
  `✓ Exported backend-only Azure VM ZIP (${bundle.fileCount} files, ${bundle.includedRoutes} routes, ${(
    bundle.archiveSizeBytes / 1024
  ).toFixed(1)} KB) -> dist/crosx-backend-azure.zip`
);
