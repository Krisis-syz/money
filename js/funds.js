// ============ 全局状态 ============
let allSources = [];
let allRecords = [];
let currentMonth = getCurrentYearMonth();   // 真实当前月（不可选未来，首页角标基准）
let recordMonth = getCurrentYearMonth();    // 记录页当前所选月份（默认本月，可选历史）
let sortAsc = true;
let longPressTimer = null;
let longPressSourceId = null;
let currentPage = 'assets';
let userNote = '';

const COLORS = getThemeColors().chart;
const ICONS = ['fa-solid fa-wallet', 'fa-solid fa-landmark', 'fa-solid fa-credit-card', 'fa-solid fa-piggy-bank', 'fa-solid fa-chart-line', 'fa-solid fa-coins', 'fa-solid fa-building-columns', 'fa-solid fa-money-bill-wave'];

// ============ 初始化 ============
document.addEventListener('DOMContentLoaded', async () => {
  // 立即处理跳转，防止闪烁
  const switchTo = sessionStorage.getItem('switchTo');
  if (switchTo) {
    sessionStorage.removeItem('switchTo');
    if (switchTo === 'history') {
      document.getElementById('assetGrid').style.display = 'none';
      document.querySelector('.section-header').style.display = 'none';
      document.getElementById('recordSection').style.display = '';
      document.getElementById('totalCard').style.display = 'none';
      currentPage = 'history';
      const selected = sessionStorage.getItem('recordMonth');
      sessionStorage.removeItem('recordMonth');
      if (AssetReport.validMonth(selected) && selected <= currentMonth) recordMonth = selected;
    }
  }

  await waitForSupabase();
  if (!(await requireAuth())) return;
  await loadAllData();

  if (switchTo === 'history') {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(n => n.classList.remove('active'));
    navItems[1].classList.add('active');
    renderRecordPage();
  } else if (switchTo === 'ai') {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(n => n.classList.remove('active'));
    navItems[2].classList.add('active');
    currentPage = 'ai';
  } else {
    renderAssets();
  }

  if (location.hash === '#openAdd') {
    history.replaceState(null, '', location.pathname);
    showAddModal();
  }
});

async function loadAllData() {
  try {
    allSources = await fundApi.getSources();
    allRecords = await fundApi.getAllRecords();
    userNote = await fundApi.getNote();
    updateRecordBadge();
  } catch (e) {
    console.error('加载数据失败:', e);
  }
}

function updateRecordBadge() {
  const badge = document.getElementById('recordBadge');
  if (!badge) return;
  let unfilled = 0;
  allSources.forEach(s => {
    const has = allRecords.some(r => r.sourceId === s.id && r.yearMonth === currentMonth);
    if (!has) unfilled++;
  });
  if (unfilled > 0) {
    badge.textContent = unfilled;
    badge.style.display = '';
  } else {
    badge.style.display = 'none';
  }
}

// ============ 渲染资产 ============
function renderAssets() {
  renderTotalCard();
  renderAssetGrid();
}

