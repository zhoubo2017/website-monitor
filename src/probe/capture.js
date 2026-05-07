const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const {
  SCREENSHOTS_DIR, VIEWPORT, PROBE_TIMEOUT_NAVIGATION, PROBE_TIMEOUT_CONTENT, THUMB_WIDTH,
} = require('../config');

// --- 通用 overlay 移除 (从 x-screenshot-plugin 直接复用) ---

async function removeAuthOverlays(page) {
  await page.evaluate(() => {
    const keywords = [
      'sign up', 'sign in', 'log in',
      'join x today', 'create your account',
    ];

    const isMatch = (text) => {
      const t = (text || '').toLowerCase();
      return keywords.some((k) => t.includes(k));
    };

    const modalSelectors = [
      '[aria-modal="true"]', '[role="dialog"]',
      '[data-testid*="modal"]', '[data-testid*="sheetDialog"]',
    ];

    for (const sel of modalSelectors) {
      for (const el of document.querySelectorAll(sel)) {
        if (isMatch(el.innerText || '')) el.remove();
      }
    }

    const candidates = document.querySelectorAll('div,section,aside,article,dialog');
    for (const el of candidates) {
      const text = el.innerText || '';
      if (!isMatch(text)) continue;
      const style = window.getComputedStyle(el);
      const isFixed = style.position === 'fixed' || style.position === 'sticky';
      if (isFixed || el.getAttribute('role') === 'dialog' || el.getAttribute('aria-modal') === 'true') {
        el.remove();
      }
    }
  });
}

// --- 图像后处理 (从 x-screenshot-plugin 直接复用) ---

async function stripTopChromeInImage(imagePath) {
  const meta = await sharp(imagePath).metadata();
  const width = meta.width || 0;
  const height = meta.height || 0;
  if (width < 200 || height < 300) return;

  const topOffset = Math.min(32, Math.max(12, Math.round(height * 0.006)));
  if (topOffset >= height - 40) return;

  const tempPath = imagePath.replace(/\.png$/i, '_tmp.png');
  await sharp(imagePath)
    .extract({ left: 0, top: topOffset, width, height: height - topOffset })
    .png({ compressionLevel: 9 })
    .toFile(tempPath);
  await sharp(tempPath).toFile(imagePath);
  if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
}

async function tightenSideMargins(imagePath) {
  const { data, info } = await sharp(imagePath)
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });

  const width = info.width || 0;
  const height = info.height || 0;
  const channels = info.channels || 3;
  if (width < 300 || height < 300) return;

  const sampleX = Math.min(8, width - 1);
  const sampleY = Math.min(8, height - 1);
  const sampleIdx = (sampleY * width + sampleX) * channels;
  const bgR = data[sampleIdx], bgG = data[sampleIdx + 1], bgB = data[sampleIdx + 2];

  const diff = (idx) =>
    Math.abs(data[idx] - bgR) + Math.abs(data[idx + 1] - bgG) + Math.abs(data[idx + 2] - bgB);

  const stepY = 2;
  const contentThreshold = 45;
  const ratioThreshold = 0.025;

  const columnHasContent = (x) => {
    let hit = 0, samples = 0;
    for (let y = 0; y < height; y += stepY) {
      if (diff((y * width + x) * channels) > contentThreshold) hit += 1;
      samples += 1;
    }
    return samples > 0 && hit / samples > ratioThreshold;
  };

  let left = 0;
  for (let x = 0; x < width; x += 1) {
    if (columnHasContent(x)) { left = x; break; }
  }

  let right = width - 1;
  for (let x = width - 1; x >= 0; x -= 1) {
    if (columnHasContent(x)) { right = x; break; }
  }

  if (right <= left) return;

  const pad = 30;
  const cropLeft = Math.max(0, left - pad);
  const cropRight = Math.min(width - 1, right + pad);
  const cropWidth = cropRight - cropLeft + 1;
  if (cropWidth < Math.round(width * 0.55)) return;

  const tempPath = imagePath.replace(/\.png$/i, '_htrim.png');
  await sharp(imagePath)
    .extract({ left: cropLeft, top: 0, width: cropWidth, height })
    .png({ compressionLevel: 9 })
    .toFile(tempPath);
  await sharp(tempPath).toFile(imagePath);
  if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
}

