const { PORT } = require('./src/config');
const { initDatabase } = require('./src/database');
const { createApp } = require('./src/server/app');
const { startScheduler } = require('./src/probe/scheduler');
const { closeBrowser } = require('./src/probe/browser');

async function main() {
  console.log('[init] 初始化数据库...');
  initDatabase();

  const app = createApp();

  const server = app.listen(PORT, () => {
    console.log(`[ready] 网站探测服务已启动: http://localhost:${PORT}`);
  });

  console.log('[init] 启动定时调度器...');
  startScheduler();

  // 优雅退出
  const shutdown = async (signal) => {
    console.log(`[shutdown] 收到 ${signal}, 正在关闭...`);
    try {
      await closeBrowser();
    } catch {}
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
