const path = require('node:path')
const { createRequire } = require('node:module')
const hostRoot =
  process.env.ZTOOLS_SOURCE_ROOT || path.resolve(__dirname, '../../ZTools')
const hostRequire = createRequire(path.join(hostRoot, 'package.json'))
const { defineConfig } = hostRequire('@playwright/test')

module.exports = defineConfig({
  testDir: __dirname,
  testMatch: '*.spec.cjs',
  outputDir: '../test-results/playwright',
  timeout: 90_000,
  workers: 1,
  reporter: [['list']],
  use: { trace: 'retain-on-failure' },
  webServer: {
    command:
      'pnpm --dir internal-plugins/setting exec vite --host 127.0.0.1 --port 15177 --strictPort',
    cwd: hostRoot,
    url: 'http://127.0.0.1:15177',
    reuseExistingServer: false,
    timeout: 120_000
  }
})
