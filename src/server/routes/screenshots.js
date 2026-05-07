const { Router } = require('express');
const path = require('path');
const { SCREENSHOTS_DIR } = require('../../config');

const router = Router();

// 截图静态文件服务
// URL: /screenshots/2026-05-07/1_1715000000.png
router.get('/screenshots/:date/:file', (req, res) => {
  const { date, file } = req.params;
  // 安全检查: 防止路径遍历
  if (date.includes('..') || file.includes('..')) {
    return res.status(400).json({ error: 'Invalid path' });
  }
  const filePath = path.join(SCREENSHOTS_DIR, date, file);
  res.sendFile(filePath, (err) => {
    if (err) {
      res.status(404).json({ error: 'Screenshot not found' });
    }
  });
});

module.exports = router;
