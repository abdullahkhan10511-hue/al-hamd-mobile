import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';

// Fail fast when running local-DB E2E without an explicit temp DATA_DIR outside repo data/
if (process.env.E2E_LOCAL_DB === '1') {
  const dataDir = process.env.DATA_DIR?.trim();
  if (!dataDir) {
    throw new Error(
      '[playwright] DATA_DIR must be set to a temporary directory (never repo data/) when E2E_LOCAL_DB=1.'
    );
  }
  const repoDataDir = path.resolve(process.cwd(), 'data');
  const rel = path.relative(repoDataDir, path.resolve(dataDir));
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    throw new Error(
      `[playwright] DATA_DIR (${dataDir}) must not point inside repo data/. Use a temporary directory.`
    );
  }
}

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL,
    trace: 'on-first-retry',
    channel: 'chrome',
  },
  projects: [
    {
      name: 'desktop-1440',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'mobile-375',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 375, height: 812 },
      },
    },
  ],
});

