// ============ 全局状态 ============
let allSources = [];
let allRecords = [];
let currentMonth = getCurrentYearMonth();
let totalMonth = '';   // 顶部总资产卡当前查看月（默认 = 最近完整数据月）
let trendMode = 'total';
let chartRange = '1y';
let trendChart = null;
let historyShowCount = 3;
let categoryMonth = currentMonth;
let catPieChart = null;
let distMode = 'type';
let assetSortMode = 'pnl';
let assetMonth = currentMonth;
let assetPieChart = null;
let loanMonth = currentMonth;
let loanPieChart = null;
let monthInputTarget = null;

const TYPE_COLORS = (() => {
  const c = getThemeColors();
  return { '流动': c.流动, '基金': c.基金, '股票': c.股票 };
})();

// ============ 初始化 ============
document.addEventListener('DOMContentLoaded', async () => {
  await waitForSupabase();
  if (!(await requireAuth())) return;

  allSources = await fundApi.getSources();
  allRecords = await fundApi.getAllRecords();

  // 默认定位到最近有完整数据的月份（与首页回退策略一致），各模块可再单独切换
  const defMonth = defaultSnapshotMonth();
  totalMonth = defMonth;
  categoryMonth = defMonth;
  loanMonth = defMonth;
  assetMonth = defMonth;

  renderTotalCard();
  renderTrendChart();
  renderHistory();
  renderDistContent();
  renderLoanContent();
  renderAssetViz();
});

