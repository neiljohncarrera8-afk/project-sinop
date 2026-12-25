// Project SINOP – App Logic (name-based Borrow / Return)

let inventory = [];
let transactions = [];
let chartPie = null;
let chartBar = null;
let chartLine = null;
let selectedReturnTx = null;
let maintenance = [];

/* ========== THEME ========== */
function getTheme() {
  return document.documentElement.getAttribute('data-theme') || 'light';
}
function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem('sinop-theme', theme); } catch (e) {}
  const btn = document.getElementById('themeToggle');
  if (btn) btn.textContent = theme === 'dark' ? '☀️' : '🌙';
  // re-render charts with theme-aware colors
  if (inventory.length) updateCharts();
}
function toggleTheme() {
  setTheme(getTheme() === 'dark' ? 'light' : 'dark');
}
function initTheme() {
  let theme = 'light';
  try {
    theme = localStorage.getItem('sinop-theme') || 
      (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  } catch (e) {}
  setTheme(theme);
}

/* ========== MOUSE SPOTLIGHT GLOW ========== */
function bindSpotlights() {
  document.querySelectorAll('.summary-card, .chart-card, .panel').forEach(el => {
    if (el._spotlightBound) return;
    el._spotlightBound = true;
    let raf = 0;
    el.addEventListener('pointermove', (e) => {
      const x = e.clientX;
      const y = e.clientY;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--mx', (x - r.left) + 'px');
        el.style.setProperty('--my', (y - r.top) + 'px');
        raf = 0;
      });
    });
    el.addEventListener('pointerleave', () => {
      el.style.setProperty('--mx', '50%');
      el.style.setProperty('--my', '50%');
    });
  });
}

function switchTab(tab) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  const section = document.getElementById('tab-' + tab);
  if (section) section.classList.add('active');
  const nav = document.querySelector(`.nav-item[data-tab="${tab}"]`);
  if (nav) nav.classList.add('active');
  const titles = { dashboard: 'Dashboard', inventory: 'Inventory', borrowers: 'Borrowers', properties: 'School Properties',
    admin: 'Admin' };
  const subtitles = {
    dashboard: 'Overview of ICT inventory and borrowing activity',
    inventory: 'All school ICT equipment and stock levels',
    borrowers: 'Who borrowed, what they took, and who already returned',
    properties: '2026 Grade 11, Grade 12 classroom properties & clinic inventory',
    admin: 'Manage inventory items and QR portal link'
  };
  document.getElementById('pageTitle').textContent = titles[tab] || tab;
  const sub = document.getElementById('pageSubtitle');
  if (sub) sub.textContent = subtitles[tab] || '';
  closeSidebar();
  if (tab === 'dashboard' || tab === 'inventory' || tab === 'borrowers') loadData();
  if (tab === 'admin') setupQr();
  if (tab === 'properties') renderSchoolProperties();
  setTimeout(bindSpotlights, 80);
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('overlay').classList.toggle('show');
}
function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('overlay').classList.remove('show');
}

async function loadData() {
  try {
    const [invRes, txRes, mntRes] = await Promise.all([
      fetch('/api/inventory'),
      fetch('/api/transactions'),
      fetch('/api/maintenance')
    ]);
    inventory = (await invRes.json()).map(i => ({
      ...i,
      total: Number(i.total) || 0,
      available: Number(i.available) || 0
    }));
    transactions = await txRes.json();
    maintenance = await mntRes.json();
    updateSummary();
    updateCharts();
    renderInventoryTable();
    renderDashboardTx();
    renderMaintenance();
    renderBorrowers();
    populateBorrowSelect();
    document.getElementById('lastUpdate').textContent =
      new Date().toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' });
    setTimeout(bindSpotlights, 50);
  } catch (e) {
    console.error(e);
    const errRow = '<tr><td colspan="8" class="empty-state" style="color:#dc2626;">Failed to load. Is server running?</td></tr>';
    ['invBodyIct','invBodyClean','invBody'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = errRow;
    });
  }
}
function refreshAll() { loadData(); }

function updateSummary() {
  const isCln = (i) => {
    const cat = (i.category || '').toLowerCase();
    const id = (i.id || '').toUpperCase();
    return cat === 'cleaning' || cat.includes('cleaning') || id.startsWith('CLN-');
  };
  const ict = inventory.filter(i => !isCln(i));
  const cln = inventory.filter(isCln);

  const ictTotal = ict.reduce((s, i) => s + (Number(i.total) || 0), 0);
  const clnTotal = cln.reduce((s, i) => s + (Number(i.total) || 0), 0);
  const allAvail = inventory.reduce((s, i) => s + (Number(i.available) || 0), 0);
  const allTotal = inventory.reduce((s, i) => s + (Number(i.total) || 0), 0);

  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('sumIctTotal', ictTotal);
  set('sumClnTotal', clnTotal);
  set('sumTotal', ictTotal);
  set('sumAvailable', allAvail);
  set('sumBorrowed', allTotal - allAvail);
  set('sumActive', transactions.filter(t => t.type === 'BORROW' && t.status === 'ACTIVE').length);
  set('sumMaint', (maintenance || []).filter(r => r.status === 'OPEN').length);
}

