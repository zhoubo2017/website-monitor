const Database = require('better-sqlite3');
const { DB_PATH, MAX_RESULTS_PER_SITE } = require('./config');

let db;

function initDatabase() {
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS websites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      probe_interval_seconds INTEGER NOT NULL DEFAULT 300,
      is_active INTEGER NOT NULL DEFAULT 1,
      next_probe_at INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL DEFAULT (cast(strftime('%s','now') as int))
    );

    CREATE TABLE IF NOT EXISTS probe_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('up','down','error')),
      http_status INTEGER,
      response_time_ms INTEGER,
      content_ready INTEGER NOT NULL DEFAULT 0,
      screenshot_path TEXT,
      thumbnail_path TEXT,
      error_message TEXT,
      probed_at INTEGER NOT NULL DEFAULT (cast(strftime('%s','now') as int))
    );

    CREATE INDEX IF NOT EXISTS idx_results_website_time
      ON probe_results(website_id, probed_at DESC);

    CREATE INDEX IF NOT EXISTS idx_websites_next_probe
      ON websites(is_active, next_probe_at);
  `);

  return db;
}

function getDb() {
  if (!db) throw new Error('Database not initialized. Call initDatabase() first.');
  return db;
}

// -- 网站 CRUD --

function getWebsites(activeOnly = false) {
  const d = getDb();
  let sql = `
    SELECT w.*,
      (SELECT p.status FROM probe_results p WHERE p.website_id = w.id ORDER BY p.probed_at DESC LIMIT 1) as last_status,
      (SELECT p.probed_at FROM probe_results p WHERE p.website_id = w.id ORDER BY p.probed_at DESC LIMIT 1) as last_probed_at,
      (SELECT p.screenshot_path FROM probe_results p WHERE p.website_id = w.id ORDER BY p.probed_at DESC LIMIT 1) as last_screenshot,
      (SELECT p.thumbnail_path FROM probe_results p WHERE p.website_id = w.id ORDER BY p.probed_at DESC LIMIT 1) as last_thumbnail,
      (SELECT p.response_time_ms FROM probe_results p WHERE p.website_id = w.id ORDER BY p.probed_at DESC LIMIT 1) as last_response_time_ms
    FROM websites w
  `;
  if (activeOnly) sql += ' WHERE w.is_active = 1';
  sql += ' ORDER BY w.id';
  return d.prepare(sql).all();
}

function getWebsite(id) {
  return getDb().prepare('SELECT * FROM websites WHERE id = ?').get(id);
}

function addWebsite({ name, url, interval }) {
  const d = getDb();
  const now = Math.floor(Date.now() / 1000);
  const result = d.prepare(
    'INSERT INTO websites (name, url, probe_interval_seconds, next_probe_at, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(name, url, interval, now, now);
  return getWebsite(result.lastInsertRowid);
}

function updateWebsite(id, { name, url, interval, is_active }) {
  const d = getDb();
  const existing = getWebsite(id);
  if (!existing) return null;

  d.prepare(
    `UPDATE websites SET name = ?, url = ?, probe_interval_seconds = ?, is_active = ? WHERE id = ?`
  ).run(
    name ?? existing.name,
    url ?? existing.url,
    interval ?? existing.probe_interval_seconds,
    is_active !== undefined ? is_active : existing.is_active,
    id
  );
  return getWebsite(id);
}

function deleteWebsite(id) {
  const d = getDb();
  const result = d.prepare('DELETE FROM websites WHERE id = ?').run(id);
  return result.changes > 0;
}

// -- 探测结果 --

function getResults(websiteId, page = 1, limit = 20) {
  const offset = (page - 1) * limit;
  return getDb().prepare(
    'SELECT * FROM probe_results WHERE website_id = ? ORDER BY probed_at DESC LIMIT ? OFFSET ?'
  ).all(websiteId, limit, offset);
}

function getResultsCount(websiteId) {
  const row = getDb().prepare(
    'SELECT COUNT(*) as count FROM probe_results WHERE website_id = ?'
  ).get(websiteId);
  return row.count;
}

function insertResult(data) {
  const d = getDb();
  const result = d.prepare(
    `INSERT INTO probe_results
     (website_id, status, http_status, response_time_ms, content_ready, screenshot_path, thumbnail_path, error_message, probed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    data.website_id, data.status, data.http_status ?? null,
    data.response_time_ms ?? null, data.content_ready ?? 0,
    data.screenshot_path ?? null, data.thumbnail_path ?? null,
    data.error_message ?? null, data.probed_at ?? Math.floor(Date.now() / 1000)
  );
  return result.lastInsertRowid;
}

function cleanupOldResults(websiteId) {
  const d = getDb();
  const row = d.prepare(
    'SELECT COUNT(*) as count FROM probe_results WHERE website_id = ?'
  ).get(websiteId);
  if (row.count > MAX_RESULTS_PER_SITE) {
    const deleteCount = row.count - MAX_RESULTS_PER_SITE;
    d.prepare(
      `DELETE FROM probe_results WHERE id IN (
        SELECT id FROM probe_results WHERE website_id = ? ORDER BY probed_at ASC LIMIT ?
      )`
    ).run(websiteId, deleteCount);
  }
}

// -- 调度 --

function getWebsitesDueForProbe() {
  const now = Math.floor(Date.now() / 1000);
  return getDb().prepare(
    'SELECT * FROM websites WHERE is_active = 1 AND next_probe_at <= ?'
  ).all(now);
}

function updateNextProbeAt(websiteId, probedStartTimestamp) {
  const site = getWebsite(websiteId);
  if (!site) return;
  // 用探测开始时间 + 间隔，避免因探测耗时导致周期漂移
  const nextAt = probedStartTimestamp + site.probe_interval_seconds;
  getDb().prepare('UPDATE websites SET next_probe_at = ? WHERE id = ?').run(nextAt, websiteId);
}

// -- 仪表盘 --

function getDashboardStats() {
  const d = getDb();
  const websites = d.prepare('SELECT COUNT(*) as total FROM websites').get();
  const activeWebsites = d.prepare('SELECT COUNT(*) as active FROM websites WHERE is_active = 1').get();

  // 每个活跃网站的最新状态
  const statuses = d.prepare(`
    SELECT p.status FROM probe_results p
    INNER JOIN (
      SELECT website_id, MAX(probed_at) as latest FROM probe_results GROUP BY website_id
    ) latest ON p.website_id = latest.website_id AND p.probed_at = latest.latest
    INNER JOIN websites w ON w.id = p.website_id AND w.is_active = 1
  `).all();

  const up = statuses.filter(s => s.status === 'up').length;
  const down = statuses.filter(s => s.status === 'down').length;
  const error = statuses.filter(s => s.status === 'error').length;
  const lastProbe = d.prepare('SELECT MAX(probed_at) as at FROM probe_results').get();

  return {
    totalWebsites: websites.total,
    activeWebsites: activeWebsites.active,
    up, down, error,
    unchecked: activeWebsites.active - up - down - error,
    lastProbedAt: lastProbe.at ?? null,
  };
}

module.exports = {
  initDatabase,
  getWebsites,
  getWebsite,
  addWebsite,
  updateWebsite,
  deleteWebsite,
  getResults,
  getResultsCount,
  insertResult,
  cleanupOldResults,
  getWebsitesDueForProbe,
  updateNextProbeAt,
  getDashboardStats,
};