// ============ 工具函数 ============
function getCurrentYearMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function getPrevMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function fmtNum(n) {
  const sign = n < 0 ? '-' : '';
  return sign + Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function hexToRgb(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `${r},${g},${b}`;
}

function getMonthTotal(ym) {
  let total = 0;
  allSources.forEach(s => {
    if (s.type === '借贷') return;
    const records = allRecords.filter(r => r.sourceId === s.id && r.yearMonth === ym);
    if (records.length > 0) total += records[records.length - 1].amount;
  });
  return total;
}

function getTypeTotals(ym) {
  const totals = { '流动': 0, '基金': 0, '股票': 0 };
  allSources.forEach(s => {
    if (s.type === '借贷') return;
    const records = allRecords.filter(r => r.sourceId === s.id && r.yearMonth === ym);
    const amt = records.length > 0 ? records[records.length - 1].amount : 0;
    const t = s.type || '流动';
    if (totals[t] !== undefined) totals[t] += amt;
    else totals['流动'] += amt;
  });
  return totals;
}

function getSourceAmount(sourceId, ym) {
  const records = allRecords.filter(r => r.sourceId === sourceId && r.yearMonth === ym);
  return records.length > 0 ? records[records.length - 1].amount : 0;
}

// ============ 快照月（回退到最近有数据/完整月）辅助 ============
function distinctDataMonths() {
  return [...new Set(allRecords.map(r => r.yearMonth))].sort();
}

function isCompleteMonth(ym) {
  const active = allSources.filter(s => (s.type || '流动') !== '借贷');
  return active.length > 0 && active.every(s => allRecords.some(r => r.sourceId === s.id && r.yearMonth === ym));
}

// 顶部卡片默认月 = 真实当前月及以前最近的完整月；无完整月则退到最近有记录月；无数据则当前月
function defaultSnapshotMonth() {
  const months = distinctDataMonths().filter(m => m <= currentMonth);
  if (months.length === 0) return currentMonth;
  const desc = months.slice().reverse();
  return desc.find(isCompleteMonth) || desc[0];
}

// 涨跌对比基准月 = 严格早于 ym 的最近完整月；无则最近有记录月
function snapshotPrevOf(ym) {
  const months = distinctDataMonths().filter(m => m < ym);
  if (months.length === 0) return null;
  const desc = months.slice().reverse();
  return desc.find(isCompleteMonth) || desc[0];
}

// 某资产在 ym 时点的取值：最近一条 year_month <= ym（跨月回退）
function valueAt(sourceId, ym) {
  let best = null;
  for (const r of allRecords) {
    if (r.sourceId === sourceId && r.yearMonth <= ym) {
      if (!best || r.yearMonth > best.yearMonth) best = r;
    }
  }
  return best ? best.amount : 0;
}

function totalAt(ym) {
  let t = 0;
  allSources.forEach(s => { if ((s.type || '流动') !== '借贷') t += valueAt(s.id, ym); });
  return t;
}

function loanAt(ym) {
  let t = 0;
  allSources.forEach(s => { if ((s.type || '流动') === '借贷') t += Math.abs(valueAt(s.id, ym)); });
  return t;
}

function typeTotalsAt(ym) {
  const map = { '流动': 0, '基金': 0, '股票': 0 };
  allSources.forEach(s => {
    if ((s.type || '流动') === '借贷') return;
    const amt = valueAt(s.id, ym);
    const t = s.type || '流动';
    if (map[t] !== undefined) map[t] += amt;
    else map['流动'] += amt;
  });
  return map;
}

// 顶部卡片可选月份：有数据的月份（含当前查看月，便于弹层高亮）
function totalMonthList() {
  const list = distinctDataMonths();
  if (!list.includes(totalMonth)) list.push(totalMonth);
  return list.sort();
}

function filterByRange(data) {
  if (chartRange === 'all') return data;
  const now = new Date();
  const yearsBack = chartRange === '3y' ? 3 : 1;
  const cutoff = new Date(now.getFullYear() - yearsBack, now.getMonth() + 1, 1);
  const cutoffStr = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}`;
  return data.filter(d => d.month >= cutoffStr);
}

// ============ 总资产卡片（回退到所选数据月，支持月份切换） ============
function renderTotalCard() {
  const amountEl = document.getElementById('totalAmount');
  const pnlEl = document.getElementById('totalPnl');
  const tagsEl = document.getElementById('totalTags');
  const subEl = document.getElementById('totalSub');
  const monthTextEl = document.getElementById('totalMonthText');
  if (monthTextEl) monthTextEl.textContent = totalMonth;

  const total = totalAt(totalMonth);
  const prevM = snapshotPrevOf(totalMonth);
  const prevTotal = prevM !== null ? totalAt(prevM) : null;

  amountEl.textContent = '¥' + fmtNum(total);

  if (prevM !== null && prevTotal !== null) {
    const diff = total - prevTotal;
    pnlEl.textContent = '本月 ' + (diff >= 0 ? '+' + fmtNum(diff) : fmtNum(diff));
    pnlEl.style.color = diff >= 0 ? '#ef4444' : '#22c55e';
    pnlEl.style.display = '';
  } else {
    pnlEl.textContent = '';
    pnlEl.style.display = 'none';
  }

  if (allSources.length > 0) {
    const typeMap = typeTotalsAt(totalMonth);
    tagsEl.innerHTML = Object.entries(typeMap).map(([name, amt]) => {
      const pct = total > 0 ? ((amt / total) * 100).toFixed(1) : '0.0';
      return `<div class="asset-tag"><span style="color:${TYPE_COLORS[name]}">●</span> ${name} <span class="asset-tag-val">${pct}%</span></div>`;
    }).join('');
  } else {
    tagsEl.innerHTML = '';
  }

  const loanTotal = loanAt(totalMonth);
  if (loanTotal > 0) {
    const net = total - loanTotal;
    subEl.innerHTML = '净资产：¥' + fmtNum(net) + '&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;|&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;负债：¥' + fmtNum(loanTotal);
    subEl.style.display = '';
  } else {
    subEl.style.display = 'none';
  }
}

function changeTotalMonth(delta) {
  const list = totalMonthList();
  let idx = list.indexOf(totalMonth);
  if (idx === -1) idx = list.length - 1;
  const ni = Math.min(Math.max(idx + delta, 0), list.length - 1);
  if (ni !== idx) {
    totalMonth = list[ni];
    renderTotalCard();
  }
}

function openTotalMonthPicker() {
  if (window.MonthPicker) {
    window.MonthPicker.open({
      months: totalMonthList(),
      selected: totalMonth,
      onSelect: (ym) => { totalMonth = ym; renderTotalCard(); }
    });
  }
}

// ============ 趋势图 ============
function renderTrendChart() {
  const ctx = document.getElementById('trendChart');
  if (!ctx) return;
  if (trendChart) trendChart.destroy();

  const allMonths = [...new Set(allRecords.map(r => r.yearMonth))].sort();
  const isAmount = trendMode === 'total' || trendMode === 'net' || trendMode === 'loan';
  const showLegend = trendMode === 'category';

  let datasets, labels;

  if (trendMode === 'total') {
    const data = allMonths.map(m => ({ month: m, value: getMonthTotal(m) }));
    const filtered = filterByRange(data);
    labels = filtered.map(d => d.month);

    const canvas = ctx.getContext('2d');
    const gradient = canvas.createLinearGradient(0, 0, 0, 180);
    const primaryRgb = hexToRgb(getThemeColors().primary);
    gradient.addColorStop(0, `rgba(${primaryRgb},0.5)`);
    gradient.addColorStop(1, `rgba(${primaryRgb},0.0)`);

    datasets = [{
      data: filtered.map(d => d.value),
      borderColor: getThemeColors().primary,
      backgroundColor: gradient,
      pointBackgroundColor: getThemeColors().primary,
      fill: true, tension: 0.4, pointRadius: 2.5, borderWidth: 2.5
    }];
  } else if (trendMode === 'net') {
    const data = allMonths.map(m => {
      const pos = getMonthTotal(m);
      const loan = allSources.filter(s => s.type === '借贷').reduce((s, src) => s + Math.abs(getSourceAmount(src.id, m)), 0);
      return { month: m, value: pos - loan };
    });
    const filtered = filterByRange(data);
    labels = filtered.map(d => d.month);

    const canvas = ctx.getContext('2d');
    const gradient = canvas.createLinearGradient(0, 0, 0, 180);
    const primaryRgb = hexToRgb(getThemeColors().primary);
    gradient.addColorStop(0, `rgba(${primaryRgb},0.5)`);
    gradient.addColorStop(1, `rgba(${primaryRgb},0.0)`);

    datasets = [{
      data: filtered.map(d => d.value),
      borderColor: getThemeColors().primary,
      backgroundColor: gradient,
      pointBackgroundColor: getThemeColors().primary,
      fill: true, tension: 0.4, pointRadius: 2.5, borderWidth: 2.5
    }];
  } else if (trendMode === 'loan') {
    const data = allMonths.map(m => {
      const loan = allSources.filter(s => s.type === '借贷').reduce((s, src) => s + Math.abs(getSourceAmount(src.id, m)), 0);
      return { month: m, value: loan };
    });
    const filtered = filterByRange(data);
    labels = filtered.map(d => d.month);

    const canvas = ctx.getContext('2d');
    const gradient = canvas.createLinearGradient(0, 0, 0, 180);
    gradient.addColorStop(0, 'rgba(239,68,68,0.5)');
    gradient.addColorStop(1, 'rgba(239,68,68,0.0)');

    datasets = [{
      data: filtered.map(d => d.value),
      borderColor: '#ef4444',
      backgroundColor: gradient,
      pointBackgroundColor: '#ef4444',
      fill: true, tension: 0.4, pointRadius: 2.5, borderWidth: 2.5
    }];
  } else {
    const types = ['流动', '基金', '股票'];
    const colors = [getThemeColors().流动, getThemeColors().基金, getThemeColors().股票];
    const data = allMonths.map(m => {
      const t = getTypeTotals(m);
      const total = getMonthTotal(m);
      return {
        month: m,
        values: types.map(tp => total > 0 ? (t[tp] / total * 100) : 0)
      };
    });
    const filtered = filterByRange(data);
    labels = filtered.map(d => d.month);

    datasets = types.map((tp, i) => ({
      label: tp,
      data: filtered.map(d => d.values[i]),
      borderColor: colors[i],
      backgroundColor: 'transparent',
      pointBackgroundColor: colors[i],
      fill: false, tension: 0.4, pointRadius: 2, borderWidth: 2
    }));
  }

  trendChart = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: {
          display: showLegend, position: 'bottom',
          labels: {
            boxWidth: 10, font: { size: 10 }, padding: 8, color: '#9ca3af',
            generateLabels: (chart) => {
              return chart.data.datasets.map((ds, i) => ({
                text: ds.label,
                fillStyle: ds.borderColor,
                strokeStyle: ds.borderColor,
                fontColor: '#9ca3af',
                hidden: false,
                index: i
              }));
            }
          }
        },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              if (isAmount) return '¥' + fmtNum(ctx.raw);
              return ctx.dataset.label + '：' + ctx.raw.toFixed(2) + '%';
            }
          }
        }
      },
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 6, color: '#9ca3af', font: { size: 10 } } },
        y: {
          border: { display: false },
          grid: { color: 'rgba(148,111,178,0.08)', drawTicks: false },
          ticks: {
            color: '#9ca3af', font: { size: 10 },
            callback: v => isAmount ? ('¥' + (v >= 1000 ? (v/1000).toFixed(1) + 'k' : v)) : v.toFixed(0) + '%'
          }
        }
      }
    }
  });
}

function setTrendMode(mode) {
  trendMode = mode;
  const labels = { total: '总资产', net: '净资产', loan: '负债资产', category: '分类占比' };
  document.getElementById('trendModeBtn').innerHTML = labels[mode] + ' <i class="fa-solid fa-chevron-down"></i>';
  hideTrendDropdown();
  renderTrendChart();
}

function toggleTrendDropdown() {
  document.getElementById('trendDropdown').classList.toggle('show');
}

function hideTrendDropdown() {
  document.getElementById('trendDropdown').classList.remove('show');
}

document.addEventListener('click', e => {
  if (!e.target.closest('#trendDropdown') && !e.target.closest('#trendModeBtn')) {
    const el = document.getElementById('trendDropdown');
    if (el) el.classList.remove('show');
  }
});

function setRange(range) {
  chartRange = range;
  const labels = { '1y': '近一年', '3y': '近三年', 'all': '全部' };
  document.getElementById('rangeBtn').innerHTML = labels[range] + ' <i class="fa-solid fa-chevron-down"></i>';
  hideRangeDropdown();
  renderTrendChart();
}

function toggleRangeDropdown() {
  document.getElementById('rangeDropdown').classList.toggle('show');
}

function hideRangeDropdown() {
  document.getElementById('rangeDropdown').classList.remove('show');
}

document.addEventListener('click', e => {
  if (!e.target.closest('.dropdown-wrap')) hideRangeDropdown();
});

// ============ 历史记录 ============
function renderHistory() {
  const container = document.getElementById('historyContent');
  const months = [...new Set(allRecords.map(r => r.yearMonth))].sort().reverse();

  let data = months.map(m => {
    const total = getMonthTotal(m);
    return { month: m, total };
  });

  if (data.length === 0) {
    container.innerHTML = '<div class="empty-hint"><i class="fa-solid fa-inbox"></i>暂无记录</div>';
    return;
  }

  const show = data.slice(0, historyShowCount);
  const hasMore = data.length > historyShowCount;

  container.innerHTML = `
    <table class="history-table">
      <thead><tr><th>时间</th><th>金额</th><th>收支</th><th>环比</th></tr></thead>
      <tbody>${show.map((d, i) => {
        const next = data[i + 1];
        let diff = '-', diffColor = '';
        let mom = '-';
        if (next) {
          const dv = d.total - next.total;
          diff = dv >= 0 ? '+' + fmtNum(dv) : fmtNum(dv);
          diffColor = dv >= 0 ? '#ef4444' : '#22c55e';
          mom = (next.total > 0 ? ((dv / next.total) * 100).toFixed(1) : '0.0') + '%';
          mom = (dv >= 0 ? '+' : '') + mom;
        }
        return `<tr>
          <td>${d.month}</td>
          <td class="mono">¥${fmtNum(d.total)}</td>
          <td class="mono" style="color:${diffColor}">${diff}</td>
          <td class="mono" style="color:${diffColor}">${mom}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>
    ${hasMore ? '<button class="more-btn" onclick="showMoreHistory()">更多</button>' : ''}
  `;
}

function showMoreHistory() {
  historyShowCount += 6;
  renderHistory();
}

// ============ 资产分布 ============
function renderDistContent() {
  document.getElementById('catMonthText').textContent = categoryMonth;
  const container = document.getElementById('distContent');
  if (distMode === 'type') {
    renderDistType(container);
  } else {
    renderDistAsset(container);
  }
}

function renderDistType(container) {
  const typeTotals = getTypeTotals(categoryMonth);
  const total = getMonthTotal(categoryMonth);
  const labels = Object.keys(typeTotals);
  const values = Object.values(typeTotals);
  const colors = labels.map(t => TYPE_COLORS[t]);

  // 自定义插件：画引线 + 标注文字 + 横线分隔
  const catLabelPlugin = {
    id: 'catLabelPlugin',
    afterDraw(chart) {
      const meta = chart.getDatasetMeta(0);
      const { ctx } = chart;
      const chartArea = chart.chartArea;
      const centerX = (chartArea.left + chartArea.right) / 2;
      const centerY = (chartArea.top + chartArea.bottom) / 2;

      meta.data.forEach((arc, i) => {
        const angle = (arc.startAngle + arc.endAngle) / 2;
        const outerR = arc.outerRadius;
        const val = values[i];
        const pct = total > 0 ? (val / total * 100).toFixed(0) : 0;
        const label = labels[i];

        const sx = centerX + Math.cos(angle) * outerR;
        const sy = centerY + Math.sin(angle) * outerR;
        const lineLen = 14;
        const ex = centerX + Math.cos(angle) * (outerR + lineLen);
        const ey = centerY + Math.sin(angle) * (outerR + lineLen);

        ctx.save();

        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.strokeStyle = '#ccc';
        ctx.lineWidth = 1;
        ctx.stroke();

        const isRight = Math.cos(angle) >= 0;
        const gap = 4;

        const horizEndX = isRight ? ex + gap : ex - gap;
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(horizEndX, ey);
        ctx.strokeStyle = '#ccc';
        ctx.lineWidth = 1;
        ctx.stroke();

        const textX = isRight ? horizEndX + 3 : horizEndX - 3;
        const line1 = '¥' + fmtNum(val);
        const line2 = label + '  ' + pct + '%';

        ctx.textBaseline = 'middle';
        ctx.textAlign = isRight ? 'left' : 'right';

        ctx.font = '500 11px "JetBrains Mono", monospace';
        const w1 = ctx.measureText(line1).width;
        ctx.font = '500 10px Outfit, sans-serif';
        const w2 = ctx.measureText(line2).width;
        const lineW = Math.max(w1, w2) + 8;

        ctx.font = '500 11px "JetBrains Mono", monospace';
        ctx.fillStyle = '#666';
        ctx.fillText(line1, textX, ey - 8);

        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex + (isRight ? lineW : -lineW), ey);
        ctx.strokeStyle = '#ccc';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.font = '500 10px Outfit, sans-serif';
        ctx.fillStyle = '#999';
        ctx.fillText(line2, textX, ey + 9);

        ctx.restore();
      });
    }
  };

  if (catPieChart) catPieChart.destroy();
  container.innerHTML = '<div class="chart-wrap" style="height:280px;"><canvas id="catPieChart"></canvas></div><div style="height:0;"></div><div class="cat-changes" id="catChanges"></div>';
  const ctx = document.getElementById('catPieChart');

  catPieChart = new Chart(ctx, {
    type: 'doughnut',
    data: { labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 0 }] },
    plugins: [catLabelPlugin],
    options: {
      responsive: true, maintainAspectRatio: false,
      cutout: '60%',
      layout: { padding: { top: 40, bottom: 40, left: 60, right: 60 } },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { title: () => '', label: (ctx) => ctx.label + '：¥' + fmtNum(ctx.raw) } }
      }
    }
  });

  const prevTypeTotals = getTypeTotals(getPrevMonth(categoryMonth));
  const prevTotal = getMonthTotal(getPrevMonth(categoryMonth));

  document.getElementById('catChanges').innerHTML = labels.map((tp, i) => {
    const cur = values[i];
    const prev = prevTypeTotals[tp] || 0;
    const diff = cur - prev;
    const pctChange = prev > 0 ? (diff / prev * 100).toFixed(1) : '0.0';
    const arrow = diff > 0.1 ? '↑' : diff < -0.1 ? '↓' : '→';
    const color = diff > 0.1 ? '#ef4444' : diff < -0.1 ? '#22c55e' : '#9ca3af';
    const typeColor = TYPE_COLORS[tp];
    return `<div class="cat-change">
      <div class="cat-change-name"><span class="cat-dot" style="background:${typeColor}"></span>${tp}</div>
      <div class="cat-change-val" style="color:${color}">${diff >= 0 ? '+' + fmtNum(diff) : fmtNum(diff)}</div>
      <div class="cat-change-pct" style="color:${color}">${arrow}${pctChange}%</div>
    </div>`;
  }).join('');
}