function makeGradient(ctx, colors, x0, y0, x1, y1) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
  return g;
}

function updateCharts() {
  const total = inventory.reduce((s, i) => s + (Number(i.total) || 0), 0);
  const available = inventory.reduce((s, i) => s + (Number(i.available) || 0), 0);
  const borrowed = total - available;
  const isDark = getTheme() === 'dark';
  const gridColor = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.06)';
  const tickColor = isDark ? '#94a3b8' : '#64748b';
  const legendColor = isDark ? '#e2e8f0' : '#334155';
  const borderColor = isDark ? '#111827' : '#ffffff';

  // ----- PIE / DOUGHNUT (layered depth look) -----
  const pieCanvas = document.getElementById('chartPie');
  const pieCtx = pieCanvas.getContext('2d');
  if (chartPie) chartPie.destroy();

  // radial-style fills via linear gradients for faux-3D facets
  const greenGrad = makeGradient(pieCtx, ['#a7f3d0', '#34d399', '#059669', '#065f46'], 0, 0, 0, 320);
  const amberGrad = makeGradient(pieCtx, ['#fde68a', '#fbbf24', '#d97706', '#92400e'], 0, 0, 0, 320);

  chartPie = new Chart(pieCanvas, {
    type: 'doughnut',
    data: {
      labels: ['Available', 'Borrowed'],
      datasets: [{
        data: [available, borrowed],
        backgroundColor: [greenGrad, amberGrad],
        borderColor: borderColor,
        borderWidth: 5,
        hoverOffset: 10,
        hoverBorderWidth: 6,
        borderRadius: 8,
        spacing: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: 8 },
      cutout: '58%',
      rotation: -90,
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            padding: 18,
            usePointStyle: true,
            pointStyle: 'circle',
            color: legendColor,
            font: { family: 'Manrope', size: 12, weight: '600' }
          }
        },
        tooltip: {
          backgroundColor: isDark ? 'rgba(15,23,42,0.95)' : 'rgba(255,255,255,0.96)',
          titleColor: isDark ? '#f1f5f9' : '#0f172a',
          bodyColor: isDark ? '#cbd5e1' : '#334155',
          borderColor: isDark ? 'rgba(148,163,184,0.2)' : 'rgba(15,23,42,0.08)',
          borderWidth: 1,
          padding: 12,
          cornerRadius: 10,
          displayColors: true,
          callbacks: {
            label: (ctx) => {
              const v = ctx.raw || 0;
              const pct = total ? ((v / total) * 100).toFixed(1) : 0;
              return ' ' + ctx.label + ': ' + v + ' (' + pct + '%)';
            }
          }
        }
      },
      animation: {
        animateRotate: true,
        animateScale: true,
        duration: 1100,
        easing: 'easeOutCubic'
      }
    },
    plugins: [{
      id: 'doughnutShadow',
      beforeDraw(chart) {
        const { ctx, chartArea } = chart;
        if (!chartArea) return;
        const cx = (chartArea.left + chartArea.right) / 2;
        const cy = (chartArea.top + chartArea.bottom) / 2;
        const r = Math.min(chartArea.right - chartArea.left, chartArea.bottom - chartArea.top) / 2 * 0.88;
        // outer soft plate
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy + 8, r + 4, 0, Math.PI * 2);
        ctx.shadowColor = isDark ? 'rgba(0,0,0,0.65)' : 'rgba(15,23,42,0.22)';
        ctx.shadowBlur = 32;
        ctx.shadowOffsetY = 12;
        ctx.fillStyle = isDark ? 'rgba(0,0,0,0.28)' : 'rgba(15,23,42,0.07)';
        ctx.fill();
        ctx.restore();
        // inner ring highlight (3D rim)
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy - 2, r * 0.98, 0, Math.PI * 2);
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }
    }]
  });

  // ----- BAR (horizontal): ICT by category + each Classroom Cleaning item -----
  const categories = {};
  inventory.forEach(item => {
    const cat = (item.category || 'Other').trim();
    const id = (item.id || '').toUpperCase();
    const isCleaning = cat.toLowerCase().includes('cleaning') || id.startsWith('CLN-');
    let key;
    if (isCleaning) {
      key = (item.name || id || 'Cleaning item').trim();
      if (key.length > 28) key = key.slice(0, 26) + '…';
    } else {
      key = cat || 'Other';
    }
    if (!categories[key]) categories[key] = { total: 0, available: 0 };
    categories[key].total += Number(item.total) || 0;
    categories[key].available += Number(item.available) || 0;
  });
  const catLabels = Object.keys(categories);
  const barCanvas = document.getElementById('chartBar');
  if (!barCanvas) return;
  const barCtx2d = barCanvas.getContext('2d');
  if (chartBar) chartBar.destroy();

  // match pie card height; scroll if many labels
  const wrap = barCanvas.parentElement;
  const rowH = 24;
  const chartH = Math.max(260, catLabels.length * rowH + 40);
  barCanvas.style.height = chartH + 'px';
  if (wrap) {
    wrap.style.height = '300px';
  }

  const w = barCanvas.parentElement ? barCanvas.parentElement.clientWidth || 400 : 400;
  const blueGrad = makeGradient(barCtx2d, isDark ? ['#60a5fa', '#3b82f6', '#1d4ed8'] : ['#93c5fd', '#3b82f6', '#1d4ed8'], 0, 0, w, 0);
  const greenBarGrad = makeGradient(barCtx2d, isDark ? ['#34d399', '#10b981', '#047857'] : ['#6ee7b7', '#10b981', '#059669'], 0, 0, w, 0);

  chartBar = new Chart(barCanvas, {
    type: 'bar',
    data: {
      labels: catLabels,
      datasets: [
        {
          label: 'Total',
          data: catLabels.map(c => categories[c].total),
          backgroundColor: blueGrad,
          borderRadius: 6,
          borderSkipped: false,
          maxBarThickness: 18,
          barPercentage: 0.85,
          categoryPercentage: 0.8
        },
        {
          label: 'Available',
          data: catLabels.map(c => categories[c].available),
          backgroundColor: greenBarGrad,
          borderRadius: 6,
          borderSkipped: false,
          maxBarThickness: 18,
          barPercentage: 0.85,
          categoryPercentage: 0.8
        }
      ]
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            padding: 14,
            usePointStyle: true,
            pointStyle: 'rectRounded',
            color: legendColor,
            font: { family: 'Manrope', size: 12, weight: '600' }
          }
        },
        tooltip: {
          backgroundColor: isDark ? 'rgba(15,23,42,0.95)' : 'rgba(255,255,255,0.96)',
          titleColor: isDark ? '#f1f5f9' : '#0f172a',
          bodyColor: isDark ? '#cbd5e1' : '#334155',
          borderColor: isDark ? 'rgba(148,163,184,0.2)' : 'rgba(15,23,42,0.08)',
          borderWidth: 1,
          padding: 12,
          cornerRadius: 10
        }
      },
      scales: {
        x: {
          beginAtZero: true,
          ticks: { stepSize: 1, color: tickColor, font: { family: 'Manrope', size: 11 } },
          grid: { color: gridColor, drawBorder: false },
          border: { display: false }
        },
        y: {
          ticks: {
            color: tickColor,
            font: { family: 'Manrope', size: 11, weight: '600' },
            autoSkip: false
          },
          grid: { display: false },
          border: { display: false }
        }
      },
      animation: {
        duration: 800,
        easing: 'easeOutQuart'
      }
    }
  });

  // ----- LINE: borrow / return activity (last 14 days) -----
  const lineCanvas = document.getElementById('chartLine');
  if (lineCanvas) {
    const days = [];
    const borrowCounts = [];
    const returnCounts = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      days.push(d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }));
      const dayStart = d.getTime();
      const dayEnd = dayStart + 86400000;
      let b = 0, r = 0;
      (transactions || []).forEach(tx => {
        const t = new Date(tx.timestamp).getTime();
        if (t >= dayStart && t < dayEnd) {
          if (tx.type === 'BORROW') b += Number(tx.quantity) || 1;
          if (tx.type === 'RETURN') r += Number(tx.quantity) || 1;
        }
        if (tx.returnTimestamp) {
          const rt = new Date(tx.returnTimestamp).getTime();
          if (rt >= dayStart && rt < dayEnd) r += Number(tx.quantity) || 1;
        }
      });
      borrowCounts.push(b);
      returnCounts.push(r);
    }
    if (chartLine) chartLine.destroy();
    const lineCtx = lineCanvas.getContext('2d');
    const blueFill = makeGradient(lineCtx, isDark ? ['rgba(96,165,250,0.35)', 'rgba(37,99,235,0.05)'] : ['rgba(59,130,246,0.25)', 'rgba(59,130,246,0.02)'], 0, 0, 0, 220);
    const greenFill = makeGradient(lineCtx, isDark ? ['rgba(52,211,153,0.35)', 'rgba(16,185,129,0.05)'] : ['rgba(16,185,129,0.25)', 'rgba(16,185,129,0.02)'], 0, 0, 0, 220);
    chartLine = new Chart(lineCanvas, {
      type: 'line',
      data: {
        labels: days,
        datasets: [
          {
            label: 'Borrowed',
            data: borrowCounts,
            borderColor: '#3b82f6',
            backgroundColor: blueFill,
            fill: true,
            tension: 0.35,
            pointRadius: 4,
            pointHoverRadius: 6,
            pointBackgroundColor: '#3b82f6',
            borderWidth: 2.5
          },
          {
            label: 'Returned',
            data: returnCounts,
            borderColor: '#10b981',
            backgroundColor: greenFill,
            fill: true,
            tension: 0.35,
            pointRadius: 4,
            pointHoverRadius: 6,
            pointBackgroundColor: '#10b981',
            borderWidth: 2.5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              padding: 16,
              usePointStyle: true,
              pointStyle: 'circle',
              color: legendColor,
              font: { family: 'Manrope', size: 12, weight: '600' }
            }
          },
          tooltip: {
            backgroundColor: isDark ? 'rgba(15,23,42,0.95)' : 'rgba(255,255,255,0.96)',
            titleColor: isDark ? '#f1f5f9' : '#0f172a',
            bodyColor: isDark ? '#cbd5e1' : '#334155',
            borderColor: isDark ? 'rgba(148,163,184,0.2)' : 'rgba(15,23,42,0.08)',
            borderWidth: 1,
            padding: 12,
            cornerRadius: 10
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { stepSize: 1, color: tickColor, font: { family: 'Manrope', size: 11 } },
            grid: { color: gridColor, drawBorder: false },
            border: { display: false }
          },
          x: {
            ticks: { color: tickColor, font: { family: 'Manrope', size: 10, weight: '600' }, maxRotation: 0 },
            grid: { display: false },
            border: { display: false }
          }
        },
        animation: { duration: 900, easing: 'easeOutQuart' }
      }
    });
  }
}