function renderTotalCard() {
  document.getElementById('homeTitle').textContent = '我的资产';
  const amountEl = document.getElementById('totalAmount');
  const pnlEl = document.getElementById('monthPnl');
  const tagsEl = document.getElementById('totalTags');
  const loanEl = document.getElementById('totalLoan');
  const monthEl = document.getElementById('dataMonth');

  const sm = snapshotMonth();
  document.getElementById('reportLink').href = sm ? 'ai.html?month=' + sm : 'ai.html';
  if (!sm) {
    amountEl.childNodes[0].textContent = '¥0.00';
    if (monthEl) monthEl.textContent = '暂无数据';
    pnlEl.textContent = '';
    pnlEl.style.color = '';
    pnlEl.style.display = 'none';
    if (tagsEl) tagsEl.innerHTML = '';
    if (loanEl) loanEl.style.display = 'none';
    return;
  }

  const total = totalAt(sm);
  const prevM = snapshotPrev(sm);
  const prevTotal = prevM ? totalAt(prevM) : null;

  amountEl.childNodes[0].textContent = '¥' + fmtNum(total);
  if (monthEl) monthEl.textContent = sm;

  if (prevM && prevTotal !== null) {
    const diff = total - prevTotal;
    pnlEl.textContent = '较 ' + prevM + ' ' + (diff >= 0 ? '+' + fmtNum(diff) : fmtNum(diff));
    pnlEl.style.display = '';
  } else {
    pnlEl.textContent = '';
    pnlEl.style.color = '';
    pnlEl.style.display = 'none';
  }

  // 资产大类标签（排除借贷）
  if (allSources.length === 0) {
    if (tagsEl) tagsEl.innerHTML = '';
    return;
  }

  const typeMap = { '流动': 0, '基金': 0, '股票': 0 };
  const themeColors = getThemeColors();
  const typeColors = { '流动': themeColors.流动, '基金': themeColors.基金, '股票': themeColors.股票 };
  allSources.forEach(s => {
    if (s.type === '借贷') return;
    const amt = valueAt(s.id, sm);
    const t = s.type || '流动';
    if (typeMap[t] !== undefined) typeMap[t] += amt;
    else typeMap['流动'] += amt;
  });

  const strip = total > 0 && Object.values(typeMap).every(value => value >= 0)
    ? '<div class="weight-strip">' + Object.entries(typeMap).filter(([, value]) => value > 0)
      .map(([name, value]) => `<span style="background:${typeColors[name]};flex:${value}"></span>`).join('') + '</div>'
    : '';
  tagsEl.innerHTML = strip + Object.entries(typeMap).map(([name, amt]) => {
    const pct = total > 0 ? ((amt / total) * 100).toFixed(1) : '0.0';
    return `<div class="total-tag"><span class="total-tag-dot" style="background:${typeColors[name]}"></span>${name} ${pct}%</div>`;
  }).join('');

  // 借贷总额
  let loanTotal = 0;
  allSources.forEach(s => {
    if (s.type === '借贷') loanTotal += Math.abs(valueAt(s.id, sm));
  });
  if (loanTotal > 0) {
    loanEl.textContent = '负债 ¥' + fmtNum(loanTotal) + '  ·  净资产 ¥' + fmtNum(total - loanTotal);
    loanEl.style.display = '';
  } else {
    loanEl.style.display = 'none';
  }
}

function accountIcon(item) {
  const paths = {
    流动: 'M4 6V4l14-2v4M3 6h18v15H3zM21 12h-7v4h7',
    基金: 'M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8',
    股票: 'M3 18 10 11l4 4 7-9m-7 0h7v7',
    借贷: 'M3 5h18v14H3zM3 10h18M6 15h4'
  };
  const path = Object.hasOwn(paths, item.type) ? paths[item.type] : paths.流动;
  const icon = /^[\w -]+$/.test(item.icon || '') ? item.icon : 'fa-solid fa-wallet';
  return `<i class="${icon}"></i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
}

document.fonts.ready.then(() => {
  if ([...document.fonts].some(font => font.family.includes('Font Awesome') && font.status === 'loaded')) {
    document.body.classList.add('icons-ready');
  }
});

function renderAssetGrid() {
  const grid = document.getElementById('assetGrid');

  if (allSources.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><i class="fa-solid fa-wallet"></i><p>还没有资产，点击 + 添加</p></div>`;
    return;
  }

  const sm = snapshotMonth();
  const prevM = sm ? snapshotPrev(sm) : null;

  const items = allSources.map((s, i) => {
    const total = sm ? valueAt(s.id, sm) : 0;
    const prev = prevM ? valueAt(s.id, prevM) : null;
    let pnlClass = 'flat', pnlText = '';
    if (prev !== null) {
      const diff = total - prev;
      pnlClass = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
      pnlText = diff >= 0 ? '+' + fmtNum(diff) : fmtNum(diff);
    }
    return { ...s, total, pnlClass, pnlText, color: COLORS[i % COLORS.length], icon: s.icon || ICONS[i % ICONS.length], idx: i };
  });

  if (sortAsc) items.sort((a, b) => b.total - a.total);
  else items.sort((a, b) => a.total - b.total);

  grid.innerHTML = items.map(item => `
    <div class="asset-card" data-id="${item.id}" onclick="handleCardClick('${item.id}')" onmousedown="startLongPress('${item.id}')" onmouseup="cancelLongPress()" onmouseleave="cancelLongPress()" ontouchstart="startLongPress('${item.id}')" ontouchend="cancelLongPress()" ontouchcancel="cancelLongPress()" style="cursor:pointer;">
      <div class="asset-info">
        <div class="asset-top-row">
          <div class="asset-name">${AssetReport.escape(item.name)}</div>
          <div class="asset-pnl ${item.pnlClass}">${item.pnlText}</div>
        </div>
        <div class="asset-amount">¥${fmtNum(item.total)}</div>
      </div>
      <div class="asset-icon" style="background:${item.color}18;color:${item.color};">
        ${accountIcon(item)}
      </div>
    </div>
  `).join('');
}

