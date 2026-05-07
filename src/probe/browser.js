const puppeteer = require('puppeteer');
const {
  VIEWPORT, DEVICE_SCALE_FACTOR, USER_AGENT, BROWSER_RESTART_INTERVAL,
} = require('../config');

let browser = null;
let probeCountSinceRestart = 0;
let restartPending = false;
let restartPromise = null;
let closeRequested = false;

async function acquirePage() {
  if (closeRequested) {
    throw new Error('Browser is shutting down');
  }

  // 等待进行中的重启完成
  if (restartPromise) {
    await restartPromise;
  }

  // 懒启动: 第一次 acquirePage 时才 launch browser
  if (!browser) {
    browser = await puppeteer.launch({
      headless: 'new',
      defaultViewport: null,
      ignoreHTTPSErrors: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
      ],
    });
    probeCountSinceRestart = 0;
    console.log('[browser] Chromium 已启动');
  }

  // 检查是否需要重启
  if (probeCountSinceRestart >= BROWSER_RESTART_INTERVAL && !restartPending) {
    console.log('[browser] 达到探测次数上限, 触发浏览器重启...');
    // 注意: 不在 acquirePage 内部做重启, 而是在 releasePage 中触发
  }

  const page = await browser.newPage();
  await page.setUserAgent(USER_AGENT);
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' });
  await page.setViewport({ ...VIEWPORT, deviceScaleFactor: DEVICE_SCALE_FACTOR });

  return { browser, page };
}

async function releasePage(page) {
  try {
    await page.close();
  } catch {
    // page 可能已经被关闭
  }

  probeCountSinceRestart++;

  // 达到阈值后触发重启
  if (probeCountSinceRestart >= BROWSER_RESTART_INTERVAL && !restartPending && !closeRequested) {
    restartPending = true;
    restartPromise = doRestart();
    restartPromise.finally(() => {
      restartPending = false;
      restartPromise = null;
    });
  }
}

async function doRestart() {
  console.log('[browser] 正在重启浏览器...');
  if (browser) {
    try { await browser.close(); } catch {}
    browser = null;
  }
  probeCountSinceRestart = 0;

  if (!closeRequested) {
    browser = await puppeteer.launch({
      headless: 'new',
      defaultViewport: null,
      ignoreHTTPSErrors: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
      ],
    });
    console.log('[browser] 浏览器已重启');
  }
}

async function closeBrowser() {
  closeRequested = true;
  if (restartPromise) await restartPromise;
  if (browser) {
    console.log('[browser] 正在关闭浏览器...');
    await browser.close();
    browser = null;
  }
}

module.exports = { acquirePage, releasePage, closeBrowser };
