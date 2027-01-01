(() => {
  const { escape, offset, snapshot, analyze, validMonth } = AssetReport;
  const byId = id => document.getElementById(id);
  const main = byId('mainContent');
  const today = new Date();
  const current = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const drafts = new Map();
  let sources, records, month, report, live;
  let range = 12;
  let request = 0;
  let busy = false;
  const months = [current];

  function updateControls() {
    byId('previous').disabled = busy || month === months[0];
    byId('next').disabled = busy || month === current;
    byId('choose').disabled = byId('history').disabled = busy;
    byId('choose').textContent = `${month.slice(0, 4)}年${Number(month.slice(5))}月 ▾`;
  }

  async function select(date) {
    if (busy || !validMonth(date) || date > current) return;
    while (date < months[0]) months.unshift(offset(months[0], -1));
    const token = ++request;
    month = date;
    updateControls();
    main.textContent = '正在读取报告…';
    try {
      const result = await fundApi.getReport(date);
      if (token !== request) return;
      report = result?.report_text ? result : null;
      live = snapshot(date, sources, records);
      render();
    } catch (error) {
      if (token !== request) return;
      main.innerHTML = '<p class="notice">报告读取失败，请检查网络后重试。</p><button>重新读取</button>';
      main.querySelector('button').onclick = () => select(date);
    }
  }

  function render() {
    const saved = report?.user_input?._snapshot;
    const data = saved || live;
    main.innerHTML = ReportView.dashboard(data, report, range);
    const actions = byId('actions');
    if (report) {
      actions.innerHTML = `<a class="primary" href="#reading">阅读 AI 解读 ↓</a><button id="edit">重新生成</button><button id="export">导出报告</button>`;
      byId('export').onclick = () => ReportView.download(data, report);
      if (saved && JSON.stringify(saved) !== JSON.stringify(live)) {
        actions.insertAdjacentHTML('afterend', '<div class="notice">记录或账户已有更新，当前显示生成时的数据。重新生成可更新报告。</div>');
      }
    } else {
      actions.innerHTML = '<button class="primary" id="edit">✦ 生成 AI 解读</button><span class="muted">可补充本月情况</span>';
    }
    byId('edit').onclick = edit;
    byId('fill')?.addEventListener('click', () => {
      sessionStorage.setItem('switchTo', 'history');
      sessionStorage.setItem('recordMonth', month);
    });
    for (const button of main.querySelectorAll('[data-range]')) {
      button.onclick = () => {
        range = Number(button.dataset.range);
        render();
      };
    }
  }

  function edit() {
    const model = analyze(live);
    const fields = AssetReport.questions(model);
    const values = drafts.get(month) || report?.user_input || {};
    for (const field of report?.questions || []) {
      if (values[field.id] && !fields.some(item => item.id === field.id)) {
        fields.push({ id: field.id, label: '上次备注 · ' + field.label.replace(/^上次备注 · /, '') });
      }
    }
    byId('editTitle').textContent = `${month} · ${report ? '重新生成' : '补充说明'}`;
    byId('fields').innerHTML = fields.map(field =>
      `<label>${escape(field.label)}<textarea name="${escape(field.id)}" rows="2" placeholder="${field.id === 'extra' ? '例如工资到账、账户互转、下月计划…' : '可选填变动原因…'}">${escape(values[field.id])}</textarea></label>`).join('');
    byId('message').textContent = report ? '将按最新记录生成，成功保存后替换原报告。' : '';
    byId('generate').onsubmit = event => {
      event.preventDefault();
      generate(model, fields);
    };
    byId('editor').showModal();
  }

  function remember() {
    const values = Object.fromEntries(new FormData(byId('generate')));
    drafts.set(month, values);
    return values;
  }

  async function generate(model, fields) {
    if (busy) return;
    const answers = remember();
    const date = month;
    const payload = { ...answers, _snapshot: live };
    busy = true;
    updateControls();
    const submit = byId('submit');
    byId('inputs').disabled = true;
    submit.textContent = '生成中…';
    byId('message').textContent = '正在读取「我的」备注…';
    try {
      const profileNote = await fundApi.getNote().catch(() => {
        throw new Error('「我的」备注读取失败，请重试。');
      });
      byId('message').textContent = '正在分析账户变化，请保持页面打开。';
      const result = await fundApi.generateReport(AssetReport.prompt(model, fields, answers, profileNote));
      const content = typeof result?.reportText === 'string' ? result.reportText.trim() : '';
      if (!AssetReport.markdown(content)) throw new Error('未收到有效的报告正文');
      await fundApi.saveReport(date, fields, payload, content, 'completed');
      report = { report_text: content, questions: fields, user_input: payload };
      drafts.delete(date);
      byId('editor').close();
      render();
      byId('reading').scrollIntoView({ block: 'start' });
    } catch (error) {
      byId('message').textContent = `未能生成或保存报告，已保留输入。${error.message || '请稍后重试'}`;
    } finally {
      busy = false;
      byId('inputs').disabled = false;
      submit.textContent = '生成报告';
      updateControls();
    }
  }

  async function historyList() {
    const list = byId('historyList');
    byId('archive').showModal();
    list.textContent = '读取中…';
    try {
      const reports = (await fundApi.getReports()).filter(item => validMonth(item.year_month) && item.year_month <= current);
      list.innerHTML = reports.map(item =>
        `<button class="row" data-month="${item.year_month}">${item.year_month} 资产报告 <span>${item.created_at ? new Date(item.created_at).toLocaleDateString('zh-CN') : '查看'} →</span></button>`).join('') || '还没有已保存的报告';
      for (const button of list.querySelectorAll('button')) {
        button.onclick = () => {
          byId('archive').close();
          select(button.dataset.month);
          document.querySelector('.page').scrollIntoView({ block: 'start' });
          document.querySelector('.page').scrollTop = 0;
        };
      }
    } catch {
      list.textContent = '历史报告读取失败，请稍后重试。';
    }
  }

  async function init() {
    try {
      await waitForSupabase();
      if (!(await requireAuth())) return;
      [sources, records] = await Promise.all([fundApi.getSources(), fundApi.getAllRecords()]);
      const first = records.map(record => record.yearMonth).filter(validMonth).sort()[0];
      while (first && first < months[0]) months.unshift(offset(months[0], -1));
      byId('previous').onclick = () => select(offset(month, -1));
      byId('next').onclick = () => select(offset(month, 1));
      byId('choose').onclick = () => MonthPicker.open({ months, selected: month, onSelect: select });
      byId('history').onclick = historyList;
      byId('editor').oncancel = event => busy ? event.preventDefault() : remember();
      byId('cancel').onclick = () => { remember(); byId('editor').close(); };
      const target = new URLSearchParams(location.search).get('month');
      await select(months.includes(target) ? target : current);
    } catch {
      main.innerHTML = '<div class="notice">账户数据加载失败。<a href="">重新加载</a></div>';
    }
  }
  init();
})();
