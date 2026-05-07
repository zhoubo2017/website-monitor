const { Router } = require('express');
const { getDashboardStats } = require('../../database');

const router = Router();

router.get('/dashboard', (req, res) => {
  const stats = getDashboardStats();
  res.json(stats);
});

module.exports = router;