// ============ 排序 ============
function toggleSort() {
  sortAsc = !sortAsc;
  document.getElementById('sortBtn').textContent = sortAsc ? '金额 ↓' : '金额 ↑';
  renderAssetGrid();
}

// ============ 新增/删除 ============
function showAddModal() {
  document.getElementById('addModal').classList.add('show');
  const inp = document.getElementById('addModalInput');
  inp.value = '';
  setTimeout(() => inp.focus(), 100);
}

function hideAddModal() { document.getElementById('addModal').classList.remove('show'); }

document.getElementById('addModal').addEventListener('click', e => { if (e.target === e.currentTarget) hideAddModal(); });
document.getElementById('addModalInput').addEventListener('keydown', e => { if (e.key === 'Enter') confirmAddSource(); });

async function confirmAddSource() {
  const inp = document.getElementById('addModalInput');
  const typeEl = document.getElementById('addModalType');
  const name = inp.value.trim();
  if (!name) return;
  try {
    const icon = guessIcon(name);
    await fundApi.addSource(name, typeEl.value, icon);
    allSources = await fundApi.getSources();
    hideAddModal();
    renderAssets();
  } catch (e) { alert('添加失败: ' + e.message); }
}

// ============ 底部导航 ============
function switchPage(page, el) {
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  if (el) el.classList.add('active');
  else if (event && event.currentTarget) event.currentTarget.classList.add('active');
  currentPage = page;

  const assetGrid = document.getElementById('assetGrid');
  const sectionHeader = document.querySelector('.section-header');
  const recordSection = document.getElementById('recordSection');
  const totalCard = document.getElementById('totalCard');

  if (page === 'assets') {
    assetGrid.style.display = '';
    sectionHeader.style.display = '';
    recordSection.style.display = 'none';
    totalCard.style.display = '';
    renderAssets();
  } else if (page === 'history') {
    assetGrid.style.display = 'none';
    sectionHeader.style.display = 'none';
    recordSection.style.display = '';
    totalCard.style.display = 'none';
    renderRecordPage();
  } else {
    assetGrid.style.display = '';
    sectionHeader.style.display = '';
    recordSection.style.display = 'none';
    totalCard.style.display = '';
  }
}

// ============ 长按检测 ============
function startLongPress(id) {
  cancelLongPress();
  longPressTimer = setTimeout(() => {
    longPressSourceId = id;
    showActionModal(id);
  }, 500);
}

function cancelLongPress() {
  if (longPressTimer) {
    clearTimeout(longPressTimer);
    longPressTimer = null;
  }
}

let cardClickBlocked = false;

