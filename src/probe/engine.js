const { acquirePage, releasePage } = require('./browser');
const { navigateAndWaitForContent, takeProbeScreenshot } = require('./capture');
const { analyzeImage } = require('./detector');
const { sharpAvailable } = require('../config');

async function probeWebsite(website) {
  const probedStart = Math.floor(Date.now() / 1000);
  const result = {
    website_id: website.id,
    status: 'error',
    http_status: null,
    response_time_ms: null,
    content_ready: 0,
    screenshot_path: null,
    thumbnail_path: null,
    error_message: null,
    probed_at: probedStart,
  };

  const t0 = Date.now();
  let page = null;

  try {
    const acquired = await acquirePage();
    page = acquired.page;

    // 导航并等待内容就绪
    const { contentReady, httpStatus } = await navigateAndWaitForContent(page, website.url);
    result.content_ready = contentReady ? 1 : 0;
    result.http_status = httpStatus || 0;

    // 截图
    try {
      const { fullPath, screenshotRelPath, thumbnailPath } = await takeProbeScreenshot(page, website);
      result.screenshot_path = screenshotRelPath;
      result.thumbnail_path = thumbnailPath;
      result.response_time_ms = Date.now() - t0;

      // 白屏检测
      if (sharpAvailable) {
        const analysis = await analyzeImage(fullPath);
        if (analysis.isLikelyBlank && !contentReady) {
          result.status = 'error';
          result.error_message = '页面白屏: 内容未渲染';
        } else {
          result.status = contentReady ? 'up' : 'down';
        }
      } else {
        result.status = contentReady ? 'up' : 'down';
      }
    } catch (screenshotErr) {
      result.status = 'error';
      result.error_message = `截图失败: ${screenshotErr.message}`;
      result.response_time_ms = Date.now() - t0;
    }
  } catch (err) {
    result.status = 'error';
    result.error_message = truncate(err.message, 500);
    result.response_time_ms = Date.now() - t0;

    // 浏览器级别的错误需要重启
    if (
      err.message.includes('Target closed') ||
      err.message.includes('Protocol error') ||
      err.message.includes('Session closed')
    ) {
      console.error(`[engine] 浏览器错误: ${err.message}, 将在下次探测前自动重启`);
    }
  } finally {
    if (page) await releasePage(page);
  }

  return result;
}

function truncate(msg, maxLen) {
  if (!msg) return '';
  return msg.length > maxLen ? msg.slice(0, maxLen) + '...' : msg;
}

module.exports = { probeWebsite };
