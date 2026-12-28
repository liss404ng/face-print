/* Shared headless-browser loader for the optional E2E tools.
 * Requires the devDependency `puppeteer-core` (run `npm install`) and a local
 * Chrome / Chromium / Edge. Override the browser path with CHROME_PATH.
 */
const fs = require('fs');
const path = require('path');

function loadPuppeteer() {
  try {
    return require('puppeteer-core');
  } catch (err) {
    throw new Error('puppeteer-core is missing. Run `npm install` in the repository root before running the browser tests.');
  }
}

const candidates = [
  process.env.CHROME_PATH,
  process.platform === 'win32' && process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
  process.platform === 'win32' && process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Google/Chrome/Application/chrome.exe'),
  process.platform === 'win32' && process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  process.platform === 'win32' && process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Microsoft/Edge/Application/msedge.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

const chromePath = candidates.find((candidate) => fs.existsSync(candidate));
if (!chromePath) {
  throw new Error('Chrome or Chromium was not found. Set CHROME_PATH to a Chrome / Chromium / Edge executable.');
}

module.exports = { puppeteer: loadPuppeteer(), chromePath };
