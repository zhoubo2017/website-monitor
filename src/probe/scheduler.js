const cron = require('node-cron');
const { PROBE_CONCURRENCY } = require('../config');
const {
  getWebsitesDueForProbe, insertResult, cleanupOldResults, updateNextProbeAt,
} = require('../database');
const { probeWebsite } = require('./engine');

let cronJob = null;

async function runWithConcurrency(tasks, concurrency) {
  const results = [];
  const executing = new Set();

  for (const task of tasks) {
    const p = task().then((result) => {
      executing.delete(p);
      results.push(result);
    });
    executing.add(p);

    if (executing.size >= concurrency) {
      await Promise.race(executing);
    }
  }

  await Promise.all(executing);
  return results;
}

async function runScheduledProbes() {
  const websites = getWebsitesDueForProbe();
  if (websites.length === 0) return;

  console.log(`[scheduler] 开始探测 ${websites.length} 个网站 (并发=${PROBE_CONCURRENCY})`);

  const probeStartTime = Math.floor(Date.now() / 1000);

  const tasks = websites.map((w) => async () => {
    const result = await probeWebsite(w);

    try {
      insertResult(result);
      cleanupOldResults(w.id);
      updateNextProbeAt(w.id, probeStartTime);
    } catch (dbErr) {
      console.error(`[scheduler] 数据库写入失败 (website ${w.id}): ${dbErr.message}`);
    }

    console.log(`[scheduler] ${w.name} (${w.url}): ${result.status} | ${result.response_time_ms ?? 'N/A'}ms`);
    return result;
  });

  const results = await runWithConcurrency(tasks, PROBE_CONCURRENCY);

  const upCount = results.filter(r => r.status === 'up').length;
  const downCount = results.filter(r => r.status === 'down').length;
  const errCount = results.filter(r => r.status === 'error').length;
  console.log(`[scheduler] 本轮完成: up=${upCount} down=${downCount} error=${errCount}`);
}

function startScheduler() {
  // 启动时立即运行一次(延迟5秒等服务器就绪)
  setTimeout(() => {
    runScheduledProbes().catch(err => console.error('[scheduler] 首次探测失败:', err.message));
  }, 5000);

  // 每分钟检查一次
  cronJob = cron.schedule('* * * * *', () => {
    runScheduledProbes().catch(err => console.error('[scheduler] 调度错误:', err.message));
  });

  console.log('[scheduler] 调度器已启动 (每分钟检查)');
}

function stopScheduler() {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
  }
}

async function triggerProbe(websiteId) {
  const { getWebsite, insertResult, cleanupOldResults, updateNextProbeAt } = require('../database');
  const site = getWebsite(websiteId);
  if (!site) throw new Error(`Website ${websiteId} not found`);

  const now = Math.floor(Date.now() / 1000);
  const result = await probeWebsite(site);

  insertResult(result);
  cleanupOldResults(site.id);
  updateNextProbeAt(site.id, now);

  return result;
}

async function triggerAllProbes() {
  const { getWebsites } = require('../database');
  const sites = getWebsites(true);
  const now = Math.floor(Date.now() / 1000);

  const tasks = sites.map((w) => async () => {
    const result = await probeWebsite(w);
    try {
      insertResult(result);
      cleanupOldResults(w.id);
      updateNextProbeAt(w.id, now);
    } catch (dbErr) {
      console.error(`[scheduler] DB写入失败: ${dbErr.message}`);
    }
    return result;
  });

  // 批量探测使用全部并发能力, 不等待全部完成
  runWithConcurrency(tasks, PROBE_CONCURRENCY).then((results) => {
    const up = results.filter(r => r.status === 'up').length;
    const down = results.filter(r => r.status === 'down').length;
    const err = results.filter(r => r.status === 'error').length;
    console.log(`[scheduler] 批量探测完成: up=${up} down=${down} error=${err}`);
  });

  return { triggered: sites.length };
}

module.exports = { startScheduler, stopScheduler, triggerProbe, triggerAllProbes, runWithConcurrency };
