const { Router } = require('express');
const { triggerProbe, triggerAllProbes } = require('../../probe/scheduler');

const router = Router();

// 手动触发单个探测
router.post('/probe/:id', async (req, res) => {
  try {
    const result = await triggerProbe(Number(req.params.id));
    res.json(result);
  } catch (err) {
    if (err.message.includes('not found')) {
      return res.status(404).json({ error: err.message });
    }
    res.status(500).json({ error: err.message });
  }
});

// 手动触发全部探测(异步, 立即返回 202)
router.post('/probe', async (req, res) => {
  try {
    const { triggered } = await triggerAllProbes();
    res.status(202).json({ message: `已触发 ${triggered} 个网站的探测`, triggered });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