function renderDistAsset(container) {
  const COLORS = getThemeColors().chart;

  const items = allSources.filter(s => s.type !== '借贷').map((s, i) => ({
    name: s.name,
    amount: getSourceAmount(s.id, categoryMonth),
    color: COLORS[i % COLORS.length]
  })).filter(i => i.amount > 0).sort((a, b) => b.amount - a.amount);

  const total = items.reduce((s, i) => s + i.amount, 0);

  container.innerHTML = `
    <div style="display:flex;gap:20px;align-items:center;justify-content:flex-start;padding:4px 0 4px 0;">
      <div style="flex:0 0 200px;height:200px;margin-left:-24px;"><canvas id="distAssetCanvas"></canvas></div>
      <div style="display:flex;flex-direction:column;gap:14px;">
        ${items.map(item => {
          const pct = total > 0 ? (item.amount / total * 100).toFixed(1) : '0.0';
          return `<div style="display:flex;align-items:center;gap:8px;">
            <span style="width:10px;height:10px;border-radius:2px;background:${item.color};flex-shrink:0;"></span>
            <span style="font-size:0.78rem;color:#666;">${item.name}</span>
            <span style="font-size:0.72rem;color:#b0a4c4;">${pct}%</span>
          </div>`;
        }).join('')}
      </div>
    </div>
  `;

  if (assetPieChart) assetPieChart.destroy();
  const pieCtx = document.getElementById('distAssetCanvas');

  assetPieChart = new Chart(pieCtx, {
    type: 'doughnut',
    data: {
      labels: items.map(i => i.name),
      datasets: [{
        data: items.map(i => i.amount),
        backgroundColor: items.map(i => i.color),
        borderWidth: 0
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      cutout: '55%',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: () => '',
            label: (ctx) => {
              const item = items[ctx.dataIndex];
              return item.name + '：¥' + fmtNum(ctx.raw);
            }
          }
        }
      }
    }
  });
}

