const express = require('express');
const path = require('path');
const { PUBLIC_DIR } = require('../config');
const websitesRouter = require('./routes/websites');
const probesRouter = require('./routes/probes');
const dashboardRouter = require('./routes/dashboard');
const screenshotsRouter = require('./routes/screenshots');

function createApp() {
  const app = express();
  app.use(express.json());

  // 静态文件 — 前端 SPA
  app.use(express.static(PUBLIC_DIR));

  // API 路由
  app.use('/api', websitesRouter);
  app.use('/api', probesRouter);
  app.use('/api', dashboardRouter);
  app.use('/', screenshotsRouter);

  // 统一错误处理
  app.use((err, req, res, _next) => {
    console.error('[server] 未捕获错误:', err);
    res.status(500).json({ error: 'Internal server error', message: err.message });
  });

  return app;
}

module.exports = { createApp };
