// --- 状态 ---
const state = {
  websites: [],
  stats: {},
  editingId: null,
  detailSiteId: null,
  detailPage: 1,
  chartInstance: null,
  chartResults: [],
};

// --- API ---
const api = {
  async get(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  },
  async post(path, body) {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  },
  async put(path, body) {
    const res = await fetch(path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  },
  async del(path) {
    const res = await fetch(path, { method: 'DELETE' });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  },
};

// --- 加载数据 ---
async function loadAll() {
  try {
    const [websites, stats] = await Promise.all([
      api.get('/api/websites'),
      api.get('/api/dashboard'),
    ]);
    state.websites = websites;
    state.stats = stats;
    renderAll();
  } catch (err) {
    console.error('加载数据失败:', err);
  }
}

// --- 渲染 ---
function renderAll() {
  renderStats();
  renderTable();
}

function renderStats() {
  const s = state.stats;
  document.getElementById('stat-total').textContent = s.totalWebsites ?? '-';
  document.getElementById('stat-up').textContent = s.up ?? '-';
  document.getElementById('stat-down').textContent = s.down ?? '-';
  document.getElementById('stat-error').textContent = s.error ?? '-';
  if (s.lastProbedAt) {
    const ago = formatAgo(s.lastProbedAt);
    document.getElementById('stat-last-probe').textContent = ago;
  } else {
    document.getElementById('stat-last-probe').textContent = '暂无';
  }
}

function renderTable() {
  const tbody = document.getElementById('site-tbody');
  const empty = document.getElementById('empty-state');

  if (state.websites.length === 0) {
    tbody.innerHTML = '';
    empty.style.display = 'block';
    return;
  }

  empty.style.display = 'none';
  tbody.innerHTML = state.websites.map((w) => {
    const status = w.last_status || 'unknown';
    const dotCls = ['up', 'down', 'error'].includes(status) ? status : 'unknown';
    const statusText = { up: '正常', down: '故障', error: '错误', unknown: '未知' }[status] ?? status;

    const respTime = w.last_response_time_ms != null ? `${w.last_response_time_ms}ms` : '-';
    const probedAgo = w.last_probed_at ? formatAgo(w.last_probed_at) : '未探测';

    let thumbHtml;
    if (w.last_thumbnail) {
      thumbHtml = `<img class="thumb-img" src="/${w.last_thumbnail}" alt="缩略图" loading="lazy" onclick="openLightbox('/${w.last_screenshot || w.last_thumbnail}')">`;
    } else if (w.last_screenshot) {
      thumbHtml = `<img class="thumb-img" src="/${w.last_screenshot}" alt="缩略图" loading="lazy" onclick="openLightbox('/${w.last_screenshot}')">`;
    } else {
      thumbHtml = '<span class="thumb-placeholder">无</span>';
    }

    return `
      <tr>
        <td><strong>${esc(w.name)}</strong></td>
        <td><a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(truncateUrl(w.url, 40))}</a></td>
        <td><span class="status-dot ${dotCls}"></span>${statusText}</td>
        <td>${respTime}</td>
        <td>${thumbHtml}</td>
        <td>${probedAgo}</td>
        <td class="actions">
          <button class="btn btn-probe" onclick="probeSite(${w.id})" title="立即探测">⚡</button>
          <button class="btn btn-sm btn-outline" onclick="openEdit(${w.id})" title="编辑">✎</button>
          <button class="btn btn-sm btn-outline" onclick="openDetail(${w.id})" title="详情">☰</button>
          <button class="btn btn-sm btn-danger" onclick="deleteSite(${w.id})" title="删除">✕</button>
        </td>
      </tr>`;
  }).join('');
}

// --- 工具函数 ---
function esc(s) {
  if (!s) return '';
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

function truncateUrl(url, max) {
  if (!url) return '';
  return url.length > max ? url.slice(0, max) + '...' : url;
}

function formatAgo(unixTs) {
  const now = Math.floor(Date.now() / 1000);
  const diff = now - unixTs;
  if (diff < 60) return `${diff}秒前`;
  if (diff < 3600) return `${Math.floor(diff / 60)}分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}小时前`;
  return `${Math.floor(diff / 86400)}天前`;
}

// --- 模态框 ---
function openAdd() {
  state.editingId = null;
  document.getElementById('modal-title').textContent = '添加网站';
  document.getElementById('form-id').value = '';
  document.getElementById('form-name').value = '';
  document.getElementById('form-url').value = '';
  document.getElementById('form-interval').value = '300';
  document.getElementById('form-active').checked = true;
  document.getElementById('modal-overlay').style.display = 'flex';
}

function openEdit(id) {
  const w = state.websites.find(s => s.id === id);
  if (!w) return;
  state.editingId = id;
  document.getElementById('modal-title').textContent = '编辑网站';
  document.getElementById('form-id').value = w.id;
  document.getElementById('form-name').value = w.name;
  document.getElementById('form-url').value = w.url;
  document.getElementById('form-interval').value = String(w.probe_interval_seconds);
  document.getElementById('form-active').checked = !!w.is_active;
  document.getElementById('modal-overlay').style.display = 'flex';
}

function closeModal() {
  document.getElementById('modal-overlay').style.display = 'none';
}

document.getElementById('modal-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('form-id').value;
  const name = document.getElementById('form-name').value.trim();
  const url = document.getElementById('form-url').value.trim();
  const interval = parseInt(document.getElementById('form-interval').value, 10);
  const is_active = document.getElementById('form-active').checked ? 1 : 0;

  try {
    if (id) {
      await api.put(`/api/websites/${id}`, { name, url, interval, is_active });
    } else {
      await api.post('/api/websites', { name, url, interval });
    }
    closeModal();
    await loadAll();
  } catch (err) {
    alert('操作失败: ' + err.message);
  }
});

// --- 操作 ---
async function probeSite(id) {
  try {
    const btn = document.activeElement;
    if (btn) btn.disabled = true;

    await api.post(`/api/probe/${id}`);
    await loadAll();
  } catch (err) {
    alert('探测失败: ' + err.message);
  }
}

async function probeAll() {
  try {
    await api.post('/api/probe');
    setTimeout(() => loadAll(), 5000);
  } catch (err) {
    alert('批量探测失败: ' + err.message);
  }
}

async function deleteSite(id) {
  const w = state.websites.find(s => s.id === id);
  if (!confirm(`确定要删除 "${w?.name}" 吗?`)) return;
  try {
    await api.del(`/api/websites/${id}`);
    await loadAll();
    if (state.detailSiteId === id) closeDetail();
  } catch (err) {
    alert('删除失败: ' + err.message);
  }
}

// --- Lightbox ---
function openLightbox(src) {
  document.getElementById('lightbox-img').src = src;
  document.getElementById('lightbox').style.display = 'flex';
}

function closeLightbox() {
  document.getElementById('lightbox').style.display = 'none';
}

// --- 详情面板 ---
async function openDetail(id) {
  state.detailSiteId = id;
  state.detailPage = 1;
  await loadDetail();
  document.getElementById('detail-panel').style.display = 'flex';
}

function closeDetail() {
  document.getElementById('detail-panel').style.display = 'none';
  state.detailSiteId = null;
  destroyChart();
}

function destroyChart() {
  if (state.chartInstance) {
    state.chartInstance.destroy();
    state.chartInstance = null;
  }
  state.chartResults = [];
}

function renderChart(results) {
  destroyChart();
  if (!results || results.length === 0) return;

  // 图表数据按时间正序 (旧→新)
  const sorted = [...results].reverse();
  state.chartResults = sorted;

  const labels = sorted.map(r => {
    const d = new Date(r.probed_at * 1000);
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  });
  const values = sorted.map(r => r.response_time_ms ?? null);

  const ctx = document.getElementById('chart-canvas').getContext('2d');
  state.chartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: '响应时间 (ms)',
        data: values,
        borderColor: '#1a73e8',
        backgroundColor: 'rgba(26,115,232,0.08)',
        borderWidth: 2,
        tension: 0.3,
        pointRadius: 4,
        pointHoverRadius: 7,
        pointBackgroundColor: values.map(v => {
          if (v == null) return '#ccc';
          return v < 500 ? '#34a853' : v < 2000 ? '#f9ab00' : '#ea4335';
        }),
        fill: true,
        spanGaps: false,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: true },
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { maxTicksLimit: 12, font: { size: 10 } }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { font: { size: 10 }, callback: v => v + 'ms' }, grid: { color: '#eee' } },
      },
      onClick(event, elements) {
        if (elements.length === 0) return;
        const idx = elements[0].index;
        const result = state.chartResults[idx];
        if (result && result.screenshot_path) {
          openLightbox('/' + result.screenshot_path);
        }
      },
    },
  });
}