// ============ 负债情况 ============
function renderLoanContent() {
  document.getElementById('loanMonthText').textContent = loanMonth;
  const container = document.getElementById('loanContent');

  const loanSources = allSources.filter(s => s.type === '借贷');
  const loanItems = loanSources.map(s => ({
    name: s.name,
    amount: Math.abs(getSourceAmount(s.id, loanMonth))
  })).filter(i => i.amount > 0).sort((a, b) => b.amount - a.amount);

  const loanTotal = loanItems.reduce((s, i) => s + i.amount, 0);

  if (loanItems.length === 0 || loanTotal === 0) {
    container.innerHTML = '<div class="empty-hint"><i class="fa-solid fa-shield-halved"></i>您没有负债情况</div>';
    return;
  }

  const posTotal = getMonthTotal(loanMonth);

  container.innerHTML = '<div class="chart-wrap" style="height:220px;"><canvas id="loanPieChart"></canvas></div><div class="cat-changes" id="loanChanges"></div>';

  if (loanPieChart) loanPieChart.destroy();
  const ctx = document.getElementById('loanPieChart');

  const chartTotal = posTotal + loanTotal;
  const loanPct = chartTotal > 0 ? (loanTotal / chartTotal * 100).toFixed(1) : '0.0';

  const loanCenterPlugin = {
    id: 'loanCenterPlugin',
    afterDraw(chart) {
      const { ctx, chartArea } = chart;
      const cx = (chartArea.left + chartArea.right) / 2;
      const cy = (chartArea.top + chartArea.bottom) / 2;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillStyle = '#ef4444';
      ctx.fillText(loanPct + '%', cx, cy - 8);
      ctx.font = '500 11px Outfit, sans-serif';
      ctx.fillStyle = '#999';
      ctx.fillText('负债占比', cx, cy + 14);
      ctx.restore();
    }
  };

  loanPieChart = new Chart(ctx, {
    type: 'doughnut',
    plugins: [loanCenterPlugin],
    data: {
      labels: ['正资产', '负债'],
      datasets: [{
        data: [posTotal, loanTotal],
        backgroundColor: [getThemeColors().primary, '#ef4444'],
        borderWidth: 0
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      cutout: '60%',
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: () => '',
            label: (ctx) => {
              const pct = chartTotal > 0 ? (ctx.raw / chartTotal * 100).toFixed(1) : '0.0';
              return ctx.label + '：¥' + fmtNum(ctx.raw) + ' (' + pct + '%)';
            }
          }
        }
      }
    }
  });

  document.getElementById('loanChanges').innerHTML = loanItems.map(item => {
    const pct = loanTotal > 0 ? (item.amount / loanTotal * 100).toFixed(1) : '0.0';
    return `<div class="cat-change">
      <div class="cat-change-name"><span class="cat-dot" style="background:#ef4444"></span>${item.name}</div>
      <div class="cat-change-val" style="color:#ef4444">¥${fmtNum(item.amount)}</div>
      <div class="cat-change-pct" style="color:#ef4444">${pct}%</div>
    </div>`;
  }).join('');
}