function inventoryRowHtml(item) {
  const tot = Number(item.total) || 0;
  const avail = Number(item.available) || 0;
  const borrowed = tot - avail;
  let color = '#059669';
  if (avail === 0) color = '#dc2626';
  else if (avail <= 2) color = '#d97706';
  const safeId = String(item.id || '').replace(/'/g, "\\'");
  return `<tr class="inv-row">
    <td class="font-mono">${item.id}</td>
    <td style="font-weight:600;">${item.name}</td>
    <td><span class="badge badge-slate">${item.category || '—'}</span></td>
    <td style="text-align:center;">${tot}</td>
    <td style="text-align:center;font-weight:700;color:${color};">${avail}</td>
    <td style="text-align:center;">${borrowed}</td>
    <td style="font-size:0.8rem;color:var(--muted);">${item.location || '—'}</td>
    <td style="text-align:center;white-space:nowrap;">
      <div class="row-actions">
        <button class="btn btn-success btn-sm" onclick="openBorrowModal('${safeId}')" ${avail === 0 ? 'disabled' : ''}>Borrow</button>
        <button class="btn btn-danger btn-sm" onclick="deleteInventoryItem('${safeId}')" title="Delete item">Delete</button>
      </div>
    </td>
  </tr>`;
}

async function deleteInventoryItem(id) {
  if (!id) return;
  const item = inventory.find(i => i.id === id);
  const label = item ? item.name : id;
  if (!confirm('Delete "' + label + '" (' + id + ')?\n\nThis cannot be undone.')) return;
  try {
    const res = await fetch('/api/inventory/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'Failed to delete item');
      return;
    }
    await loadData();
  } catch (err) {
    alert('Network error while deleting item');
  }
}

function isCleaningItem(item) {
  const cat = (item.category || '').toLowerCase();
  const id = (item.id || '').toUpperCase();
  return cat === 'cleaning' || cat.includes('cleaning') || id.startsWith('CLN-');
}

function renderInventoryTable() {
  const ictBody = document.getElementById('invBodyIct');
  const cleanBody = document.getElementById('invBodyClean');
  // fallback if old single table still present
  const legacy = document.getElementById('invBody');

  if (!inventory.length) {
    const empty = '<tr><td colspan="8" class="empty-state">No items yet. Add via Admin.</td></tr>';
    if (ictBody) ictBody.innerHTML = empty;
    if (cleanBody) cleanBody.innerHTML = empty;
    if (legacy) legacy.innerHTML = empty;
    return;
  }

  const cleaning = inventory.filter(isCleaningItem);
  const ict = inventory.filter(i => !isCleaningItem(i));

  if (ictBody) {
    ictBody.innerHTML = ict.length
      ? ict.map(inventoryRowHtml).join('')
      : '<tr><td colspan="8" class="empty-state">No ICT equipment yet.</td></tr>';
  }
  if (cleanBody) {
    cleanBody.innerHTML = cleaning.length
      ? cleaning.map(inventoryRowHtml).join('')
      : '<tr><td colspan="8" class="empty-state">No cleaning materials yet.</td></tr>';
  }
  if (legacy && !ictBody) {
    legacy.innerHTML = inventory.map(inventoryRowHtml).join('');
  }
}

function renderDashboardTx() {
  const tbody = document.getElementById('dashTxBody');
  if (!transactions.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No transactions yet.</td></tr>';
    return;
  }
  tbody.innerHTML = transactions.slice(0, 15).map(tx => {
    const time = new Date(tx.timestamp).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const typeBadge = tx.type === 'BORROW'
      ? '<span class="badge badge-blue">BORROW</span>'
      : '<span class="badge badge-green">RETURN</span>';
    let status = '—';
    if (tx.status === 'ACTIVE') status = '<span style="color:#d97706;font-weight:600;">Active</span>';
    else if (tx.status === 'RETURNED') status = '<span style="color:#059669;">Returned</span>';
    return `<tr>
      <td style="font-size:0.8rem;color:#64748b;">${time}</td>
      <td>${typeBadge}</td>
      <td>${tx.itemName || tx.itemId}</td>
      <td style="text-align:center;">${tx.quantity}</td>
      <td style="font-size:0.85rem;">${tx.borrowerName || tx.notes || '—'}${tx.department ? ' <span style="color:#94a3b8;">(' + tx.department + ')</span>' : ''}</td>
      <td>${status}</td>
      <td style="text-align:center;">
        <button class="btn btn-sm" style="background:#fee2e2;color:#b91c1c;padding:0.3rem 0.55rem;" onclick="deleteTransaction('${tx.id}')" title="Delete">🗑</button>
      </td>
    </tr>`;
  }).join('');
}


function renderMaintenance() {
  const tbody = document.getElementById('dashMntBody');
  if (!tbody) return;
  if (!maintenance.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No maintenance reports yet.</td></tr>';
    return;
  }
  tbody.innerHTML = maintenance.slice(0, 20).map(r => {
    const time = new Date(r.timestamp).toLocaleString('en-PH', {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
    const pri = r.priority || 'Normal';
    let priBadge = 'badge-slate';
    if (pri === 'High') priBadge = 'badge-red';
    else if (pri === 'Normal') priBadge = 'badge-amber';
    const statusBadge = r.status === 'OPEN'
      ? '<span class="badge badge-amber">Open</span>'
      : '<span class="badge badge-green">Resolved</span>';
    const resolveBtn = r.status === 'OPEN'
      ? `<button class="btn btn-success btn-sm" onclick="resolveMaintenance('${r.id}')">Resolve</button>`
      : '';
    const action = `<div style="display:flex;gap:0.35rem;justify-content:center;align-items:center;">
        ${resolveBtn}
        <button class="btn btn-sm" style="background:#fee2e2;color:#b91c1c;padding:0.3rem 0.55rem;" onclick="deleteMaintenance('${r.id}')" title="Delete">🗑</button>
      </div>`;
    const desc = (r.description || '').length > 60
      ? (r.description || '').slice(0, 60) + '…'
      : (r.description || '—');
    return `<tr>
      <td style="font-size:0.8rem;color:#64748b;">${time}</td>
      <td style="font-weight:600;">${r.room || '—'}</td>
      <td><div style="font-weight:500;">${r.issueType || '—'}</div>
          <div style="font-size:0.75rem;color:#64748b;">${desc}</div></td>
      <td><span class="badge ${priBadge}">${pri}</span></td>
      <td style="font-size:0.85rem;">${r.reporterName || '—'}</td>
      <td>${statusBadge}</td>
      <td style="text-align:center;">${action}</td>
    </tr>`;
  }).join('');
}

async function resolveMaintenance(id) {
  if (!confirm('Mark this maintenance report as resolved?')) return;
  try {
    const res = await fetch('/api/maintenance/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status: 'RESOLVED' })
    });
    const result = await res.json();
    if (result.success) {
      await loadData();
    } else {
      alert(result.error || 'Failed to resolve');
    }
  } catch (e) {
    alert('Network error');
  }
}

async function deleteTransaction(id) {
  if (!confirm('Delete this record? Kung active borrow, ibabalik ang stock.')) return;
  try {
    const res = await fetch('/api/transactions/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    const result = await res.json();
    if (result.success) await loadData();
    else alert(result.error || 'Delete failed');
  } catch (e) {
    alert('Network error');
  }
}

async function deleteMaintenance(id) {
  if (!confirm('Delete this maintenance report?')) return;
  try {
    const res = await fetch('/api/maintenance/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    const result = await res.json();
    if (result.success) await loadData();
    else alert(result.error || 'Delete failed');
  } catch (e) {
    alert('Network error');
  }
}

let borrowerStatusFilter = 'active'; // active | returned | all

function setBorrowerFilter(status) {
  borrowerStatusFilter = status;
  document.querySelectorAll('.filter-btn').forEach(btn => {
    const isActive = btn.dataset.filter === status;
    btn.style.background = isActive ? '#2563eb' : 'transparent';
    btn.style.color = isActive ? '#fff' : '#475569';
    btn.classList.toggle('active-filter', isActive);
  });
  renderBorrowers(document.getElementById('borrowerSearch').value.trim());
}

function renderBorrowers(nameFilter = '') {
  const tbody = document.getElementById('borrowerBody');
  // Only BORROW type transactions (returns are linked via status)
  let list = transactions.filter(t => t.type === 'BORROW');

  if (borrowerStatusFilter === 'active') {
    list = list.filter(t => t.status === 'ACTIVE');
  } else if (borrowerStatusFilter === 'returned') {
    list = list.filter(t => t.status === 'RETURNED');
  }
  // 'all' = both

  if (nameFilter) {
    const q = nameFilter.toLowerCase();
    list = list.filter(t => (t.borrowerName || '').toLowerCase().includes(q));
  }

  if (!list.length) {
    const label = borrowerStatusFilter === 'active' ? 'active borrowers'
      : borrowerStatusFilter === 'returned' ? 'returned records'
      : 'borrow records';
    tbody.innerHTML = '<tr><td colspan="9" class="empty-state">No ' + label +
      (nameFilter ? ' matching "' + nameFilter + '"' : '') + '.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map(tx => {
    const time = new Date(tx.timestamp).toLocaleString('en-PH', {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
    const returnTime = tx.returnTimestamp
      ? new Date(tx.returnTimestamp).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      : null;

    let statusHtml, actionHtml, dateHtml;
    if (tx.status === 'ACTIVE') {
      statusHtml = '<span class="badge badge-amber">Still with borrower</span>';
      actionHtml = `<div style="display:flex;gap:0.35rem;justify-content:center;flex-wrap:wrap;">
          <button class="btn btn-warning btn-sm" onclick="openReturnForTx('${tx.id}')">Return</button>
          <button class="btn btn-sm" style="background:#fee2e2;color:#b91c1c;padding:0.3rem 0.55rem;" onclick="deleteTransaction('${tx.id}')" title="Delete">🗑</button>
        </div>`;
      dateHtml = `<div style="font-size:0.8rem;color:#64748b;">Borrowed: ${time}</div>`;
    } else {
      statusHtml = '<span class="badge badge-green">Returned</span>';
      actionHtml = `<button class="btn btn-sm" style="background:#fee2e2;color:#b91c1c;padding:0.3rem 0.55rem;" onclick="deleteTransaction('${tx.id}')" title="Delete">🗑</button>`;
      dateHtml = `<div style="font-size:0.8rem;color:#64748b;">Borrowed: ${time}</div>` +
        (returnTime ? `<div style="font-size:0.75rem;color:#059669;">Returned: ${returnTime}</div>` : '');
    }

    const purpose = (tx.purpose || '').trim() || '—';
    return `<tr>
      <td style="font-weight:600;">${tx.borrowerName || '—'}</td>
      <td style="font-size:0.8rem;color:#64748b;">${tx.borrowerRole || ''}${tx.department ? ' · ' + tx.department : ''}</td>
      <td>${tx.itemName || tx.itemId}</td>
      <td style="text-align:center;">${tx.quantity}</td>
      <td style="font-size:0.82rem;max-width:160px;">${purpose}</td>
      <td>${dateHtml}</td>
      <td>${statusHtml}</td>
      <td class="font-mono" style="font-size:0.75rem;">${tx.id}</td>
      <td style="text-align:center;">${actionHtml}</td>
    </tr>`;
  }).join('');
}

function filterBorrowers() {
  renderBorrowers(document.getElementById('borrowerSearch').value.trim());
}

function populateBorrowSelect() {
  const sel = document.getElementById('borrowItemId');
  const cur = sel.value;
  sel.innerHTML = '<option value="">— Select equipment —</option>';
  inventory.forEach(item => {
    const opt = document.createElement('option');
    opt.value = item.id;
    opt.textContent = `${item.name} (${item.available} available)`;
    sel.appendChild(opt);
  });
  if (cur) sel.value = cur;
}

function openBorrowModal(itemId) {
  document.getElementById('borrowMsg').className = 'msg';
  document.getElementById('borrowForm').reset();
  populateBorrowSelect();
  if (itemId) {
    document.getElementById('borrowItemId').value = itemId;
    updateBorrowHint();
  }
  document.getElementById('borrowModal').classList.add('show');
  setTimeout(() => document.getElementById('borrowerName').focus(), 200);
}

function openReturnModal() {
  document.getElementById('returnMsg').className = 'msg';
  document.getElementById('returnForm').reset();
  document.getElementById('returnTxId').value = '';
  document.getElementById('returnItemId').value = '';
  selectedReturnTx = null;
  document.getElementById('activeList').innerHTML =
    '<div class="empty-state" style="padding:1rem;font-size:0.8rem;">Type your name above</div>';
  document.getElementById('returnModal').classList.add('show');
  setTimeout(() => document.getElementById('returnName').focus(), 200);
}

function openReturnForTx(txId) {
  const tx = transactions.find(t => t.id === txId);
  if (!tx) return;
  openReturnModal();
  document.getElementById('returnName').value = tx.borrowerName || '';
  searchActiveBorrows();
  setTimeout(() => selectActiveTx(txId), 100);
}

function searchActiveBorrows() {
  const name = document.getElementById('returnName').value.trim().toLowerCase();
  const list = document.getElementById('activeList');
  if (!name || name.length < 2) {
    list.innerHTML = '<div class="empty-state" style="padding:1rem;font-size:0.8rem;">Type at least 2 letters of your name</div>';
    return;
  }
  const matches = transactions.filter(t =>
    t.type === 'BORROW' && t.status === 'ACTIVE' &&
    (t.borrowerName || '').toLowerCase().includes(name)
  );
  if (!matches.length) {
    list.innerHTML = '<div class="empty-state" style="padding:1rem;font-size:0.8rem;">No active borrows found for this name</div>';
    return;
  }
  list.innerHTML = matches.map(tx => {
    const time = new Date(tx.timestamp).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
    return `<div class="active-item" data-txid="${tx.id}" onclick="selectActiveTx('${tx.id}')">
      <div>
        <strong>${tx.itemName || tx.itemId}</strong>
        <div style="font-size:0.75rem;color:#64748b;">Qty: ${tx.quantity} · ${time} · ${tx.id}</div>
      </div>
      <span class="badge badge-amber">Active</span>
    </div>`;
  }).join('');
}

function selectActiveTx(txId) {
  const tx = transactions.find(t => t.id === txId);
  if (!tx) return;
  selectedReturnTx = tx;
  document.getElementById('returnTxId').value = tx.id;
  document.getElementById('returnItemId').value = tx.itemId;
  document.getElementById('returnQty').value = tx.quantity;
  document.getElementById('returnQty').max = tx.quantity;
  document.querySelectorAll('.active-item').forEach(el => {
    el.classList.toggle('selected', el.dataset.txid === txId);
  });
}

function closeModal(id) {
  document.getElementById(id).classList.remove('show');
}

function updateBorrowHint() {
  const id = document.getElementById('borrowItemId').value;
  const item = inventory.find(i => i.id === id);
  const hint = document.getElementById('borrowHint');
  if (item) {
    hint.textContent = `${item.available} of ${item.total} available · ${item.location || ''}`;
    document.getElementById('borrowQty').max = item.available;
  } else hint.textContent = '';
}

document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  document.getElementById('borrowItemId').addEventListener('change', updateBorrowHint);

  document.getElementById('borrowForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('borrowBtn');
    btn.disabled = true; btn.textContent = 'Submitting...';
    const data = {
      itemId: document.getElementById('borrowItemId').value,
      quantity: document.getElementById('borrowQty').value,
      borrowerName: document.getElementById('borrowerName').value.trim(),
      borrowerRole: document.getElementById('borrowerRole').value,
      department: document.getElementById('borrowerDept').value.trim(),
      purpose: document.getElementById('borrowPurpose').value.trim(),
      contact: document.getElementById('borrowContact').value.trim()
    };
    try {
      const res = await fetch('/api/borrow', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      const result = await res.json();
      const msg = document.getElementById('borrowMsg');
      if (result.success) {
        msg.className = 'msg msg-success show';
        msg.innerHTML = `✓ Borrow successful! TX: <strong>${result.transaction.id}</strong> · Remaining: ${result.remaining}`;
        setTimeout(() => { closeModal('borrowModal'); loadData(); }, 1600);
      } else {
        msg.className = 'msg msg-error show';
        msg.textContent = result.error || 'Error';
      }
    } catch (err) {
      document.getElementById('borrowMsg').className = 'msg msg-error show';
      document.getElementById('borrowMsg').textContent = 'Network error.';
    }
    btn.disabled = false; btn.textContent = 'Submit Borrow';
  });

  document.getElementById('returnForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!document.getElementById('returnItemId').value) {
      const msg = document.getElementById('returnMsg');
      msg.className = 'msg msg-error show';
      msg.textContent = 'Please select an active borrow from the list above.';
      return;
    }
    const btn = document.getElementById('returnBtn');
    btn.disabled = true; btn.textContent = 'Processing...';
    const data = {
      itemId: document.getElementById('returnItemId').value,
      quantity: document.getElementById('returnQty').value,
      condition: document.getElementById('returnCondition').value,
      transactionId: document.getElementById('returnTxId').value || null,
      notes: document.getElementById('returnNotes').value.trim()
    };
    try {
      const res = await fetch('/api/return', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      const result = await res.json();
      const msg = document.getElementById('returnMsg');
      if (result.success) {
        msg.className = 'msg msg-success show';
        msg.innerHTML = `✓ Return recorded! Available now: ${result.remaining}`;
        setTimeout(() => { closeModal('returnModal'); loadData(); }, 1600);
      } else {
        msg.className = 'msg msg-error show';
        msg.textContent = result.error || 'Error';
      }
    } catch (err) {
      document.getElementById('returnMsg').className = 'msg msg-error show';
      document.getElementById('returnMsg').textContent = 'Network error.';
    }
    btn.disabled = false; btn.textContent = 'Confirm Return';
  });

  document.getElementById('itemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = {
      id: document.getElementById('itemIdField').value.trim() || undefined,
      name: document.getElementById('itemName').value.trim(),
      category: document.getElementById('itemCategory').value.trim(),
      total: parseInt(document.getElementById('itemTotal').value, 10) || 0,
      available: parseInt(document.getElementById('itemAvailable').value || document.getElementById('itemTotal').value, 10) || 0,
      location: document.getElementById('itemLocation').value.trim()
    };
    try {
      const res = await fetch('/api/inventory', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      const result = await res.json();
      const msg = document.getElementById('adminMsg');
      if (result.success) {
        msg.className = 'msg msg-success show';
        msg.textContent = '✓ Item saved successfully';
        document.getElementById('itemForm').reset();
        document.getElementById('itemCategory').value = 'Tablet';
        document.getElementById('itemLocation').value = 'ICT Laboratory';
        loadData();
      } else {
        msg.className = 'msg msg-error show';
        msg.textContent = result.error || 'Error';
      }
    } catch (err) {
      document.getElementById('adminMsg').className = 'msg msg-error show';
      document.getElementById('adminMsg').textContent = 'Network error.';
    }
  });

  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.classList.remove('show'); });
  });

  loadData();
  setupQr();
  startLiveUpdates();

  const params = new URLSearchParams(location.search);
  if (params.get('action') === 'borrow') {
    switchTab('inventory');
    setTimeout(() => openBorrowModal(), 350);
  }
});