function handleCardClick(id) {
  if (cardClickBlocked) { cardClickBlocked = false; return; }
  location.href = 'detail.html?id=' + id;
}

// ============ 长按操作弹窗 ============
function showActionModal(id) {
  cardClickBlocked = true;
  const source = allSources.find(s => s.id === id);
  if (!source) return;
  document.getElementById('actionTitle').textContent = source.name;
  document.getElementById('actionModal').classList.add('show');
}

function hideActionModal() {
  document.getElementById('actionModal').classList.remove('show');
  longPressSourceId = null;
}

document.getElementById('actionModal').addEventListener('click', e => { if (e.target === e.currentTarget) hideActionModal(); });

// ============ 修改类别弹窗 ============
function showEditModal() {
  const id = longPressSourceId;
  hideActionModal();
  const source = allSources.find(s => s.id === id);
  if (!source) return;
  longPressSourceId = id;
  document.getElementById('editModalInput').value = source.name;
  document.getElementById('editModalType').value = source.type || '流动';
  document.getElementById('editModal').classList.add('show');
  setTimeout(() => document.getElementById('editModalInput').focus(), 100);
}

function hideEditModal() {
  document.getElementById('editModal').classList.remove('show');
  longPressSourceId = null;
}

document.getElementById('editModal').addEventListener('click', e => { if (e.target === e.currentTarget) hideEditModal(); });
document.getElementById('editModalInput').addEventListener('keydown', e => { if (e.key === 'Enter') confirmEditSource(); });

async function confirmEditSource() {
  const name = document.getElementById('editModalInput').value.trim();
  const type = document.getElementById('editModalType').value;
  if (!name || !longPressSourceId) return;
  try {
    await fundApi.updateSource(longPressSourceId, name, type);
    allSources = await fundApi.getSources();
    hideEditModal();
    renderAssets();
  } catch (e) { alert('修改失败: ' + e.message); }
}

// ============ 删除类别弹窗 ============
function showDeleteModal() {
  const id = longPressSourceId;
  hideActionModal();
  const source = allSources.find(s => s.id === id);
  if (!source) return;
  longPressSourceId = id;
  document.getElementById('deleteModalText').textContent = `确定要删除"${source.name}"吗？删除后相关记录也会被删除。`;
  document.getElementById('deleteModal').classList.add('show');
}

function hideDeleteModal() {
  document.getElementById('deleteModal').classList.remove('show');
  longPressSourceId = null;
}

document.getElementById('deleteModal').addEventListener('click', e => { if (e.target === e.currentTarget) hideDeleteModal(); });

async function confirmDeleteSource() {
  if (!longPressSourceId) return;
  try {
    await fundApi.deleteSource(longPressSourceId);
    allSources = await fundApi.getSources();
    allRecords = allRecords.filter(r => r.sourceId !== longPressSourceId);
    hideDeleteModal();
    renderAssets();
  } catch (e) { alert('删除失败: ' + e.message); }
}

