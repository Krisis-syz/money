const ReportView = (()=>{
  const { escape, money, signed, percent, ratio, categories, tone, markdown, analyze } = AssetReport;
  function trend(history, series, label) {
    const values = series.filter(item => !item.isRate).flatMap(item => item.values).filter(value => value != null);
    if (!values.length) return '<p class="muted">暂无完整月份数据</p>';
    const floor = Math.min(...values);
    const ceiling = Math.max(...values);
    const span = ceiling - floor || Math.max(1, Math.abs(ceiling) * .1);
    const min = floor >= 0 ? Math.max(0, floor - span * .1) : floor - span * .1;
    const max = ceiling + span * .1;
    const rateSeries = series.find(item => item.isRate);
    const rates = rateSeries?.values.filter(value => value != null) || [];
    const rateStep = Math.ceil(Math.max(1, ...rates) * 10 / 3) / 10;
    const right = rateSeries ? 342 : 387;
    const position = index => 63 + index * (right - 63) / (history.length - 1);
    const height = value => 155 - (value - min) / (max - min) * 140;
    const compact = value => {
      if (Math.abs(value) >= 1e8 && span >= 1e6) return +(value / 1e8).toFixed(2) + '亿';
      if (Math.abs(value) >= 10000 && span >= 1000) return +(value / 10000).toFixed(2) + '万';
      return +value.toFixed(2);
    };
    const grid = Array.from({ length: 4 }, (_, index) => {
      const value = min + (max - min) * index / 3;
      const label = String(compact(value));
      const rateLabel = percent(+(rateStep * index).toFixed(1));
      const tick = rates.length ? `<text x="${right + 8}" y="${height(value) + 4}" fill="${rateSeries.color}"
        font-size="${Math.min(12, 78 / rateLabel.length)}">${rateLabel}</text>` : '';
      return `${tick}<path d="M63 ${height(value)}H${right + 3}" stroke="#e5e7ef" stroke-dasharray="4 4"/>
        <text x="55" y="${height(value) + 4}" text-anchor="end" font-size="${Math.min(12, 84 / label.length)}">${label}</text>`;
    }).join('');
    const labels = history.map(({ date }, index) => `<text x="${position(index)}" y="179" text-anchor="middle">${date.slice(5)}</text>`).join('');
    const paths = series.map(({ values, color, name, isRate }, order) => {
      const yPosition = isRate ? value => 155 - value / (3 * rateStep) * 140 : height;
      const format = isRate ? percent : money;
      const line = values.map((value, index) => value == null ? '' :
        `${values[index - 1] == null ? 'M' : 'L'}${position(index)} ${yPosition(value)}`).join(' ');
      const dots = values.map((value, index) => value == null ? '' :
        `<circle cx="${position(index)}" cy="${yPosition(value)}" r="${isRate ? 2.5 : 3.6}" fill="${isRate ? color : 'white'}" stroke="${color}" stroke-width="2">
          <title>${history[index].date} · ${escape(name)} ${format(value)}</title></circle>`).join('');
      return `<path d="${line}" fill="none" stroke="${color}" stroke-width="${order ? 3 : 2.5}" stroke-linejoin="round"/>${dots}`;
    }).join('');
    return `<div class="key">${series.map(item => `<span style="--swatch:${item.color}">${escape(item.name)}</span>`).join('')}</div>
      <svg class="plot" viewBox="0 0 404 190" role="img" aria-label="${escape(label)}">${grid}${labels}${paths}</svg>`;
  }

  function dashboard(data, report, range = 12, offline = false) {
    const { current, prior, history, rows, month, change, yearly, monthly } = analyze(data);
    const theme = getThemeColors();
    const periods = history.slice(-range);
    const series = (name, field, color) => ({ name, color, values: periods.map(item => item.complete ? item[field] : null) });
    const line = trend(periods, [series('总资产', 'total', '#429ac8'), series('净资产', 'net', theme.accent)], '总资产与净资产趋势');
    const total = current.total;
    const recorded = current.count > 0;
    const partial = recorded && !current.complete;
    const rate = monthly ? ratio(change, prior.net) : null;
    const allocation = categories.map(name => ({ name, value: current.sums[name], color: theme[name] }));
    const canDivide = total > 0 && allocation.every(item => item.value >= 0);
    let start = 0;
    const arcs = allocation.map(({ value, color }) => {
      if (!canDivide || !value) return '';
      const length = value * 100 / total;
      const arc = `<circle cx="65" cy="65" r="53" pathLength="100" stroke="${color}" stroke-width="16" fill="none"
        stroke-dasharray="${length} 100" stroke-dashoffset="${-start}" transform="rotate(-90 65 65)"/>`;
      start += length;
      return arc;
    }).join('');
    const leader = allocation.slice().sort((left, right) => right.value - left.value)[0];
    const changed = rows.filter(row => row.delta);
    const biggest = Math.abs(changed[0]?.delta || 0);
    const maximum = Math.max(1, ...rows.map(row => Math.abs(row.now)));
    const columns = periods.map(item => {
      const valid = item.complete && item.total > 0 && categories.every(key => item.sums[key] >= 0);
      const bars = valid ? categories.map(key => `<i style="background:${theme[key]};height:${item.sums[key] * 100 / item.total}%"></i>`).join('') : '';
      const tooltip = valid ? categories.map(key => key + ' ' + percent(ratio(item.sums[key], item.total))).join(' · ') : '暂无可用占比';
      return `<div title="${item.date} · ${tooltip}"><div class="stack">${bars}</div>${item.date.slice(5)}</div>`;
    }).join('');
    const legacy = [...new Set(Array.from((report?.report_text || '').matchAll(/\[chart:trend:([^\]]+)\]/g), match => match[1]))]
      .map(id => data.accounts.find(account => String(account.id) === id)).filter(Boolean)
      .map(account => `<section class="panel">${trend(periods, [{ name: account.name, color: theme.accent,
        values: periods.map(item => account.values[item.date] ?? null) }], account.name)}</section>`).join('');
    const notice = !recorded ? '当月尚未记录余额。可先补录，或仅结合历史和备注生成解读。' :
      partial ? `已录入 ${current.count} / ${current.expected} 个已启用账户。以下为已录入小计，趋势图跳过不完整月份。` :
      !monthly ? '上月数据不完整或账户范围有变化，暂不计算整体环比。' : '';
    const description = report ? report.user_input?._snapshot ? '生成时快照' : '旧版报告 · 图表按现有记录重建' : '实时预览';
    return `<section class="overview">
        <div class="row"><span>${partial ? '已录入净资产' : '净资产'} · CNY</span><span>${month} · ${description}</span></div>
        <div class="headline">${money(recorded ? current.net : null)}</div>
        <div class="comparisons"><span>环比 ${signed(change)} ${rate == null ? '' : `(${percent(rate)})`}</span><span>同比 ${signed(yearly)}</span></div>
        <div class="stats">${[['总资产', money(current.total)], ['总负债', money(current.debt)], ['负债率', percent(current.leverage)]]
          .map(([key, value]) => `<div>${key}<b>${recorded ? value : '—'}</b></div>`).join('')}</div>
      </section>
      ${notice ? `<div class="notice">${notice} ${offline || current.complete ? '' : '<a id="fill" href="index.html">去记录 →</a>'}</div>` : ''}
      <div id="actions"></div>
      <div class="row chart-heading"><h2>资产分析</h2>${offline ? '近 12 个月' : `<div class="ranges">${[6, 12].map(number =>
        `<button data-range="${number}" aria-pressed="${range === number}">近 ${number} 月</button>`).join('')}</div>`}</div>
      <div class="panels">
        <section class="panel"><h3>资产走势</h3>${line}<p class="muted">${periods[0].date} 至 ${month} · 空缺表示记录不完整</p></section>
        <section class="panel"><h3>当月资产配置</h3>
          <div class="distribution">
            ${canDivide ? `<svg viewBox="0 0 130 130" role="img" aria-label="资产配置">${arcs}
              <text x="65" y="60" text-anchor="middle">${leader.name}占比</text>
              <text x="65" y="82" text-anchor="middle" font-size="19" font-weight="700">${percent(ratio(leader.value, total))}</text></svg>` : ''}
            <div class="key">${allocation.map(item => `<span style="--swatch:${item.color}">${item.name}
              <b>${money(recorded ? item.value : null)}</b>${canDivide ? percent(ratio(item.value, total)) : ''}</span>`).join('')}</div>
          </div><p class="muted">${canDivide ? '占比以非借贷资产总额计算' : '资产总额为零、类别有负值或缺少记录时不显示占比'}</p>
        </section>
        <section class="panel"><h3>配置变化</h3><div class="key">${allocation.map(item =>
          `<span style="--swatch:${item.color}">${item.name}</span>`).join('')}</div><div class="columns">${columns}</div>
          <p class="muted">每列为当月各类资产占比，空列表示无法计算</p></section>
        <section class="panel"><h3>负债走势</h3>${trend(periods, [
          series('负债余额（左轴）', 'debt', '#d48a42'),
          { ...series('负债率（右轴）', 'leverage', '#4861b5'), isRate: true }
        ], '负债余额（左轴，元）与负债率（右轴，百分比）')}
          <p class="muted">负债率 = 负债余额 ÷ 总资产 × 100%${periods.some(item => item.complete && item.leverage == null) ? '。总资产不大于零时，负债率留空。' : ''}</p></section>
        <section class="panel"><h3>净资产变动贡献${changed.length > 6 ? ' · 前六项' : ''}</h3><p class="muted">按变动绝对值排序 · 还款计为正贡献</p>
          ${changed.slice(0, 6).map(row => `<div class="bar-item"><div class="row"><span>${escape(row.name)}</span>
            <b class="${tone(row.delta)}">${signed(row.delta)}</b></div><div class="track diverge"><i class="${tone(row.delta)}"
            style="${row.delta > 0 ? 'left' : 'right'}:50%;width:${Math.abs(row.delta) * 50 / biggest}%"></i></div></div>`).join('') ||
            `<p class="muted">${rows.some(row => row.delta === 0) ? '可比账户余额无变化' : '需要连续两个月的账户记录'}</p>`}</section>
        <section class="panel"><h3>账户余额</h3><p class="muted">按余额绝对值排序 · 借贷以负数显示</p>
          ${rows.filter(row => row.now != null).sort((left, right) => Math.abs(right.now) - Math.abs(left.now)).map(row =>
            `<div class="bar-item"><div class="row"><span>${escape(row.name)}</span><b>${money(row.now)}</b></div>
            <div class="track"><i style="background:${row.type === '借贷' ? '#d48a42' : categories.includes(row.type) ? theme[row.type] : theme.primary};width:${Math.abs(row.now) * 100 / maximum}%"></i></div></div>`).join('') || '<p class="muted">本月暂无余额</p>'}</section>
        ${legacy}
      </div>
      <details class="panel" ${offline ? 'open' : ''}><summary>查看月度明细</summary><div class="table-scroll">
        <table><thead><tr><th>月份</th><th>总资产</th><th>负债</th><th>净资产</th><th>负债率</th></tr></thead><tbody>
        ${periods.slice().reverse().map(item => `<tr><td>${item.date}</td>${item.complete ?
          `<td>${money(item.total)}</td><td>${money(item.debt)}</td><td>${money(item.net)}</td><td>${percent(item.leverage)}</td>` :
          '<td colspan="4">记录不完整</td>'}</tr>`).join('')}</tbody></table></div></details>
      ${report ? `<article class="panel analysis" id="reading">
        <div class="reading-body">
          <h2><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M13 3Q14 15 26 16Q14 17 13 29Q12 17 0 16Q12 15 13 3M25 0Q26 6 32 7Q26 8 25 14Q24 8 18 7Q24 6 25 0"/></svg>
            AI 月度解读<time datetime="${month}">${month}</time></h2>
          ${markdown(report.report_text)}
        </div>
      </article>` : ''}`;
  }

  function download(data, report) {
    const style = Array.from(document.getElementById('reportStyle').sheet.cssRules, rule => rule.cssText).join('\n');
    if (!AssetReport.validMonth(data.month)) throw new Error('无效的报告月份');
    const page = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>AI 资产报告 · ${data.month}</title><style>:root{--accent:${getThemeColors().accent};--primary:${getThemeColors().primary};--bg:${getThemeColors().bg}}${style}</style>
      <body class="reports"><main class="page"><h1>AI 资产报告 · ${data.month}</h1>${dashboard(data, report, 12, true)}</main></body></html>`;
    const url = URL.createObjectURL(new Blob([page], { type: 'text/html;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `AI报告_${data.month}.html`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  return { dashboard, download };
})();
