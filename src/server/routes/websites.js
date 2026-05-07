const { Router } = require('express');
const {
  getWebsites, getWebsite, addWebsite, updateWebsite, deleteWebsite, getResults, getResultsCount,
} = require('../../database');
const { DEFAULT_PROBE_INTERVAL } = require('../../config');

const router = Router();

// 列表
router.get('/websites', (req, res) => {
  const activeOnly = req.query.active === '1';
  const list = getWebsites(activeOnly);
  res.json(list);
});

// 单个网站
router.get('/websites/:id', (req, res) => {
  const site = getWebsite(Number(req.params.id));
  if (!site) return res.status(404).json({ error: 'Website not found' });
  res.json(site);
});

// 添加
router.post('/websites', (req, res) => {
  const { name, url, interval } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'name 不能为空' });
  }

  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return res.status(400).json({ error: 'url 必须以 http:// 或 https:// 开头' });
    }
  } catch {
    return res.status(400).json({ error: 'url 格式不合法' });
  }

  const site = addWebsite({
    name: name.trim(),
    url: url.trim(),
    interval: interval ?? DEFAULT_PROBE_INTERVAL,
  });

  res.status(201).json(site);
});

// 修改
router.put('/websites/:id', (req, res) => {
  const { name, url, interval, is_active } = req.body;

  if (url) {
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        return res.status(400).json({ error: 'url 必须以 http:// 或 https:// 开头' });
      }
    } catch {
      return res.status(400).json({ error: 'url 格式不合法' });
    }
  }

  const updated = updateWebsite(Number(req.params.id), {
    name: name?.trim(),
    url: url?.trim(),
    interval,
    is_active,
  });

  if (!updated) return res.status(404).json({ error: 'Website not found' });
  res.json(updated);
});

// 删除
router.delete('/websites/:id', (req, res) => {
  const ok = deleteWebsite(Number(req.params.id));
  if (!ok) return res.status(404).json({ error: 'Website not found' });
  res.json({ ok: true });
});

// 探测历史
router.get('/websites/:id/results', (req, res) => {
  const site = getWebsite(Number(req.params.id));
  if (!site) return res.status(404).json({ error: 'Website not found' });

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const results = getResults(site.id, page, limit);
  const total = getResultsCount(site.id);

  res.json({ results, page, limit, total });
});

module.exports = router;