/* Live update: only when portal/dashboard data actually changes (SSE) */
let liveSource = null;
function startLiveUpdates() {
  if (liveSource) {
    try { liveSource.close(); } catch (e) {}
    liveSource = null;
  }
  if (typeof EventSource === 'undefined') return;
  liveSource = new EventSource('/api/events');
  liveSource.onmessage = function () {
    // skip while typing in a modal
    if (document.querySelector('.modal-overlay.show')) return;
    loadData();
  };
  liveSource.onerror = function () {
    // browser will retry EventSource automatically
  };
}

function setupQr() {
  const url = location.origin + '/portal';
  document.getElementById('borrowUrl').value = url;
  document.getElementById('mainQr').src =
    `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(url)}`;
}
function copyUrl() {
  const input = document.getElementById('borrowUrl');
  input.select();
  navigator.clipboard.writeText(input.value).then(() => alert('URL copied!')).catch(() => {
    document.execCommand('copy'); alert('URL copied!');
  });
}


/* ========== SCHOOL PROPERTIES (static 2026 inventory) ========== */
let propView = 'g11';

function setPropView(view) {
  propView = view;
  document.querySelectorAll('.prop-filter').forEach(btn => {
    const on = btn.dataset.prop === view;
    btn.style.background = on ? '#2563eb' : 'transparent';
    btn.style.color = on ? '#fff' : '';
    btn.classList.toggle('active-filter', on);
  });
  document.getElementById('propViewG11').style.display = view === 'g11' ? 'block' : 'none';
  document.getElementById('propViewG12').style.display = view === 'g12' ? 'block' : 'none';
  document.getElementById('propViewClinic').style.display = view === 'clinic' ? 'block' : 'none';
  renderSchoolProperties();
}