function renderDetailTable(data) {
  const container = document.getElementById('detail-table');
  const totalPages = Math.ceil(data.total / 15);

  let html = '';
  html += `<div class="detail-pagination">
    <button class="btn btn-sm btn-outline" ${state.detailPage <= 1 ? 'disabled' : ''} onclick="detailPrevPage()">上一页</button>
    <span>${state.detailPage} / ${totalPages} (共 ${data.total} 条)</span>
    <button class="btn btn-sm btn-outline" ${state.detailPage >= totalPages ? 'disabled' : ''} onclick="detailNextPage()">下一页</button>
  </div>`;

  html += '<table><thead><tr><th>状态</th><th>HTTP</th><th>耗时</th><th>渲染</th><th>截图</th><th>时间</th></tr></thead><tbody>';

  for (const r of data.results) {
    const statusText = { up: '正常', down: '故障', error: '错误' }[r.status] ?? r.status;
    const dotCls = r.status;
    const contentText = r.content_ready ? '已渲染' : '未渲染';
    const probeTime = new Date(r.probed_at * 1000).toLocaleString('zh-CN');

    let thumb = '-';
    if (r.screenshot_path) {
      thumb = `<img class="preview-img" src="/${r.screenshot_path}" alt="截图" onclick="openLightbox('/${r.screenshot_path}')" style="width:80px;height:48px;object-fit:cover;cursor:pointer">`;
    }

    html += `<tr>
      <td><span class="status-dot ${dotCls}"></span>${statusText}</td>
      <td>${r.http_status ?? '-'}</td>
      <td>${r.response_time_ms != null ? r.response_time_ms + 'ms' : '-'}</td>
      <td>${contentText}</td>
      <td>${thumb}</td>
      <td style="font-size:12px">${probeTime}</td>
    </tr>`;
  }

  html += '</tbody></table>';
  container.innerHTML = html;
}