// --- 泛化的内容就绪检测 ---

async function waitForContentReady(page, timeout = PROBE_TIMEOUT_CONTENT) {
  const started = Date.now();

  while (Date.now() - started < timeout) {
    try {
      await page.waitForFunction(() => {
        const text = (document.body && document.body.innerText ? document.body.innerText : '').trim();

        const loadingNodes = Array.from(
          document.querySelectorAll(
            '[role="progressbar"], [aria-label*="Loading" i], [data-testid*="spinner" i], svg[aria-label*="Loading" i]'
          )
        );
        const hasBlockingLoading = loadingNodes.some((el) => {
          const r = el.getBoundingClientRect();
          if (r.bottom <= 0 || r.top >= window.innerHeight) return false;
          return r.width >= 20 && r.height >= 20;
        });

        return text.length > 100 && !hasBlockingLoading;
      }, { timeout: 5000 });

      await page.waitForTimeout(600);
      return true;
    } catch (_) {
      // 滚动触发懒加载，然后重试
      await removeAuthOverlays(page);
      await page.evaluate(() => {
        const nextY = Math.min(window.scrollY + 480, Math.max(0, document.body.scrollHeight - window.innerHeight));
        window.scrollTo({ top: nextY, behavior: 'auto' });
      });
      await page.waitForTimeout(700);
      await page.evaluate(() => {
        const prevY = Math.max(0, window.scrollY - 360);
        window.scrollTo({ top: prevY, behavior: 'auto' });
      });
      await page.waitForTimeout(500);
    }
  }

  return false;
}

async function navigateAndWaitForContent(page, url) {
  let httpStatus = 0;

  // 监听主响应获取 HTTP 状态码
  page.once('response', (response) => {
    if (response.url() === url || response.url().replace(/\/$/, '') === url.replace(/\/$/, '')) {
      httpStatus = response.status();
    }
  });

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: PROBE_TIMEOUT_NAVIGATION });
  await page.waitForTimeout(1500);
  await removeAuthOverlays(page);

  const contentReady = await waitForContentReady(page);

  // 尝试 network idle (软超时, 不阻塞)
  try {
    await page.waitForNetworkIdle({ idleTime: 800, timeout: 5000 });
  } catch {}

  // 额外等待确保渲染充分
  await page.waitForTimeout(500);

  return { contentReady, httpStatus };
}

// --- 截图 ---

async function takeProbeScreenshot(page, website) {
  const now = new Date();
  const dateDir = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const dir = path.join(SCREENSHOTS_DIR, dateDir);
  fs.mkdirSync(dir, { recursive: true });

  const timestamp = Math.floor(Date.now() / 1000);
  const fileName = `${website.id}_${timestamp}.png`;
  const fullPath = path.join(dir, fileName);

  await page.screenshot({ path: fullPath, fullPage: true });

  // 后处理
  await stripTopChromeInImage(fullPath);
  await tightenSideMargins(fullPath);

  // 缩略图
  let thumbnailPath = null;
  const thumbName = `${website.id}_${timestamp}_thumb.png`;
  const thumbFullPath = path.join(dir, thumbName);
  try {
    await sharp(fullPath)
      .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
      .png({ quality: 70 })
      .toFile(thumbFullPath);
    thumbnailPath = `screenshots/${dateDir}/${thumbName}`;
  } catch (err) {
    console.error(`[capture] 缩略图生成失败: ${err.message}`);
  }

  return {
    fullPath,
    screenshotRelPath: `screenshots/${dateDir}/${fileName}`,
    thumbnailPath,
  };
}

module.exports = {
  removeAuthOverlays,
  navigateAndWaitForContent,
  takeProbeScreenshot,
  stripTopChromeInImage,
  tightenSideMargins,
};