// ============ 记录页面 ============
function renderRecordPage() {
  document.getElementById('homeTitle').textContent = '余额记录';
  document.getElementById('reportLink').href = 'ai.html?month=' + recordMonth;
  const container = document.getElementById('recordSection');
  if (allSources.length === 0) {
    container.innerHTML = '<div class="empty-state"><i class="fa-solid fa-pen-to-square"></i><p>请先添加资产</p></div>';
    return;
  }

  const items = allSources.map(s => {
    const records = allRecords.filter(r => r.sourceId === s.id && r.yearMonth === recordMonth);
    const hasRecord = records.length > 0;
    const amount = hasRecord ? records[records.length - 1].amount : '';
    return { ...s, hasRecord, amount };
  });

  const isBackfill = recordMonth < currentMonth;
  container.innerHTML = `
    <div class="record-section">
      <div class="record-header">
        <div class="record-title">${isBackfill ? '历史记录' : '本月记录'}</div>
        <div class="record-month-nav">
          <button class="record-month-btn" onclick="changeRecordMonth(-1)">‹</button>
          <span class="record-month-select" onclick="openRecordMonthPicker()">${recordMonth}</span>
          <button class="record-month-btn" onclick="changeRecordMonth(1)">›</button>
        </div>
      </div>
      <div class="record-progress" id="recordProgress"></div>
      <div class="record-grid">
        ${items.map(item => `
          <div class="record-card">
            <div class="record-card-top">
              <div class="record-card-icon">${accountIcon(item)}</div>
              <div class="record-status ${item.hasRecord ? 'filled' : 'empty'}">${item.hasRecord ? '已填写' : '未填写'}</div>
            </div>
            <div class="record-card-name">${AssetReport.escape(item.name)}</div>
            <input type="text" class="record-input" data-id="${item.id}" placeholder="¥0.00" value="${item.amount !== '' ? item.amount : ''}" readonly inputmode="none" onfocus="this.blur()">
          </div>
        `).join('')}
      </div>
      <button class="save-record-btn" onclick="saveMonthRecords()">保存记录</button>
    </div>
  `;
  updateProgress();
}

function updateProgress() {
  const inputs = [...document.querySelectorAll('.record-input')];
  let filled = 0;
  for (const input of inputs) {
    const valid = input.value !== '' && Number.isFinite(Number(input.value));
    if (valid) filled++;
    const badge = input.closest('.record-card').querySelector('.record-status');
    badge.textContent = valid ? '已填写' : '未填写';
    badge.className = 'record-status ' + (valid ? 'filled' : 'empty');
  }
  document.getElementById('recordProgress').innerHTML =
    `已填写 ${filled} / ${inputs.length} 个账户<progress value="${filled}" max="${inputs.length}"></progress>`;
}

function changeRecordMonth(delta) {
  const [y, m] = recordMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  if (next > currentMonth) { alert('不能选择未来的时间'); return; }
  const list = recordMonthList();
  if (next < list[0]) { alert('已到最早记录月份'); return; }
  recordMonth = next;
  renderRecordPage();
}

function openRecordMonthPicker() {
  if (window.MonthPicker) {
    window.MonthPicker.open({
      months: recordMonthList(),
      selected: recordMonth,
      onSelect: (ym) => { recordMonth = ym; renderRecordPage(); }
    });
  }
}

async function saveMonthRecords() {
  const inputs = document.querySelectorAll('.record-input');
  const records = [];
  let allFilled = true;

  inputs.forEach(inp => {
    const sourceId = inp.dataset.id;
    const val = parseFloat(inp.value);
    if (isNaN(val) || inp.value.trim() === '') {
      allFilled = false;
    } else {
      records.push({ sourceId, amount: val });
    }
  });

  if (!allFilled) {
    alert('请填写所有资产的金额');
    return;
  }

  // 借贷类资产必须为负数
  for (const inp of inputs) {
    const sourceId = inp.dataset.id;
    const source = allSources.find(s => s.id === sourceId);
    if (source && source.type === '借贷') {
      const val = parseFloat(inp.value);
      if (!isNaN(val) && val > 0) {
        alert('借贷类资产的金额必须为负数');
        return;
      }
    }
  }

  pendingRecords = records;
  document.getElementById('confirmText').textContent = userNote || `确认保存 ${recordMonth} 记录？`;
  document.getElementById('confirmModal').classList.add('show');
}

let pendingRecords = [];

function hideConfirmModal() {
  document.getElementById('confirmModal').classList.remove('show');
  pendingRecords = [];
}

document.getElementById('confirmModal').addEventListener('click', e => {
  if (e.target === e.currentTarget) hideConfirmModal();
});