function changeLoanMonth(delta) {
  const [y, m] = loanMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  const newMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  if (newMonth > currentMonth) {
    alert('不能选择未来的时间');
    return;
  }
  loanMonth = newMonth;
  renderLoanContent();
}

function changeCatMonth(delta) {
  const [y, m] = categoryMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  const newMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  if (newMonth > currentMonth) {
    alert('不能选择未来的时间');
    return;
  }
  categoryMonth = newMonth;
  renderDistContent();
}

function setDistMode(mode) {
  distMode = mode;
  document.getElementById('distModeBtn').innerHTML = (mode === 'type' ? '按大类' : '按小类') + ' <i class="fa-solid fa-chevron-down"></i>';
  document.getElementById('distDropdown').classList.remove('show');
  renderDistContent();
}

function toggleDistDropdown() {
  document.getElementById('distDropdown').classList.toggle('show');
}

document.addEventListener('click', e => {
  if (!e.target.closest('#distDropdown') && !e.target.closest('#distModeBtn')) {
    const el = document.getElementById('distDropdown');
    if (el) el.classList.remove('show');
  }
});

// ============ 资产详情（排行榜） ============
function renderAssetViz() {
  document.getElementById('assetMonthText').textContent = assetMonth;
  const container = document.getElementById('vizContent');
  if (allSources.length === 0) {
    container.innerHTML = '<div class="empty-hint"><i class="fa-solid fa-chart-pie"></i>暂无资产</div>';
    return;
  }
  renderAssetBar(container);
}

