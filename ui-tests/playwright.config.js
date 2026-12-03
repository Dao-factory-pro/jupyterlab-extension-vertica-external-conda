/**
 * Configuration for Playwright using default from @jupyterlab/galata
 */
const baseConfig = require('@jupyterlab/galata/lib/playwright-config');
const { galata } = require('@jupyterlab/galata');

// Optionnel : chemin d'un Chromium déjà installé (environnements sans accès
// au téléchargement de Playwright), ex. PW_CHROMIUM_PATH=/opt/pw-browsers/chromium
const executablePath = process.env.PW_CHROMIUM_PATH;

module.exports = {
  ...baseConfig,
  use: {
    ...baseConfig.use,
    // Les tests lisent les libelles francais ; « language: en » est teste dans i18n.spec.ts.
    mockSettings: {
      ...galata.DEFAULT_SETTINGS,
      'jupyterlab-vertica-explorer:plugin': { language: 'fr' }
    },
    ...(executablePath
      ? { launchOptions: { executablePath, args: ['--no-sandbox'] } }
      : {})
  },
  webServer: {
    command: 'jlpm start',
    url: 'http://localhost:8888/lab',
    timeout: 120 * 1000,
    reuseExistingServer: !process.env.CI
  }
};