async function doSaveRecords() {
  const records = [...pendingRecords];
  hideConfirmModal();
  try {
    await fundApi.saveRecords(recordMonth, records);
    allRecords = await fundApi.getAllRecords();
    updateRecordBadge();
    renderRecordPage();
    const toast = document.createElement('div');
    toast.className = 'save-toast';
    toast.textContent = '保存成功';
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 1500);
  } catch (e) { alert('保存失败: ' + e.message); }
  pendingRecords = [];
}

// ============ 数字键盘 ============
let kbTarget = null;
let kbValue = '';

function showKeyboard(input) {
  kbTarget = input;
  kbValue = input.value || '';
  updateKbPreview();
  document.getElementById('numKeyboard').classList.add('show');
}

function hideKeyboard() {
  document.getElementById('numKeyboard').classList.remove('show');
  kbTarget = null;
}

function updateKbPreview() {
  if (kbTarget) updateProgress();
  document.getElementById('kbPreview').textContent = kbValue || '0';
}

function kbInput(ch) {
  if (ch === '-') {
    if (kbValue.startsWith('-')) { kbValue = kbValue.slice(1); }
    else { kbValue = '-' + kbValue; }
    if (kbTarget) kbTarget.value = kbValue;
    updateKbPreview();
    return;
  }
  if (kbValue.includes('.') && (ch === '.' || kbValue.split('.')[1].length >= 2)) return;
  if (kbValue === '0' && ch !== '.') kbValue = ch;
  else kbValue += ch;
  if (kbTarget) kbTarget.value = kbValue;
  updateKbPreview();
}

function kbBackspace() {
  kbValue = kbValue.slice(0, -1);
  if (kbTarget) kbTarget.value = kbValue;
  updateKbPreview();
}

function kbClear() {
  kbValue = '';
  if (kbTarget) kbTarget.value = '';
  updateKbPreview();
}

function kbConfirm() {
  hideKeyboard();
}

// 绑定所有数字输入框
document.addEventListener('click', e => {
  const inp = e.target.closest('.record-input');
  if (inp) {
    inp.blur();
    showKeyboard(inp);
    e.preventDefault();
    e.stopPropagation();
  }
}, true);