function renderAssetBar(container) {
  const items = allSources.map(s => {
    const amount = getSourceAmount(s.id, assetMonth);
    const prevAmount = getSourceAmount(s.id, getPrevMonth(assetMonth));
    const pnl = amount - prevAmount;
    return { id: s.id, name: s.name, icon: s.icon || 'fa-solid fa-wallet', amount, pnl };
  });

  if (assetSortMode === 'amount') {
    items.sort((a, b) => b.amount - a.amount);
  } else {
    // 按收支排序：正数在前（大到小），负数在后（亏得少的在上）
    items.sort((a, b) => {
      if (a.pnl >= 0 && b.pnl < 0) return -1;
      if (a.pnl < 0 && b.pnl >= 0) return 1;
      return b.pnl - a.pnl;
    });
  }

  // 计算柱形宽度
  let barWidths = [];
  if (assetSortMode === 'amount') {
    const positives = items.filter(i => i.amount > 0);
    const maxAmount = positives.length > 0 ? positives[0].amount : 1;
    barWidths = items.map(i => i.amount > 0 ? (maxAmount > 0 ? (i.amount / maxAmount * 100) : 0) : 0);
  } else {
    // 按收支：正数组和负数组分别计算，正数组最大100%，负数组亏损最多100%
    const positives = items.filter(i => i.pnl >= 0);
    const negatives = items.filter(i => i.pnl < 0);
    const maxPos = positives.length > 0 ? positives[0].pnl : 0;
    const maxNeg = negatives.length > 0 ? Math.abs(negatives[negatives.length - 1].pnl) : 0;

    barWidths = items.map(i => {
      if (i.pnl >= 0) return maxPos > 0 ? (i.pnl / maxPos * 100) : 0;
      else return maxNeg > 0 ? (Math.abs(i.pnl) / maxNeg * 100) : 0;
    });
  }

  container.style.height = 'auto';
  container.innerHTML = `
    <div class="bar-list">
      ${items.map((item, idx) => {
        let bgClass, barColor;
        const isNegAmount = assetSortMode === 'amount' && item.amount < 0;
        if (isNegAmount) {
          bgClass = '';
          barColor = '';
        } else if (assetSortMode === 'amount') {
          bgClass = 'flat';
          barColor = '#d8c6e8';
        } else {
          if (item.pnl > 0) { bgClass = 'positive'; barColor = 'rgba(239,68,68,0.12)'; }
          else if (item.pnl < 0) { bgClass = 'negative'; barColor = 'rgba(34,197,94,0.12)'; }
          else { bgClass = 'flat'; barColor = 'rgba(156,163,175,0.08)'; }
        }
        const pnlColor = item.pnl > 0 ? '#ef4444' : item.pnl < 0 ? '#22c55e' : '#9ca3af';
        const nameColor = isNegAmount ? '#ef4444' : '';
        const nameWeight = isNegAmount ? 'font-weight:600;' : '';
        return `<div class="bar-row">
          ${bgClass ? `<div class="bar-bg ${bgClass}" style="width:${barWidths[idx]}%"></div>` : ''}
          <div class="bar-name" style="color:${nameColor};${nameWeight}"><i class="${item.icon}" style="margin-right:15px;opacity:${isNegAmount ? '1' : '0.6'};"></i>${item.name}</div>
          <div class="bar-amount">¥${fmtNum(item.amount)}</div>
          <div class="bar-pnl" style="color:${pnlColor}">${item.pnl >= 0 ? '+' + fmtNum(item.pnl) : fmtNum(item.pnl)}</div>
        </div>`;
      }).join('')}
    </div>
  `;
}

