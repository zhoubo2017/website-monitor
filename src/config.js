const path = require('path');

// 检测 sharp 是否可用(Windows 上可能安装失败)
let sharpAvailable = true;
try {
  require.resolve('sharp');
} catch {
  sharpAvailable = false;
}

const PORT = 3000;
const DB_PATH = path.resolve(__dirname, '..', 'data', 'monitor.db');
const SCREENSHOTS_DIR = path.resolve(__dirname, '..', 'data', 'screenshots');
const PUBLIC_DIR = path.resolve(__dirname, 'public');

const VIEWPORT = { width: 1280, height: 720 };
const DEVICE_SCALE_FACTOR = 1;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const PROBE_TIMEOUT_NAVIGATION = 30000;
const PROBE_TIMEOUT_CONTENT = 20000;
const PROBE_CONCURRENCY = 3;
const BROWSER_RESTART_INTERVAL = 50;
const THUMB_WIDTH = 200;
const DEFAULT_PROBE_INTERVAL = 300;
const MAX_RESULTS_PER_SITE = 1000;

module.exports = {
  sharpAvailable,
  PORT,
  DB_PATH,
  SCREENSHOTS_DIR,
  PUBLIC_DIR,
  VIEWPORT,
  DEVICE_SCALE_FACTOR,
  USER_AGENT,
  PROBE_TIMEOUT_NAVIGATION,
  PROBE_TIMEOUT_CONTENT,
  PROBE_CONCURRENCY,
  BROWSER_RESTART_INTERVAL,
  THUMB_WIDTH,
  DEFAULT_PROBE_INTERVAL,
  MAX_RESULTS_PER_SITE,
};
