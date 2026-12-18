import fs from 'node:fs';
import path from 'node:path';

/**
 * Loads .env and .env.local from the standalone backend root without
 * overwriting environment variables already injected by PM2/systemd/OS.
 */
export function loadBackendEnvFiles(rootDir: string = process.cwd()): void {
  const envFiles = ['.env', '.env.local'];

  for (const fileName of envFiles) {
    const fullPath = path.join(rootDir, fileName);
    if (!fs.existsSync(fullPath)) continue;

    let rawContent = '';
    try {
      rawContent = fs.readFileSync(fullPath, 'utf8');
    } catch {
      continue;
    }

    const lines = rawContent.split(/\r?\n/);
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const withoutExport = trimmed.startsWith('export ')
        ? trimmed.slice(7).trim()
        : trimmed;
      const eqIdx = withoutExport.indexOf('=');
      if (eqIdx <= 0) continue;

      const key = withoutExport.slice(0, eqIdx).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      if (process.env[key] !== undefined && process.env[key] !== '') continue;

      let value = withoutExport.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
        (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
      ) {
        value = value.slice(1, -1);
      } else {
        const inlineCommentIdx = value.indexOf(' #');
        if (inlineCommentIdx !== -1) {
          value = value.slice(0, inlineCommentIdx).trim();
        }
      }

      process.env[key] = value.replace(/\\n/g, '\n');
    }
  }
}