function setAssetSort(mode) {
  assetSortMode = mode;
  document.getElementById('sortModeBtn').innerHTML = (mode === 'pnl' ? '按收支' : '按金额') + ' <i class="fa-solid fa-chevron-down"></i>';
  document.getElementById('sortDropdown').classList.remove('show');
  renderAssetViz();
}

function toggleSortDropdown() {
  document.getElementById('sortDropdown').classList.toggle('show');
}

document.addEventListener('click', e => {
  if (!e.target.closest('#sortDropdown') && !e.target.closest('#sortModeBtn')) {
    const el = document.getElementById('sortDropdown');
    if (el) el.classList.remove('show');
  }
});

function changeAssetMonth(delta) {
  const [y, m] = assetMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  const newMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  if (newMonth > currentMonth) {
    alert('不能选择未来的时间');
    return;
  }
  assetMonth = newMonth;
  renderAssetViz();
}

// ============ 月份选择弹窗 ============
function showMonthInput(target) {
  monthInputTarget = target;
  const current = target === 'cat' ? categoryMonth : target === 'loan' ? loanMonth : assetMonth;
  const [y, m] = current.split('-').map(Number);

  const curYear = new Date().getFullYear();
  const years = [];
  for (let yr = curYear; yr >= curYear - 10; yr--) years.push(yr);
  const months = [1,2,3,4,5,6,7,8,9,10,11,12];

  renderWheel('yearWheel', years, y, 'year');
  renderWheel('monthWheel', months, m, 'month');
  document.getElementById('monthInputOverlay').classList.add('show');
}