async function loadDetail() {
  const id = state.detailSiteId;
  if (!id) return;

  const w = state.websites.find(s => s.id === id);
  document.getElementById('detail-name').textContent = w ? w.name : '详情';

  try {
    // 同时获取图表数据(最近 100 条)和分页表格数据
    const [chartData, tableData] = await Promise.all([
      api.get(`/api/websites/${id}/results?page=1&limit=100`),
      api.get(`/api/websites/${id}/results?page=${state.detailPage}&limit=15`),
    ]);

    renderChart(chartData.results);
    renderDetailTable(tableData);
  } catch (err) {
    document.getElementById('detail-table').innerHTML = '<p style="color:red">加载失败: ' + err.message + '</p>';
  }
}

function detailNextPage() {
  state.detailPage += 1;
  loadDetail();
}
function detailPrevPage() {
  if (state.detailPage > 1) { state.detailPage -= 1; loadDetail(); }
}

// --- 事件绑定 ---
document.getElementById('btn-refresh').addEventListener('click', () => loadAll());
document.getElementById('btn-add').addEventListener('click', openAdd);
document.getElementById('btn-cancel').addEventListener('click', closeModal);
document.getElementById('detail-close').addEventListener('click', closeDetail);
document.getElementById('lightbox-close').addEventListener('click', closeLightbox);
document.getElementById('lightbox').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeLightbox();
});
document.getElementById('modal-overlay').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeModal();
});

// 键盘快捷键
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (document.getElementById('lightbox').style.display === 'flex') closeLightbox();
    else if (document.getElementById('modal-overlay').style.display === 'flex') closeModal();
    else if (document.getElementById('detail-panel').style.display === 'flex') closeDetail();
  }
});

// --- 初始化 ---
loadAll();
setInterval(loadAll, 30000);