// 点击键盘外部关闭
document.addEventListener('click', e => {
  if (!e.target.closest('.num-keyboard') && !e.target.closest('.record-input')) {
    hideKeyboard();
  }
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

function getMonthTotal(ym, excludeLoan) {
  let total = 0;
  allSources.forEach(s => {
    if (excludeLoan && s.type === '借贷') return;
    total += getAmountForMonth(s.id, ym);
  });
  return total;
}

function getAmountForMonth(sourceId, ym) {
  const records = allRecords.filter(r => r.sourceId === sourceId && r.yearMonth === ym);
  if (records.length > 0) return records[records.length - 1].amount;
  // 没有当月记录时，回退到上个月
  if (ym === currentMonth) {
    const prev = getPrevMonth(ym);
    const prevRecords = allRecords.filter(r => r.sourceId === sourceId && r.yearMonth === prev);
    return prevRecords.length > 0 ? prevRecords[prevRecords.length - 1].amount : 0;
  }
  return 0;
}

// ============ 首页展示月（snapshot）辅助 ============
function distinctDataMonths() {
  return [...new Set(allRecords.map(r => r.yearMonth))].sort();
}

function isCompleteMonth(ym) {
  const active = allSources.filter(s => (s.type || '流动') !== '借贷');
  return active.length > 0 && active.every(s => allRecords.some(r => r.sourceId === s.id && r.yearMonth === ym));
}

// 展示快照月 = 真实当前月及以前最近的"完整月"（所有非借贷资产都已记录）；无完整月则退到最近有记录月
function snapshotMonth() {
  const months = distinctDataMonths().filter(m => m <= currentMonth);
  if (months.length === 0) return null;
  const desc = months.slice().reverse();
  return desc.find(m => isCompleteMonth(m)) || desc[0];
}

// 涨跌对比基准月 = 严格早于 ym 的最近完整月；无则最近有记录月
function snapshotPrev(ym) {
  const months = distinctDataMonths().filter(m => m < ym);
  if (months.length === 0) return null;
  const desc = months.slice().reverse();
  return desc.find(m => isCompleteMonth(m)) || desc[0];
}

// 某资产在 ym 时点的取值：取最近一条 year_month <= ym 的记录（跨月回退）
function valueAt(sourceId, ym) {
  let best = null;
  for (const r of allRecords) {
    if (r.sourceId === sourceId && r.yearMonth <= ym) {
      if (!best || r.yearMonth > best.yearMonth) best = r;
    }
  }
  return best ? best.amount : 0;
}

// ym 时点非借贷资产合计
function totalAt(ym) {
  let t = 0;
  allSources.forEach(s => { if ((s.type || '流动') === '借贷') return; t += valueAt(s.id, ym); });
  return t;
}

// 记录页可选月份范围：[最早有数据月 .. 真实当前月]，补录历史或填当月
function recordMonthList() {
  const dm = distinctDataMonths();
  let minM = dm.length > 0 ? dm[0] : currentMonth;
  if (minM > currentMonth) minM = currentMonth;
  const list = [];
  const [y0, m0] = minM.split('-').map(Number);
  const [y1, m1] = currentMonth.split('-').map(Number);
  const d = new Date(y0, m0 - 1, 1);
  const end = new Date(y1, m1 - 1, 1);
  while (d <= end) {
    list.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    d.setMonth(d.getMonth() + 1);
  }
  return list;
}

function fmtNum(n) {
  const sign = n < 0 ? '-' : '';
  return sign + Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function guessIcon(name) {
  const n = name.toLowerCase();
  if (n.includes('支付宝') || n.includes('alipay')) return 'fa-brands fa-alipay';
  if (n.includes('京东') || n.includes('jd')) return 'fa-brands fa-jd';
  if (n.includes('微信') || n.includes('wechat')) return 'fa-brands fa-weixin';
  if (n.includes('农行') || n.includes('农业')) return 'fa-solid fa-leaf';
  if (n.includes('建行') || n.includes('建设')) return 'fa-solid fa-building';
  if (n.includes('工行') || n.includes('工商')) return 'fa-solid fa-industry';
  if (n.includes('中行') || n.includes('中国银行')) return 'fa-solid fa-landmark';
  if (n.includes('招商') || n.includes('招行')) return 'fa-solid fa-hands-holding-circle';
  if (n.includes('银行卡') || n.includes('储蓄')) return 'fa-solid fa-credit-card';
  if (n.includes('股票') || n.includes('证券') || n.includes('炒股')) return 'fa-solid fa-arrow-trend-up';
  if (n.includes('基金') || n.includes('理财') || n.includes('定投')) return 'fa-solid fa-chart-line';
  if (n.includes('现金') || n.includes('钱包')) return 'fa-solid fa-wallet';
  if (n.includes('银行') || n.includes('存款')) return 'fa-solid fa-building-columns';
  if (n.includes('利息') || n.includes('收益') || n.includes('分红')) return 'fa-solid fa-coins';
  if (n.includes('社保') || n.includes('公积金')) return 'fa-solid fa-shield-halved';
  if (n.includes('定期') || n.includes('国债')) return 'fa-solid fa-piggy-bank';
  if (n.includes('借') || n.includes('贷') || n.includes('loan') || n.includes('花呗') || n.includes('白条')) return 'fa-solid fa-hand-holding-dollar';
  if (n.includes('其他') || n.includes('other')) {
    const others = ['fa-solid fa-ellipsis', 'fa-solid fa-asterisk', 'fa-solid fa-folder', 'fa-solid fa-tag', 'fa-solid fa-bookmark', 'fa-solid fa-thumbtack'];
    return others[Math.floor(Math.random() * others.length)];
  }
  return ICONS[allSources.length % ICONS.length];
}