function renderWheel(containerId, items, selected, type) {
  const container = document.getElementById(containerId);
  // 前后各加一个占位项，确保首尾都能居中
  const pad = '<div class="picker-pad"></div>';
  container.innerHTML = pad + items.map(item => {
    const val = type === 'month' ? String(item).padStart(2, '0') : item;
    const isActive = item === selected;
    return `<div class="picker-item ${isActive ? 'active' : ''}" data-value="${item}">${type === 'month' ? val + '月' : val + '年'}</div>`;
  }).join('') + pad;

  // 滚动到选中项
  const activeEl = container.querySelector('.picker-item.active');
  if (activeEl) {
    setTimeout(() => {
      container.scrollTop = activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
    }, 50);
  }

  // 监听滚动（替换innerHTML不会清除容器上的事件监听器，用标记防重复）
  if (!container._hasScrollListener) {
    container._hasScrollListener = true;
    container.addEventListener('scroll', () => {
      const allItems = container.querySelectorAll('.picker-item[data-value]');
      const center = container.scrollTop + container.clientHeight / 2;
      let closest = allItems[0];
      let minDist = Infinity;
      allItems.forEach(item => {
        const dist = Math.abs(item.offsetTop + item.clientHeight / 2 - center);
        if (dist < minDist) { minDist = dist; closest = item; }
      });
      allItems.forEach(item => item.classList.remove('active'));
      if (closest) closest.classList.add('active');
    });
  }
}

function hideMonthInput() {
  document.getElementById('monthInputOverlay').classList.remove('show');
  monthInputTarget = null;
}

function confirmMonthInput() {
  const yearEl = document.querySelector('#yearWheel .active');
  const monthEl = document.querySelector('#monthWheel .active');
  if (!yearEl || !monthEl) return;

  const y = parseInt(yearEl.dataset.value);
  const m = parseInt(monthEl.dataset.value);
  const newMonth = `${y}-${String(m).padStart(2, '0')}`;

  if (newMonth > currentMonth) {
    alert('不能选择未来的时间');
    return;
  }

  if (monthInputTarget === 'cat') {
    categoryMonth = newMonth;
    renderDistContent();
  } else if (monthInputTarget === 'loan') {
    loanMonth = newMonth;
    renderLoanContent();
  } else {
    assetMonth = newMonth;
    renderAssetViz();
  }

  hideMonthInput();
}

document.getElementById('monthInputOverlay').addEventListener('click', e => {
  if (e.target === e.currentTarget) hideMonthInput();
});