function cell(v) {
  if (v === null || v === undefined || v === '') return '<span style="color:#94a3b8;">—</span>';
  return v;
}

function renderSectionRows(list) {
  return list.map(r => `<tr>
    <td style="font-weight:600;white-space:nowrap;">${r.section}</td>
    <td style="text-align:center;">${r.male}</td>
    <td style="text-align:center;">${r.female}</td>
    <td style="text-align:center;font-weight:700;">${r.total}</td>
    <td style="font-size:0.82rem;">${r.adviser}</td>
    <td style="font-size:0.8rem;color:#64748b;white-space:nowrap;">${r.room}</td>
    <td style="text-align:center;">${cell(r.teacherTable)}</td>
    <td style="text-align:center;">${cell(r.teacherChair)}</td>
    <td style="text-align:center;">${cell(r.learnerChair)}</td>
    <td style="text-align:center;">${cell(r.learnerDesk)}</td>
    <td style="text-align:center;">${cell(r.electricFan)}</td>
    <td style="text-align:center;">${cell(r.whiteBoard)}</td>
    <td style="text-align:center;">${cell(r.greenBoard)}</td>
    <td style="text-align:center;">${cell(r.fluorescentLamp)}</td>
    <td style="text-align:center;">${cell(r.tv)}</td>
  </tr>`).join('');
}

function renderSchoolProperties() {
  const data = window.SCHOOL_PROPERTIES;
  if (!data) return;
  const g11 = document.getElementById('propG11Body');
  const g12 = document.getElementById('propG12Body');
  if (g11) g11.innerHTML = renderSectionRows(data.grade11);
  if (g12) g12.innerHTML = renderSectionRows(data.grade12);

  const eq = document.getElementById('clinicEquipBody');
  const med = document.getElementById('clinicMedBody');
  const sup = document.getElementById('clinicSupplyBody');
  if (eq) eq.innerHTML = data.clinic.equipment.map(i =>
    `<tr><td>${i.name}</td><td style="text-align:center;font-weight:600;">${i.qty}</td></tr>`).join('');
  if (med) med.innerHTML = data.clinic.medicine.map(i =>
    `<tr><td>${i.name}</td><td style="text-align:center;font-weight:600;">${i.qty}</td></tr>`).join('');
  if (sup) sup.innerHTML = data.clinic.supply.map(i =>
    `<tr><td>${i.name}</td><td style="text-align:center;font-weight:600;">${i.qty}</td></tr>`).join('');
}

