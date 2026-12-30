// 共享月份选择弹层：单列滚动月份列表，样式自注入，无需每页写 CSS
// 用法：MonthPicker.open({ months:[...], selected:'2026-08', onSelect:(ym)=>{} })
(function () {
  function fmt(ym) {
    if (!ym) return '';
    const [y, m] = ym.split('-');
    return y + '年' + parseInt(m, 10) + '月';
  }

  function ensureStyle() {
    if (document.getElementById('mp-style')) return;
    const style = document.createElement('style');
    style.id = 'mp-style';
    style.textContent = `
#mp-overlay{position:fixed;top:0;left:0;right:0;bottom:0;z-index:3000;background:rgba(0,0,0,.4);display:flex;align-items:flex-end;justify-content:center;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);}
#mp-box{width:100%;max-width:480px;max-height:60vh;background:#fff;border-radius:20px 20px 0 0;padding:18px 16px calc(18px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;animation:mpUp .25s ease;}
@keyframes mpUp{from{transform:translateY(100%);}to{transform:translateY(0);}}
#mp-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;flex-shrink:0;}
#mp-title{font-size:.95rem;font-weight:600;color:#2d2d3a;}
#mp-close{width:30px;height:30px;border:none;border-radius:50%;background:var(--bg);color:var(--accent);font-size:.9rem;cursor:pointer;display:flex;align-items:center;justify-content:center;}
#mp-list{overflow-y:auto;-webkit-overflow-scrolling:touch;flex:1;padding:2px 0 8px;position:relative;scroll-behavior:smooth;}
.mp-item{padding:11px 14px;border-radius:12px;font-size:.9rem;color:#2d2d3a;cursor:pointer;text-align:center;}
.mp-item.active{background:var(--accent);color:#fff;font-weight:600;}
.mp-item:active{background:#e9dff2;}
`;
    document.head.appendChild(style);
  }

  let overlay = null;

  function close() {
    if (overlay) { overlay.remove(); overlay = null; }
  }

  function open(opts) {
    ensureStyle();
    close();
    const o = opts || {};
    const months = o.months || [];
    const selected = o.selected || '';
    const onSelect = o.onSelect || (() => {});

    overlay = document.createElement('div');
    overlay.id = 'mp-overlay';
    overlay.innerHTML = `
      <div id="mp-box">
        <div id="mp-head">
          <span id="mp-title">选择月份</span>
          <button id="mp-close">✕</button>
        </div>
        <div id="mp-list"></div>
      </div>`;

    const list = overlay.querySelector('#mp-list');
    const sorted = months.slice().sort();
    list.innerHTML = sorted.map(ym => `<div class="mp-item ${ym === selected ? 'active' : ''}" data-ym="${ym}">${fmt(ym)}</div>`).join('');

    overlay.querySelector('#mp-close').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    list.addEventListener('click', (e) => {
      const item = e.target.closest('.mp-item');
      if (!item) return;
      const ym = item.dataset.ym;
      close();
      onSelect(ym);
    });

    document.body.appendChild(overlay);

    const active = list.querySelector('.mp-item.active');
    if (active) {
      setTimeout(() => {
        list.scrollTop = active.offsetTop - list.clientHeight / 2 + active.clientHeight / 2;
      }, 30);
    }
  }

  window.MonthPicker = { open, close };
})();
