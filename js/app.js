/* 花木匠·新派照明 —— 全量现货图册 H5（12 大类 / 33 小类 / 30 专区 / 3799 款 / 507 页图册）
 * 数据：data/catalog.json（元数据，先到先出首屏）+ data/products.json（商品，后到重绘）
 * 交易：只到「提交询价」，无支付；询价车/收藏/询价记录存 localStorage（hmj_cart / hmj_favs / hmj_records / hmj_seq）
 * 2026-12-26 两段式加载：款数一律从商品现算，避免口径不一致
 */
(function () {
  'use strict';

  var BRAND = '花木匠';
  var IMGV = '251225u';       // 图片版本号：重切图片后改这里，客户手机才会拉到新图
  function th(u) { return u ? (u.indexOf('?') < 0 ? u + '?v=' + IMGV : u) : u; }
  var PAGE = 40;              // 每次渲染条数（不全量渲染 3035 条）
  var D = null;
  var MAP = {};               // id -> product
  var SEC = {};               // sec -> {id,name,count,pages,qr,group,groupName}
  var CAT = {};               // group -> {id,name,count,children}
  var SECPROD = {};           // sec -> [products]
  var SECPAGES = {};          // sec -> [pages]
  var SECKIND = {};           // sec -> [{name,count,cover}]
  var PENDING = 'assets/p/_pending.jpg';
  function realPic(p) { return p && p.thumb && p.thumb.indexOf('_pending') < 0; }
  function firstPic(list) {
    for (var i = 0; i < list.length; i++) { if (realPic(list[i])) return list[i].thumb; }
    return '';
  }
  var KIND = {};              // 品类 -> {name, prods:[], secs:{}}
  var KCOV = {};              // 品类 -> 封面图（catalog 里预先算好，商品还没下来也能出图）
  var HAY = {};               // id -> 检索串
  /* 大类 → 小类（客户视角：先看大类，进去再点小类） */
  var BIGS = [
    { name: '吸顶灯', kinds: ['吸顶灯', '水晶吸顶灯', '红木吸顶灯', '异形吸顶灯', '三防灯', '空气净化灯'] },
    { name: '吊灯', kinds: ['吊灯', '小吊灯', '全铜吊灯', '新中式吊灯', '圈形吊灯', '艺术吊灯', '餐吊灯', '水晶吊灯', '楼梯长吊灯', '藤编吊灯'] },
    { name: '风扇灯', kinds: ['风扇灯'] },
    { name: '壁灯', kinds: ['壁灯', '户外壁灯'] },
    { name: '落地灯', kinds: ['落地灯'] },
    { name: '台灯', kinds: ['台灯'] },
    { name: '灯带 · 线条灯', short: '灯带线条', kinds: ['灯带', '线条灯'] },
    { name: '筒射灯', kinds: ['筒射灯'] },
    { name: '户外灯', kinds: ['户外柱头灯', '地埋灯'] },
    { name: '开关插座', kinds: ['开关插座'] },
    { name: '厨卫电器', kinds: ['花洒', '油烟机', '燃气灶', '浴霸', '晾衣架'] },
    { name: '智能门锁', kinds: ['智能门锁'] }
  ];
  /* 每个小类的封面（从图册里挑一张最像商品图的），没有就退回第一张 */
  var KINDCOVER = {
    '吸顶灯': '01-025-01', '风扇灯': '03-008-03', '吊灯': '06-023-01', '小吊灯': '23-001-01',
    '全铜吊灯': '18-001-02', '水晶吸顶灯': '08-048-01', '壁灯': '23-002-02', '新中式吊灯': '19-001-04',
    '圈形吊灯': '16-006-01', '艺术吊灯': '28-001-01', '红木吸顶灯': '20-001-03', '餐吊灯': '21-001-01',
    '开关插座': '05-002-01', '异形吸顶灯': '08-027-02', '水晶吊灯': '17-002-01', '户外壁灯': '24-003-01',
    '落地灯': '23-011-01', '筒射灯': '05-011-02', '花洒': '25-002-01', '油烟机': '25-004-01',
    '楼梯长吊灯': '15-001-01', '台灯': '23-009-02', '藤编吊灯': '26-001-01', '智能门锁': '25-001-03',
    '燃气灶': '25-005-01', '线条灯': '24-014-02', '地埋灯': '24-017-01',
    '晾衣架': '05-020-01', '浴霸': '03-002-01', '三防灯': '13-019-01', '户外柱头灯': '24-011-01',
    '空气净化灯': '27-001-01'
  };
  /* 图册里这几类没有能当封面的实拍（灯带那几页配的是浴霸图），大类卡片改用文字块 */
  var KINDNOPIC = { '灯带': 1 };
  var BIG = {};               // 大类 -> {name,count,kinds:[{name,count}]}
  var BIGLIST = [];           // 大类列表（按款数降序）
  var BIGOF = {};             // 小类 -> 大类名
  var S = { cart: load('hmj_cart', []), favs: load('hmj_favs', []) };
  var LS = { sec: null, shown: 0 };
  var LK = { kind: null, shown: 0 };
  var app = document.getElementById('app');
  var toastEl = document.getElementById('toast');
  var io = null;

  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function fmt(n) { return Number(n).toLocaleString('zh-CN'); }
  function toast(t) { toastEl.textContent = t; toastEl.classList.add('on'); clearTimeout(toastEl._t); toastEl._t = setTimeout(function () { toastEl.classList.remove('on'); }, 1600); }
  function isFav(id) { return S.favs.indexOf(id) >= 0; }
  function prod(id) { return MAP[id]; }
  function secOf(p) { return SEC[p.sec] || { name: '', groupName: '' }; }
  function priceTxt(p) { return p.price != null ? '¥' + fmt(p.price) : '询价'; }

  /* ---------- 启动：元数据先出首屏，商品到货再重绘 ---------- */
  var PROD_READY = false, PROD_ERR = false, BOUND = false, PTIMER = 0, PSLOW = false;
  var STORE = null;   /* 门店信息：data/store.json */
  function bind() {
    if (BOUND) return;
    BOUND = true;
    /* 图片 404 或加载失败：统一退回「实物图补拍中」占位，不给客人看破图 */
    document.addEventListener('error', function (e) {
      var t = e.target;
      if (!t || t.tagName !== 'IMG' || t.dataset.fb) return;
      t.dataset.fb = '1';
      t.src = PENDING;
      var box = t.parentNode;
      if (box && box.classList) box.classList.add('nopic');
    }, true);
    window.addEventListener('hashchange', render);
    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
  }
  /* 首屏数据内联在 index.html 里（构建时写入 #hmjcat），扫完码不用多等一次网络往返 */
  var BOOTED = false;
  function bootWith(d) {
    if (BOOTED) return;
    BOOTED = true;
    D = d;
    buildMeta();
    bind();
    render();
    updateBadge();
    loadProducts();
    /* 门店信息单独一份，随时能改，不挡首屏 */
    fetch('data/store.json?v=' + IMGV).then(function (r) { return r.json(); }).then(function (s) {
      STORE = s || null;
      var seg = (location.hash.replace(/^#\/?/, '') || 'home').split('/')[0];
      if (seg === 'home' || seg === 'cart') render();
    }).catch(function () {});
  }
  (function () {
    var box = document.getElementById('hmjcat'), d = null;
    if (box) { try { d = JSON.parse(box.textContent); } catch (e) { d = null; } }
    /* 内联数据是同步拿到的，但各模块的初始化在本脚本后半段，等这次执行完再开画 */
    if (d) { setTimeout(function () { bootWith(d); }, 0); return; }
    fetch('data/catalog.json?v=' + IMGV).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(bootWith).catch(function (e) {
      app.innerHTML = '<div class="empty">图册元数据加载失败：' + esc(e.message) +
        '<br>请通过 http://127.0.0.1:8902/ 打开，不要直接双击 html。<br><button class="btn" data-act="retryall">重新加载</button></div>';
    });
  })();

  function loadProducts() {
    PROD_ERR = false; PSLOW = false;
    clearTimeout(PTIMER);
    PTIMER = setTimeout(function () { if (!PROD_READY) { PSLOW = true; if (isProdRoute()) render(); } }, 4000);
    fetch('data/products.json?v=' + IMGV).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (list) {
      clearTimeout(PTIMER);
      D.products = list;
      PROD_READY = true;
      buildProducts();
      render();
    }).catch(function () {
      clearTimeout(PTIMER);
      PROD_ERR = true;
      render();
    });
  }

  function buildMeta() {
    (D.pages || []).forEach(function (g) { (SECPAGES[g.sec] = SECPAGES[g.sec] || []).push(g); });
    Object.keys(SECPAGES).forEach(function (k) { SECPAGES[k].sort(function (a, b) { return a.page - b.page; }); });
    (D.categories || []).forEach(function (c) {
      CAT[c.id] = c;
      (c.children || []).forEach(function (z) {
        SEC[z.id] = { id: z.id, name: z.name, count: z.count, pages: z.pages, qr: z.qr, group: c.id, groupName: c.name };
      });
    });
    /* 大类款数直接用商品现算后的 kinds（单一真相源，不再各处各算一份） */
    var kmap = {};
    (D.kinds || []).forEach(function (k) { kmap[k.name] = k.count; if (k.cover) KCOV[k.name] = k.cover; });
    BIGS.forEach(function (b) {
      var ks = b.kinds.map(function (n) { return { name: n, count: kmap[n] || 0 }; })
        .filter(function (k) { return k.count > 0; })
        .sort(function (x, y) { return y.count - x.count; });
      if (!ks.length) return;
      var tot = ks.reduce(function (n, k) { return n + k.count; }, 0);
      BIG[b.name] = { name: b.name, short: b.short || b.name, count: tot, kinds: ks };
      BIGLIST.push(BIG[b.name]);
      ks.forEach(function (k) { BIGOF[k.name] = b.name; });
    });
    BIGLIST.sort(function (a, b) { return b.count - a.count; });
  }

  function buildProducts() {
    D.products.forEach(function (p) {
      MAP[p.id] = p;
      (SECPROD[p.sec] = SECPROD[p.sec] || []).push(p);
      HAY[p.id] = ((p.name || '') + ' ' + (p.model || '') + ' ' + (p.desc || '') + ' ' + (p.spec || '')).toLowerCase();
      if (p.kind) {
        var kk = KIND[p.kind] = KIND[p.kind] || { name: p.kind, prods: [], secs: {} };
        kk.prods.push(p); kk.secs[p.sec] = 1;
      }
    });
    Object.keys(KIND).forEach(function (k) {
      // 默认按图册顺序（同样版式的放一起，像翻画册）；价格排序走「价格从低到高」开关
      KIND[k].prods.sort(function (a, b) {
        return (a.sec - b.sec) || (a.page - b.page) || ((a.cell || 0) - (b.cell || 0));
      });
    });
    Object.keys(KIND).forEach(function (k) {
      /* 封面款必须真属于这个品类：品类被重新归位后（例如 05-018-16 已改成浴霸），旧封面要作废 */
      var kkv = KIND[k], cid = KINDCOVER[k],
          cp = cid ? MAP[cid] : null,
          cov = cp && realPic(cp) && cp.kind === k ? cp.thumb : '';
      if (!cov && !KINDNOPIC[k]) {
        for (var i = 0; i < kkv.prods.length; i++) {
          if (kkv.prods[i].price != null && realPic(kkv.prods[i])) { cov = kkv.prods[i].thumb; break; }
        }
      }
      kkv.cover = KINDNOPIC[k] ? '' : (cov || firstPic(kkv.prods));
    });
    /* 大类合成一份「全部商品」清单，供大类页的「看全部」用 */
    BIGLIST.forEach(function (bg) {
      var all = [];
      bg.kinds.forEach(function (k) { ((KIND[k.name] || {}).prods || []).forEach(function (p) { all.push(p); }); });
      all.sort(function (x, y) { return (x.sec - y.sec) || (x.page - y.page) || ((x.cell || 0) - (y.cell || 0)); });
      var ss = {};
      all.forEach(function (p) { ss[p.sec] = 1; });
      KIND['@big:' + bg.name] = { name: bg.name, prods: all, secs: ss };
    });
    Object.keys(SECPROD).forEach(function (k) {
      SECPROD[k].sort(function (a, b) { return (a.page - b.page) || ((a.cell || 0) - (b.cell || 0)); });
    });
    /* 每个专区内有哪些小类（品类）、各多少款、封面用第一张 */
    Object.keys(SECPROD).forEach(function (sid) {
      var m = {}, arr = [];
      SECPROD[sid].forEach(function (p) {
        if (!p.kind) return;
        if (!m[p.kind]) { m[p.kind] = { name: p.kind, count: 0, cover: '' }; arr.push(m[p.kind]); }
        m[p.kind].count++;
        if (!m[p.kind].cover && realPic(p)) m[p.kind].cover = p.thumb;
      });
      arr.sort(function (a, b) { return b.count - a.count; });
      SECKIND[sid] = arr;
    });
  }

  /* ---------- 通用片段 ---------- */
  function hd(title, sub, back) {
    return '<div class="hd">' + (back ? '<button class="back" data-act="back" aria-label="返回">‹</button>' : '') +
      '<h1>' + esc(title) + '</h1>' + (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</div>';
  }
  function brandbar() {
    return '<div class="brandbar"><a class="logo" href="#/home"><img src="assets/logo.svg" alt="' + esc(BRAND) + '"><small>新派照明 · 现货图册</small></a>' +
      '<form class="search" data-act="searchform"><input id="q" name="q" placeholder="搜型号 / 名称，如 晶韵-300" autocomplete="off">' +
      '<button type="submit">搜</button></form></div>';
  }
  function favBtn(p) {
    return '<button class="fav" data-act="fav" data-id="' + p.id + '" aria-label="收藏">' + (isFav(p.id) ? '♥' : '♡') + '</button>';
  }
  function noPic(p) { return !realPic(p); }
  /* 型号撞车时补上款号，客人报货不会报错 */
  function modelTxt(p) {
    if (p.model == null) return '无型号 · 按图款报价';
    return '型号 ' + esc(p.model) + (p.dup ? ' · 款号 ' + esc(p.id) : '');
  }
  function cardHTML(p) {
    /* 图在上，型号 / 规格 / 价格都在图下面，逐行排开 */
    var modelLine = '<div class="md">' + modelTxt(p) + '</div>';
    var specLine = p.spec ? '<div class="ds">' + esc(p.spec) + '</div>' : '';
    var im = noPic(p)
      ? '<div class="im nopic"><b>' + esc(p.model || p.id) + '</b><span>实物图补拍中</span>' + favBtn(p) + '</div>'
      : '<div class="im' + (isSheet(p.kind) ? ' sheet' : '') + '"><img loading="lazy" src="' + th(p.thumb) + '" alt="' + esc(p.name) + '">' + favBtn(p) + '</div>';
    return '<a class="card" href="#/p/' + p.id + '">' + im +
      '<div class="bd"><div class="nm">' + esc(p.name) + '</div>' + modelLine + specLine +
      (p.desc ? '<div class="ds">' + esc(p.desc) + '</div>' : '') +
      '<div class="pr' + (p.price == null ? ' q' : '') + '">' + priceTxt(p) + '</div></div></a>';
  }
  /* 分类卡/专区行的数量文案：0 款的分类改显示资料页数 */
  function catMeta(c) {
    if (c.count > 0) return '<em>' + fmt(c.count) + '</em> 款 · ' + c.children.length + ' 专区';
    var pgs = c.children.reduce(function (n, z) { return n + (z.pages || 0); }, 0);
    return '<em>' + pgs + '</em> 页资料';
  }
  function zoneMeta(z) {
    return z.count > 0 ? fmt(z.count) + ' 款 · 图册 ' + z.pages + ' 页' : z.pages + ' 页资料';
  }
  /* 纯文本版：大类标题右侧/副标题 */
  function catMetaTxt(c) {
    if (c.count > 0) return fmt(c.count) + ' 款';
    return c.children.reduce(function (n, z) { return n + (z.pages || 0); }, 0) + ' 页资料';
  }
  function setTab(t) {
    document.querySelectorAll('#tabbar a').forEach(function (a) { a.classList.toggle('on', a.dataset.tab === t); });
  }

  /* ---------- 路由 ---------- */
  /* 这些页要用到商品数据；商品没到就先给骨架屏，不白屏也不等元数据 */
  var PRODSEG = { sk: 1, cat: 1, big: 1, kind: 1, sec: 1, p: 1, search: 1, album: 1, fav: 1, effect: 1, cart: 1 };
  function isProdRoute() {
    var seg = (location.hash.replace(/^#\/?/, '') || 'home').split('?')[0].split('/');
    return !!PRODSEG[seg[0]];
  }
  function viewLoading() {
    setTab('');
    var html = brandbar();
    if (PROD_ERR) {
      html += '<div class="empty">商品数据没有加载成功，可能是网络抖动。<br>款数、分类和专区的资料都在，重新加载一次就能看。<br>' +
        '<button class="btn" data-act="retryprod">重新加载商品</button></div>';
      app.innerHTML = html;
      return;
    }
    html += '<div class="skhd"><i></i><b></b></div><div class="skgrid">';
    for (var i = 0; i < 6; i++) html += '<div class="skcard"><i></i><b></b><b class="s"></b></div>';
    html += '</div><div class="skhint">正在加载 ' + fmt((D.stats || {}).products || 0) + ' 款现货图册…' +
      (PSLOW ? '<br><small>网速慢的话再等几秒，图片会陆续出来</small>' : '') + '</div>';
    app.innerHTML = html;
  }
  function render() {
    var h = location.hash.replace(/^#\/?/, '') || 'home';
    var q = h.split('?')[0];
    var seg = q.split('/');
    if (io) { io.disconnect(); io = null; }
    /* 换页时把上一条 toast 收掉，别让它留在新页面上（提交成功页曾残留「手机号填 11 位」） */
    toastEl.classList.remove('on');
    clearTimeout(toastEl._t);
    if (window.HMJRoom) HMJRoom.dispose();
    if (window._sheet) closeSheet();
    CURPLAN = ''; GEN.plan = ''; GEN.room = '';
    window.scrollTo(0, 0);
    setTab('');
    document.body.classList.toggle('ondetail', seg[0] === 'p');
    if (PRODSEG[seg[0]] && !PROD_READY) return viewLoading();
    if (seg[0] === 'home' || h === '') return viewHome();
    if (seg[0] === 'category') return viewCategory(decodeURIComponent(seg[1] || ''));
    if (seg[0] === 'sk') return viewSecKinds(decodeURIComponent(seg[1] || ''), decodeURIComponent(seg[2] || ''));
    if (seg[0] === 'cat') return viewCat(decodeURIComponent(seg[1] || ''));
    if (seg[0] === 'big') {
      var bnm = decodeURIComponent(seg[1] || '');
      if (seg[2] === 'all') return viewKind('@big:' + bnm);
      return viewBig(bnm);
    }
    if (seg[0] === 'kind') return viewKind(decodeURIComponent(seg.slice(1).join('/') || ''));
    if (seg[0] === 'sec') return viewSec(decodeURIComponent(seg[1] || ''), seg[2] === 'album');
    if (seg[0] === 'p') return viewDetail(decodeURIComponent(seg[1] || ''));
    if (seg[0] === 'search') return viewSearch(decodeURIComponent((seg.slice(1).join('/') || '')));
    if (seg[0] === 'album') return seg.length > 2 ? viewAlbum(decodeURIComponent(seg[1]), parseInt(seg[2], 10)) : viewAlbumIndex();
    if (seg[0] === 'fav') return viewFav();
    if (seg[0] === 'effect') {
      if (seg[2] === '3d') return viewGen(decodeURIComponent(seg[1] || ''), decodeURIComponent(seg[3] || ''));
      return seg[1] ? viewPlan(decodeURIComponent(seg[1])) : viewEffect();
    }
    if (seg[0] === 'cart') return viewCart();
    location.hash = '#/home';
  }

  /* ---------- 首页 ---------- */
  function viewHome() {
    setTab('home');
    var st = D.stats || {};
    var hot = [];
    ['B', 'C', 'D'].forEach(function (g) {
      if (!CAT[g]) return;
      CAT[g].children.forEach(function (z) { hot.push(z); });
    });
    hot.sort(function (a, b) { return b.count - a.count; });
    hot = hot.slice(0, 3);
    var html = brandbar() +
      '<div class="hero">' +
      '<div class="hrow"><h1>品牌灯饰现货</h1>' +
      '<img class="hlogo" src="assets/logo.svg" alt="' + esc(D.brand || BRAND + '·新派照明') + '"></div>' +
      '<div class="htag">新派照明 · 江山欧派旗下品牌</div>' +
      '<div class="hbadge"><div><b>' + fmt(st.products || 0) + '</b><span>现货产品</span></div>' +
      '<div><b>' + fmt((D.kinds || []).length) + '</b><span>灯饰品类</span></div>' +
      '<div><b>24H</b><span>发货 · 现货供应</span></div></div>' +
      '<div class="hstat">全册 ' + fmt(st.products || 0) + ' 款 · ' + (st.pages || D.pages.length) + ' 页图册 · ' +
      BIGLIST.length + ' 大类 ' + (D.categories.reduce(function (n, c) { return n + c.children.length; }, 0)) + ' 专区</div></div>';
    html += '<a class="fxban" href="#/effect"><div><b>效果 · 户型配灯</b>' +
      '<span>选两室／三室／四室，点房间配灯，看开灯后的真实效果</span></div><em>去配灯 ›</em></a>';
    html += '<div class="sec-title"><h3>按大类选灯</h3><a href="#/category">全部分类 ›</a></div>' + kingGrid();
    html += '<div class="sec-title"><h3>热门专区</h3><a href="#/album">按图册翻 ›</a></div><div class="hot">';
    hot.forEach(function (z) {
      var ps = SECPROD[z.id] || [];
      var cover = firstPic(ps) || z.cover || PENDING;
      html += '<a class="z" href="#/sec/' + z.id + '">' + (cover ? '<img loading="lazy" src="' + th(cover) + '" alt="">' : '') +
        '<b>' + esc(z.name) + '</b><span>' + zoneMeta(z) + '</span></a>';
    });
    html += '</div>';
    html += '<div class="sec-title"><h3>特惠清仓</h3><a href="#/sec/' + nextSecOf('H') + '">进入 ›</a></div>';
    html += storeHTML();
    html += '<div class="foot">' + BRAND + '·新派照明 · 全册 ' + fmt(st.products || 0) + ' 款，价格均为图册指导价，实际以门店开单为准；' +
      (st.with_price != null ? fmt(st.with_price) + ' 款标价、' + fmt((st.products || 0) - st.with_price) + ' 款询价。' : '') + '</div>';
    app.innerHTML = html;
  }
  function nextSecOf(g) { var c = CAT[g]; return c && c.children[0] ? c.children[0].id : ''; }
  /* 门店信息（地址 / 电话 / 微信 / 营业时间）；data/store.json 里填了什么就显示什么 */
  function storeHTML() {
    var s = STORE || {};
    var name = s.name || (BRAND + '·新派照明');
    var rows = '';
    if (s.hours) rows += '<div class="strow"><b>营业时间</b><span>' + esc(s.hours) + '</span></div>';
    if (s.address) rows += '<div class="strow"><b>门店地址</b><span>' + esc(s.address) + '</span></div>';
    if (s.tel) rows += '<div class="strow"><b>门店电话</b><a href="tel:' + esc(s.tel) + '">' + esc(s.tel) + '</a></div>';
    if (s.wechat) rows += '<div class="strow"><b>门店微信</b><span>' + esc(s.wechat) + '</span></div>';
    return '<div class="store"><div class="sthd"><b>' + esc(name) + '</b>' + (s.parent ? '<span>' + esc(s.parent) + '</span>' : '') + '</div>' +
      rows + (s.note ? '<div class="stnote">' + esc(s.note) + '</div>' : '') + '</div>';
  }

  /* ---------- 分类（12 大类 → 33 小类 → 30 专区） ---------- */
  /* 客户视角：先看大类（吸顶灯 / 吊灯 / 风扇灯…），点进去再是小类 */
  function viewCategory(sel) {
    setTab('category');
    var html = brandbar() + cswitch(sel);
    if (!sel) {
      html += '<div class="sec-title"><h3>按大类选灯</h3><span class="cnt">' + BIGLIST.length + ' 大类 · ' +
        (D.kinds || []).length + ' 个小类</span></div>';
      html += '<div class="biggrid">';
      BIGLIST.forEach(function (b) {
        /* 封面：先找这个大类下一个有实拍的小类；全都没有（比如智能门锁）就画文字块，不留白 */
        var cover = '';
        for (var ci = 0; ci < b.kinds.length && !cover; ci++) cover = (KIND[b.kinds[ci].name] || {}).cover || KCOV[b.kinds[ci].name] || '';
        var ph = esc(b.name.replace(/·.*$/, '').slice(0, 4));
        html += '<a class="bigcard" href="#/category/' + encodeURIComponent(b.name) + '">' +
          (cover ? '<img loading="lazy" src="' + th(cover) + '" alt="' + esc(b.name) + '">'
                 : '<i class="ph" aria-hidden="true">' + ph + '</i>') +
          '<div><b>' + esc(b.name) + '</b><span>' + fmt(b.count) + ' 款 · ' + b.kinds.length + ' 个小类</span></div></a>';
      });
      html += '</div>';
      html += '<div class="sec-title"><h3>按门店专区看</h3><a href="#/category/sec">品牌 · 专区 ›</a></div>';
      html += '<div class="foot">门店图册按品牌专区分册，想跟店里同一本翻，就进「品牌 · 专区」。</div>';
      app.innerHTML = html;
      return;
    }
    if (sel === 'sec') {
      html += '<div class="sec-title"><h3>品牌 · 专区</h3><span class="cnt">' +
        (D.categories.reduce(function (n, c) { return n + c.children.length; }, 0)) + ' 个专区 · 点进去看小类</span></div>';
      html += '<div class="zgrid">';
      D.categories.forEach(function (c) {
        c.children.forEach(function (z) {
          if (!z.count) {
            /* 没有商品的专区（安装与资料）也要出现，否则头上写 30 个、实际只有 29 个 */
            html += '<a class="zitem" href="#/sec/' + z.id + '/album"><i></i>' +
              '<b>' + esc(z.name.replace(/^品牌-/, '')) + '</b><span>' + z.pages + ' 页 · 安装资料，无商品</span></a>';
            return;
          }
          var ps = SECPROD[z.id] || [], cover = firstPic(ps) || z.cover || PENDING;
          html += '<a class="zitem" href="#/sk/' + z.id + '">' +
            (cover ? '<img loading="lazy" src="' + th(cover) + '" alt="' + esc(z.name) + '">' : '<i></i>') +
            '<b>' + esc(z.name.replace(/^品牌-/, '')) + '</b><span>' + z.pages + ' 页 · ' + fmt(z.count) + ' 款</span></a>';
        });
      });
      html += '</div>';
      app.innerHTML = html;
      return;
    }
    var b = BIG[sel] || BIGLIST[0];
    html += '<div class="dwrap"><div class="rail" id="rail">';
    BIGLIST.forEach(function (x) {
      html += '<a class="' + (x.name === b.name ? 'on' : '') + '" href="#/category/' + encodeURIComponent(x.name) + '">' +
        esc(x.short || x.name) + '</a>';
    });
    html += '</div><div class="pane">' + kindPane(b) + '</div></div>';
    app.innerHTML = html;
  }

  function cswitch(sel) {
    var zone = sel === 'sec';
    return '<div class="csw">' +
      '<a class="' + (zone ? '' : 'on') + '" href="#/category">灯具类型</a>' +
      '<a class="' + (zone ? 'on' : '') + '" href="#/category/sec">品牌 · 专区</a></div>';
  }

  /* 专区 → 小类格子 */
  function viewSecKinds(secId, kindName) {
    if (kindName) return viewKind(kindName, secId);
    var z = SEC[secId];
    if (!z) { location.hash = '#/category'; return; }
    setTab('category');
    var ks = SECKIND[secId] || [];
    var html = brandbar() + cswitch('sec');
    html += hd(z.name.replace(/^品牌-/, ''), z.pages + ' 页 · ' + fmt(z.count) + ' 款 · ' + ks.length + ' 个小类', true);
    html += '<div class="kpath">分类 <a href="#/category">品牌 · 专区</a> › ' + esc(z.name.replace(/^品牌-/, '')) + '</div>';
    html += '<div class="kgrid kgsec">';
    ks.forEach(function (k) {
      html += '<a class="kitem" href="#/sk/' + secId + '/' + encodeURIComponent(k.name) + '">' +
        '<img loading="lazy" src="' + th(k.cover || PENDING) + '" alt="' + esc(k.name) + '">' +
        '<b>' + esc(k.name) + '</b><span>' + fmt(k.count) + ' 款</span></a>';
    });
    html += '</div>';
    html += '<a class="kall" href="#/sec/' + secId + '">看全部 ' + fmt(z.count) + ' 款 ›</a>';
    if (ks.length <= 2) {
      var ap = SECPROD[secId] || [];
      var shown = ap.filter(function (p) { return p.price != null; }).slice(0, 6);
      if (shown.length < 6) {
        ap.forEach(function (p) { if (shown.length < 6 && shown.indexOf(p) < 0) shown.push(p); });
      }
      if (shown.length) {
        html += '<div class="ph ph2"><h3>热门款</h3><span>先看几款</span></div><div class="kgrid">';
        shown.forEach(function (p) {
          html += '<a class="kitem" href="#/p/' + p.id + '"><img class="' + (isSheet(p.kind) ? 'sheet' : '') + '" loading="lazy" src="' + th(p.thumb) + '" alt="' + esc(p.name) + '">' +
            '<b>' + esc(p.model || nmTail(p)) + '</b><span class="kp' + (p.price == null ? ' kq' : '') + '">' + priceTxt(p) + '</span></a>';
        });
        html += '</div>';
      }
    }
    html += '<div class="pfoot"><a href="#/album/' + secId + '">按图册翻原页 ›</a></div>';
    app.innerHTML = html;
  }

  /* 灯带/线条灯的图是横长条规格卡 */
  function isSheet(kind) { return kind === '灯带' || kind === '线条灯'; }

  /* ---------- 试灯场景：把这款灯装进一个房间，按开关三色调光 ---------- */
  var NO_SCENE = /开关插座|智能门锁|花洒|油烟机|燃气灶|晾衣架|浴霸/;
  function scenePos(kind) {
    if (/台灯/.test(kind)) return 'table';
    if (/落地灯/.test(kind)) return 'floor';
    if (/壁灯/.test(kind)) return 'wall';
    if (/筒射灯|地埋灯|柱头灯/.test(kind)) return 'spot';
    if (/吊灯/.test(kind)) return 'pendant';
    return 'ceiling';
  }
  function lampHTML(pos) {
    if (pos === 'pendant') return '<i class="fx fx-cord"></i><i class="fx fx-shade"></i>';
    if (pos === 'spot') return '<i class="fx fx-recess"></i>';
    if (pos === 'wall') return '<i class="fx fx-sconce"></i>';
    if (pos === 'table') return '<i class="fx fx-tlamp"></i>';
    if (pos === 'floor') return '<i class="fx fx-flamp"></i>';
    return '<i class="fx fx-dome"></i>';
  }
  function sceneHTML(p) {
    if (!p || NO_SCENE.test(p.kind || '')) return '';
    var pos = lampPos(p, 'living');
    var lamp = isSheet(p.kind) ? '<i class="fx fx-strip"></i>' : lampHTML(pos);
    return '<div class="scene" id="scene" data-on="1" data-t="1">' +
      '<div class="sc3d" id="sc3d3d"><span class="sc3d-hint">按住拖动可换视角</span></div>' +
      '<div class="sc-room t1">' +
      '<i class="sc-ceil"></i><i class="sc-wall"></i><i class="sc-floor"></i>' +
      '<i class="sc-win"></i><i class="sc-sofa"></i><i class="sc-table"></i><i class="sc-rug"></i>' +
      '<b class="sc-glow"></b>' +
      lamp +
      '</div>' +
      '<div class="sc-bar">' +
      '<button class="scsw on" data-act="light" aria-label="开关">关灯</button>' +
      '<button class="sct" data-act="temp" data-v="0">暖光 3000K</button>' +
      '<button class="sct on" data-act="temp" data-v="1">中性光 4000K</button>' +
      '<button class="sct" data-act="temp" data-v="2">白光 6500K</button>' +
      '</div>' +
      '<div class="sc-tip">按开关可开／关灯，三个色温点一下就换 · 实景为示意，实际光效以实物为准</div>' +
      '</div>';
  }

  /* 3D 实景试灯：能跑 WebGL 就把 CSS 示意房间换成真 3D 空房间 */
  function canWebGL() {
    try {
      var c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) { return false; }
  }
  /* 规格里的尺寸 → 米： 1000×200×H1500 / Ø600×H120 / 600*600 */
  /* 从规格里量尺寸，单位 mm：1000×200×H1500 / Ø600 / D620*H170mm / 600*600 / 500*500*50mm / 260*H60mm / 370mm */
  function specNums(p) {
    var s = ((p && p.spec) || '').replace(/\s+/g, '');
    /* 两个数相乘；第二段允许写成 H170（高度），例如 260*H60mm、D620*H170mm */
    var w = /(\d{2,4})[×xX*]H?(\d{2,4})/.exec(s);
    var h = /H(\d{2,4})/i.exec(s);
    var d = /(?:Ø|φ|Φ|直径|D)(\d{2,4})/i.exec(s);
    /* 只有直径一种写法：370mm / 500 mm */
    var bare = /(\d{2,4})mm/i.exec(s);
    var hd = /(?:G|E)\d{1,2}[^\d/]{0,6}\*(\d{1,2})/i.exec(s);
    function mm(v) {
      var n = v ? parseInt(v, 10) : 0;
      return n >= 80 ? Math.min(2.4, n / 1000) : 0;      /* 小于 80 的多半是「3 头」「8 寸」，不是尺寸 */
    }
    return {
      w: w ? mm(w[1]) : (d ? mm(d[1]) : (bare ? mm(bare[1]) : 0)),
      d: w ? mm(w[2]) : 0,
      h: h ? mm(h[1]) : 0,
      heads: hd ? parseInt(hd[1], 10) : 1
    };
  }
  /* 灯装哪儿：品类定大类，规格定是不是吊装；厨房/卫生间/阳台/过道层高不够，长吊灯一律吸顶装 */
  function lampPos(p, roomT) {
    var pos = scenePos((p && p.kind) || '');
    var sn = specNums(p);
    if (pos === 'ceiling' && sn.h >= 0.6) pos = 'pendant';
    if (pos === 'pendant' && /^(bath|kit|kitchen|balcony|hall|study)$/.test(roomT || '')) pos = 'ceiling';
    return pos;
  }
  /* 3D 挂了要说话：退回平面示意（俯视房间 ＋ 灯位），并给一个「再试一次」 */
  function plan2D(r, p) {
    var name = (r && r.name) || '房间';
    var area = r && r.area ? r.area + '㎡' : '';
    var asp = r && r.w && r.h ? Math.max(0.7, Math.min(1.8, r.w / r.h)) : 1.3;
    var W = 260, H = Math.round(W / asp);
    var sn = p ? specNums(p) : { w: 0, h: 0, heads: 1 };
    var dia = sn.w ? Math.round(Math.max(16, Math.min(96, sn.w * 150))) : 30;
    var pos = p ? lampPos(p, (r && r.t) || 'living') : 'ceiling';
    var tag = p ? ((p.kind || (pos === 'pendant' ? '吊灯' : '吸顶灯')) + (sn.w ? ' · 直径约 ' + Math.round(sn.w * 1000) + 'mm' : '') +
      (sn.heads > 1 ? ' · ' + sn.heads + ' 头' : '')) : '还没配灯';
    return '<svg class="plan2d" viewBox="0 0 ' + W + ' ' + H + '" aria-label="' + esc(name) + '平面示意">' +
      '<rect x="1" y="1" width="' + (W - 2) + '" height="' + (H - 2) + '" rx="6" fill="#f7f9fc" stroke="#c3cfdd" stroke-width="2"/>' +
      '<circle cx="' + (W / 2) + '" cy="' + (H / 2) + '" r="' + (dia / 2) + '" fill="none" stroke="#1f3a5f" stroke-width="1.6" stroke-dasharray="4 3"/>' +
      '<circle cx="' + (W / 2) + '" cy="' + (H / 2) + '" r="2.5" fill="#1f3a5f"/>' +
      '<text x="' + (W / 2) + '" y="' + (H / 2 + dia / 2 + 15) + '" text-anchor="middle" font-size="11" fill="#5f6c7d">' + esc(tag) + '</text>' +
      '<text x="10" y="18" font-size="11" fill="#5f6c7d">' + esc(name + (area ? ' · ' + area : '') + ' · 俯视示意') + '</text>' +
      '</svg>';
  }
  function load3D(host, txt) {
    if (!host || host.querySelector('.load3d')) return;
    var d = document.createElement('div');
    d.className = 'load3d';
    d.innerHTML = '<i></i><span>' + esc(txt || '正在生成 3D 效果…') + '</span>';
    host.appendChild(d);
  }
  function clear3DState(host) {
    if (!host) return;
    host.classList.remove('fail');
    var l = host.querySelector('.load3d'); if (l) l.parentNode.removeChild(l);
    var pl = host.querySelector('.plan2d'); if (pl) pl.parentNode.removeChild(pl);
    dropNote(host);
  }
  /* 提示条放在 3D 盒子下面（不进画面里），免得压住提示、灯位标签和色温按钮 */
  function placeNote(host, n) {
    n.classList.add('block');
    var box = host.parentNode || host;
    box.insertBefore(n, host.nextSibling);
  }
  function dropNote(host) {
    if (!host) return;
    [host, host.parentNode].forEach(function (b) {
      if (!b) return;
      [].slice.call(b.children || []).forEach(function (c) {
        if (c.classList && c.classList.contains('n3d')) b.removeChild(c);
      });
    });
  }
  function note3D(host, msg, act, r, p) {
    if (!host) return;
    var l = host.querySelector('.load3d'); if (l) l.parentNode.removeChild(l);
    if (!host.querySelector('.plan2d')) host.insertAdjacentHTML('afterbegin', plan2D(r, p));
    host.classList.add('fail');
    dropNote(host);
    var n = document.createElement('div'); n.className = 'n3d';
    n.innerHTML = '<b>3D 没出图，先用平面示意</b><span>' + esc(msg) + '</span>' +
      (act ? '<button class="n3dbtn" data-act="' + act + '">再试一次</button>' : '');
    placeNote(host, n);
  }
  function threeDOpts(p, on, t, roomT) {
    var sn = specNums(p);
    return {
      kind: p.kind || '', pos: lampPos(p, roomT || 'living'), strip: isSheet(p.kind),
      img: th(p.thumb), on: on, t: t || 0, w: sn.w || 0, h: sn.h || 0
    };
  }
  /* 详情页的 3D 挂了：隐藏 3D 盒子，露出下面的 CSS 平面房间，并在房间上给一条说明 */
  function sceneFail(sc, msg) {
    if (!sc) return;
    sc.classList.remove('webgl');
    dropNote(sc);
    var n = document.createElement('div'); n.className = 'n3d';
    n.innerHTML = '<b>3D 没出图，这是平面示意</b><span>' + esc(msg) + '</span>' +
      '<button class="n3dbtn" data-act="try3d">再试一次</button>';
    placeNote(sc, n);
  }
  function startScene3D(p) {
    var sc = document.getElementById('scene'), host = document.getElementById('sc3d3d');
    if (!sc || !host || !p || !realPic(p)) return;
    window._try3d = p;
    if (!canWebGL()) {
      sceneFail(sc, '这台设备／浏览器不支持 3D，下面用平面房间示意，开灯和色温照样能看');
      return;
    }
    var done = false;
    sc.classList.add('webgl');
    load3D(host, '正在生成 3D 场景…');
    var to = setTimeout(function () {
      if (done) return;
      sceneFail(sc, '场景加载超时，先看平面示意，网络好了点「再试一次」');
    }, 8000);
    function go() {
      if (!document.body.contains(host) || !window.HMJRoom) return;
      window.HMJRoom.mount(host, threeDOpts(p, sc.dataset.on === '1', parseInt(sc.dataset.t, 10) || 0)).then(function (h) {
        if (h && document.body.contains(host)) { done = true; clearTimeout(to); clear3DState(host); }
        else { sc.classList.remove('webgl'); if (h) h.dispose(); }
      }).catch(function () {
        clearTimeout(to);
        sceneFail(sc, '这台设备的显卡没跑起来，先看平面示意');
      });
    }
    if (window.HMJRoom) { go(); return; }
    var s = document.createElement('script');
    s.src = 'js/room3d.js?v=28';
    s.onload = go;
    s.onerror = function () { clearTimeout(to); sceneFail(sc, '3D 组件没加载下来，检查一下网络再点「再试一次」'); };
    document.head.appendChild(s);
  }

  /* 商品名去掉品类前缀，只留能区分的那一截（图册号/型号） */
  function nmTail(p) {
    var s = p.name || '';
    var i = s.indexOf(' · ');
    return i > 0 ? s.slice(i + 3) : s;
  }

  function kindPane(b) {
    var h = '<div class="ph"><h3>' + esc(b.name) + '</h3><span>' + fmt(b.count) + ' 款 · ' + b.kinds.length + ' 个小类</span></div>';
    h += '<div class="kgrid">';
    b.kinds.forEach(function (k) {
      var kk = KIND[k.name] || {}, kcv = kk.cover || KCOV[k.name] || PENDING;
      h += '<a class="kitem" href="#/kind/' + encodeURIComponent(k.name) + '">' +
        '<img class="' + (isSheet(k.name) ? 'sheet' : '') + '" loading="lazy" src="' + th(kcv) + '" alt="' + esc(k.name) + '">' +
        '<b>' + esc(k.name) + '</b><span>' + fmt(k.count) + ' 款</span></a>';
    });
    h += '</div>';
    h += '<a class="kall" href="#/big/' + encodeURIComponent(b.name) + '/all">看全部 ' + fmt(b.count) + ' 款 ›</a>';
    /* 小类很少的大类（1~2 个）：右边直接放几款实货，别留一大片空白 */
    if (b.kinds.length <= 2) {
      var ap = (KIND['@big:' + b.name] || {}).prods || [];
      var shown = ap.filter(function (p) { return p.price != null; }).slice(0, 6);
      if (shown.length < 6) {
        ap.forEach(function (p) { if (shown.length < 6 && shown.indexOf(p) < 0) shown.push(p); });
      }
      if (shown.length) {
        h += '<div class="ph ph2"><h3>热门款</h3><span>先看几款</span></div><div class="kgrid">';
        shown.forEach(function (p) {
          h += '<a class="kitem" href="#/p/' + p.id + '"><img loading="lazy" src="' + th(p.thumb) + '" alt="' + esc(p.name) + '">' +
            '<b>' + esc(p.model || nmTail(p)) + '</b><span class="kp' + (p.price == null ? ' kq' : '') + '">' + priceTxt(p) + '</span></a>';
        });
        h += '</div>';
      }
    }
    h += '<div class="pfoot"><a href="#/album">按图册专区找货 ›</a></div>';
    return h;
  }

  /* 首页金刚区：12 个大类，4 列 */
  function kingGrid() {
    var h = '<div class="king">';
    BIGLIST.forEach(function (b) {
      var cov = '', ck = b.kinds[0];
      for (var ci = 0; ci < b.kinds.length; ci++) {
        var kc = (KIND[b.kinds[ci].name] || {}).cover || KCOV[b.kinds[ci].name] || '';
        if (kc) { cov = kc; ck = b.kinds[ci]; break; }
      }
      cov = cov || PENDING;
      h += '<a href="#/category/' + encodeURIComponent(b.name) + '">' +
        '<img class="' + (isSheet(ck.name) ? 'sheet' : '') + '" loading="lazy" src="' + th(cov) + '" alt="' + esc(b.name) + '">' +
        '<b>' + esc(b.short || b.name) + '</b><span>' + fmt(b.count) + '</span></a>';
    });
    return h + '</div>';
  }

  function viewCat(g) {
    var c = CAT[g];
    if (!c) { location.hash = '#/category'; return; }
    setTab('category');
    var html = hd(c.name, c.count > 0 ? fmt(c.count) + ' 款 · ' + c.children.length + ' 专区' : catMetaTxt(c), true) + '<div class="zlist">';
    c.children.forEach(function (z) {
      html += '<a class="row" href="#/sec/' + z.id + '"><div class="nm"><b>' + esc(z.name) + '</b>' +
        '<span>' + zoneMeta(z) + '</span></div><div class="go">›</div></a>';
    });
    html += '</div>';
    if (c.children.length) {
      html += '<div class="sec-title"><h3>本类图册</h3></div><a class="more" href="#/sec/' + c.children[0].id + '/album">翻图册原页 ›</a>';
    }
    app.innerHTML = html;
  }

  /* ---------- 大类：统一落到分类页的对应栏位 ---------- */
  function viewBig(name) {
    location.hash = '#/category/' + encodeURIComponent(name);
  }

  function viewKind(k, sec) {
    var kk = KIND[k];
    if (!kk) { location.hash = '#/category'; return; }
    setTab('category');
    LK = { kind: k, shown: 0, sort: 'album', sec: sec || '' };
    var isBig = k.slice(0, 5) === '@big:';
    var bgn = isBig ? k.slice(5) : null;
    var sn = LK.sec && SEC[LK.sec] ? SEC[LK.sec].name.replace(/^品牌-/, '') : '';
    var nl = LK.sec ? (SECPROD[LK.sec] || []).filter(function (p) { return p.kind === k; }).length : kk.prods.length;
    var html = hd(isBig ? bgn + ' · 全部' : k, fmt(nl) + ' 款' + (sn ? ' · ' + sn : ' · 来自 ' + Object.keys(kk.secs).length + ' 个专区'), true);
    if (sn) html += '<div class="kpath">分类 <a href="#/category">品牌 · 专区</a> › <a href="#/sk/' + LK.sec + '">' + esc(sn) + '</a> › ' + esc(k) + '</div>';
    if (isBig) html += '<div class="kpath">大类 <a href="#/big/' + encodeURIComponent(bgn) + '">' + esc(bgn) + '</a> › 全部商品</div>';
    var par = !isBig && BIGOF[k] ? BIGOF[k] : null;
    if (par) html += '<div class="kpath">大类 <a href="#/category/' + encodeURIComponent(par) + '">' + esc(par) + '</a> › ' + esc(k) + '</div>';
    html += '<div class="kchips ksort"><button class="kchip on" data-act="ksort" data-v="album">图册顺序</button>' +
      '<button class="kchip" data-act="ksort" data-v="price">价格从低到高</button></div>' +
      '<div class="count" id="khint">按图册顺序；点开看型号、规格与图册原页</div>' +
      '<div class="grid2" id="kgrid"></div><div id="ksentinel"></div><button class="more" id="kmore">加载更多</button>';
    app.innerHTML = html;
    moreKind();
    var sen = document.getElementById('ksentinel');
    if ('IntersectionObserver' in window && sen) {
      io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) moreKind(); }, { rootMargin: '600px' });
      io.observe(sen);
    }
  }
  function kindList() {
    var kk = KIND[LK.kind]; if (!kk) return [];
    var src = kk.prods;
    if (LK.sec) src = src.filter(function (p) { return p.sec === LK.sec; });
    if (LK.sort !== 'price') return src;
    return src.slice().sort(function (a, b) {
      var pa = a.price == null ? 1e9 : a.price, pb = b.price == null ? 1e9 : b.price;
      return pa - pb;
    });
  }
  function moreKind() {
    var kk = KIND[LK.kind]; if (!kk) return;
    var grid = document.getElementById('kgrid'); if (!grid) return;
    var list = kindList();
    var next = list.slice(LK.shown, LK.shown + PAGE);
    var buf = ''; next.forEach(function (p) { buf += cardHTML(p); });
    grid.insertAdjacentHTML('beforeend', buf);
    LK.shown += next.length;
    var btn = document.getElementById('kmore');
    if (btn) {
      if (LK.shown >= list.length) btn.style.display = 'none';
      else btn.textContent = '加载更多（还有 ' + (list.length - LK.shown) + ' 款）';
    }
    if (io && LK.shown >= list.length) { io.disconnect(); io = null; }
  }

  /* ---------- 专区：商品（2 列分页）/ 图册 ---------- */
  function viewSec(secId, album) {
    var z = SEC[secId];
    if (!z) { location.hash = '#/category'; return; }
    if (album) return viewSecAlbum(secId);
    LS.sec = secId; LS.shown = 0;
    var html = hd(z.name, z.count > 0 ? z.count + ' 款 · 图册 ' + z.pages + ' 页' : '图册 ' + z.pages + ' 页资料', true);
    html += '<div class="tabs">' + (z.count > 0
      ? '<button class="on" data-act="tabprod">商品 ' + z.count + '</button>'
      : '') + '<button class="' + (z.count > 0 ? '' : 'on') + '" data-act="tabalbum" data-id="' + secId + '">图册 ' + z.pages + ' 页</button></div>';
    if (z.qr) html += '<div class="count">原图册二维码：' + esc(z.qr) + '</div>';
    if (!z.count) {
      // 0 款的专区（安装与资料）：直接把该专区图册页渲染出来，别给客户一个空屏
      var pgs = SECPAGES[secId] || [];
      html += '<div class="count">本类只放图册资料，共 ' + pgs.length + ' 页，点开可缩放</div><div class="pgrid">';
      pgs.forEach(function (g) {
        html += '<a class="pg" href="#/album/' + secId + '/' + g.page + '"><img loading="lazy" src="' + g.img + '" alt="第' + g.page + '页">' +
          '<span>第 ' + g.page + ' 页</span></a>';
      });
      html += '</div>';
      app.innerHTML = html;
      return;
    }
    html += '<div class="count" id="cnt">共 ' + z.count + ' 款，按图册页序排</div>' +
      '<div class="grid2" id="grid"></div><div id="sentinel"></div><button class="more" id="morebtn">加载更多</button>';
    app.innerHTML = html;
    more();
    var sen = document.getElementById('sentinel');
    if ('IntersectionObserver' in window && sen) {
      io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) more(); }, { rootMargin: '600px' });
      io.observe(sen);
    }
  }
  function more() {
    var z = SEC[LS.sec]; if (!z) return;
    var all = SECPROD[LS.sec] || [];
    var grid = document.getElementById('grid'); if (!grid) return;
    var next = all.slice(LS.shown, LS.shown + PAGE);
    var buf = '';
    next.forEach(function (p) { buf += cardHTML(p); });
    grid.insertAdjacentHTML('beforeend', buf);
    LS.shown += next.length;
    var btn = document.getElementById('morebtn');
    var cnt = document.getElementById('cnt');
    if (cnt) cnt.textContent = '共 ' + all.length + ' 款，已显示 ' + LS.shown + ' 款';
    if (btn) {
      if (LS.shown >= all.length) btn.style.display = 'none';
      else btn.textContent = '加载更多（还有 ' + (all.length - LS.shown) + ' 款）';
    }
    if (io && LS.shown >= all.length) { io.disconnect(); io = null; }
  }

  function viewSecAlbum(secId) {
    var z = SEC[secId];
    if (!z) { location.hash = '#/category'; return; }
    var pgs = SECPAGES[secId] || [];
    var html = hd(z.name + ' · 图册', pgs.length + ' 页 · 点开可缩放', true);
    html += '<div class="tabs"><button data-act="tabprod2" data-id="' + secId + '">商品 ' + z.count + '</button>' +
      '<button class="on">图册 ' + z.pages + ' 页</button></div><div class="pgrid">';
    pgs.forEach(function (g, i) {
      html += '<a class="pg" href="#/album/' + secId + '/' + g.page + '"><img loading="lazy" src="' + g.img + '" alt="第' + g.page + '页">' +
        '<span>第 ' + g.page + ' 页</span></a>';
    });
    html += '</div>';
    app.innerHTML = html;
  }

  /* ---------- 图册 tab：按 12 大类分（跟分类页同一套口径，不再单独按 9 本图册分） ---------- */
  function secBigName(secId) {
    var ks = SECKIND[secId] || [], best = '', n = -1;
    ks.forEach(function (k) { if (k.count > n) { n = k.count; best = BIGOF[k.name] || ''; } });
    return best;
  }
  function viewAlbumIndex() {
    setTab('album');
    var html = brandbar() + hd('图册原页', '共 ' + D.pages.length + ' 页，按大类翻看');
    var allZ = [];
    D.categories.forEach(function (c) { c.children.forEach(function (z) { if (z.count > 0) allZ.push(z); }); });
    var used = {};
    BIGLIST.forEach(function (bg) {
      var zs = allZ.filter(function (z) { return secBigName(z.id) === bg.name; });
      if (!zs.length) {
        /* 这类款散在综合专区里，没有独立图册页：给一个按品类看的入口，别让大类从索引里消失 */
        html += '<div class="gcat"><h3>' + esc(bg.name) + '<span class="cnt">' + fmt(bg.count) + ' 款</span></h3><div class="zlist">' +
          '<a class="row" href="#/big/' + encodeURIComponent(bg.name) + '"><div class="nm"><b>按品类看 ' + esc(bg.name) + '</b>' +
          '<span>这类款分散在综合专区里，没有单独图册页</span></div><div class="go">›</div></a></div></div>';
        return;
      }
      zs.forEach(function (z) { used[z.id] = 1; });
      var pgs = zs.reduce(function (n, z) { return n + (z.pages || 0); }, 0);
      html += '<div class="gcat"><h3>' + esc(bg.name) + '<span class="cnt">' + fmt(bg.count) + ' 款 · ' + pgs + ' 页</span></h3><div class="zlist">';
      zs.forEach(function (z) {
        html += '<a class="row" href="#/sec/' + z.id + '/album"><div class="nm"><b>' + esc(z.name.replace(/^品牌-/, '')) + '</b>' +
          '<span>图册 ' + z.pages + ' 页 · ' + fmt(z.count) + ' 款</span></div><div class="go">›</div></a>';
      });
      html += '</div></div>';
    });
    var rest = allZ.filter(function (z) { return !used[z.id]; });
    if (rest.length) {
      html += '<div class="gcat"><h3>其他专区<span class="cnt">' + rest.length + ' 个</span></h3><div class="zlist">';
      rest.forEach(function (z) {
        html += '<a class="row" href="#/sec/' + z.id + '/album"><div class="nm"><b>' + esc(z.name.replace(/^品牌-/, '')) + '</b>' +
          '<span>图册 ' + z.pages + ' 页 · ' + fmt(z.count) + ' 款</span></div><div class="go">›</div></a>';
      });
      html += '</div></div>';
    }
    app.innerHTML = html;
  }

  /* ---------- 图册单页浏览（可缩放/拖动） ---------- */
  var Z = { s: 1, x: 0, y: 0, drag: null };
  function viewAlbum(secId, pageNo) {
    var z = SEC[secId], pgs = SECPAGES[secId] || [];
    if (!z || !pgs.length) { location.hash = '#/album'; return; }
    var i = 0;
    for (var k = 0; k < pgs.length; k++) if (pgs[k].page === pageNo) { i = k; break; }
    var g = pgs[i];
    Z = { s: 1, x: 0, y: 0, drag: null };
    var html = hd(z.name + ' · 第 ' + g.page + ' 页', '图册原页 ' + (i + 1) + '/' + pgs.length, true);
    html += '<div class="album-w" id="aw"><img id="aimg" src="' + g.img + '" alt="第' + g.page + '页"></div>';
    html += '<div class="albarbar"><button data-act="zoomout">－</button>' +
      '<div class="pgno">第 <input id="pgjump" type="number" min="1" max="' + pgs.length + '" inputmode="numeric" value="' + g.page + '"> 页 / 共 ' + pgs.length + ' 页' +
      '<button class="pgj" data-act="pgjump">跳转</button></div>' +
      '<button data-act="zoomin">＋</button></div>';
    html += '<div class="albarbar">' +
      (i > 0 ? '<button data-act="pgprev" data-sec="' + secId + '">‹ 上一页</button>' : '<button disabled>‹ 上一页</button>') +
      '<button data-act="zoomreset" style="flex:1">1:1</button>' +
      (i < pgs.length - 1 ? '<button data-act="pgnext" data-sec="' + secId + '">下一页 ›</button>' : '<button disabled>下一页 ›</button>') +
      '</div>';
    html += '<a class="more" href="#/sec/' + secId + '">看本专区 ' + z.count + ' 款商品 ›</a>';
    app.innerHTML = html;
    window._alb = { sec: secId, i: i, pgs: pgs };
    var aw = document.getElementById('aw');
    var tap = null;
    aw.addEventListener('pointerdown', function (e) {
      tap = { x: e.clientX, y: e.clientY, moved: false };
      if (Z.s <= 1) return;
      Z.drag = { x: e.clientX - Z.x, y: e.clientY - Z.y };
      aw.setPointerCapture(e.pointerId);
    });
    aw.addEventListener('pointermove', function (e) {
      if (tap && Math.abs(e.clientX - tap.x) + Math.abs(e.clientY - tap.y) > 6) tap.moved = true;
      if (!Z.drag) return;
      Z.x = e.clientX - Z.drag.x; Z.y = e.clientY - Z.drag.y; applyZoom();
    });
    aw.addEventListener('pointerup', function (e) {
      Z.drag = null;
      var t = tap; tap = null;
      if (!t || t.moved) return;
      var r = aw.getBoundingClientRect();
      var rx = (e.clientX - r.left) / r.width;
      if (Z.s > 1) { Z.s = 1; Z.x = 0; Z.y = 0; applyZoom(); return; }
      if (rx >= 0.6) {
        Z.s = 2.5;
        Z.x = Math.round((1 - Z.s) * (e.clientX - r.left));
        Z.y = Math.round((1 - Z.s) * (e.clientY - r.top) * 0.6);
        applyZoom();
        toast('已放大 · 点图片任意处还原');
      }
    });
    aw.addEventListener('pointercancel', function () { Z.drag = null; tap = null; });
  }
  function applyZoom() {
    var img = document.getElementById('aimg'); if (!img) return;
    img.style.transform = 'translate(' + Z.x + 'px,' + Z.y + 'px) scale(' + Z.s + ')';
  }

  /* ==================================================================
     效果 · 户型配灯
     选户型 → 点房间挑灯（自动只给适合这间房的品类）→ 昼夜 + 三色温看光效
     配好的方案存本机 localStorage: hmj_plan = { <planId>: {temp,night,rooms:{rid:pid}} }
     ================================================================== */
  var TEMPC = ['#ffb257', '#ffd9a8', '#e6f1ff'];
  var ROOMKIND = {
    living:  ['吸顶灯', '吊灯', '小吊灯', '水晶吸顶灯', '异形吸顶灯', '风扇灯', '红木吸顶灯', '落地灯', '灯带'],
    dining:  ['餐吊灯', '小吊灯', '吊灯', '圈形吊灯', '水晶吊灯', '新中式吊灯', '全铜吊灯', '藤编吊灯', '艺术吊灯'],
    kitchen: ['三防灯', '吸顶灯', '筒射灯', '灯带'],
    bath:    ['三防灯', '吸顶灯', '筒射灯', '浴霸'],
    bedroom: ['吸顶灯', '水晶吸顶灯', '小吊灯', '吊灯', '壁灯', '台灯', '落地灯'],
    study:   ['吸顶灯', '台灯', '吊灯', '小吊灯', '落地灯', '线条灯'],
    balcony: ['三防灯', '吸顶灯', '筒射灯'],
    hall:    ['筒射灯', '吸顶灯', '灯带']
  };
  var PLANS = [
    {
      id: '1br', name: '一室一厅一卫', area: 56, tag: '单身 / 小夫妻 · 过渡首套',
      rooms: [
        { id: 'bal', name: '阳台', x: 6, y: 0, w: 46, h: 12, area: 4, t: 'balcony', dim: 0.72, tile: 1 },
        { id: 'liv', name: '客厅', x: 6, y: 12, w: 46, h: 44, area: 18, t: 'living' },
        { id: 'br1', name: '卧室', x: 52, y: 12, w: 34, h: 44, area: 14, t: 'bedroom', dim: 0.82 },
        { id: 'kit', name: '厨房', x: 6, y: 56, w: 26, h: 26, area: 6, t: 'kitchen', tile: 1 },
        { id: 'bat', name: '卫生间', x: 32, y: 56, w: 22, h: 26, area: 5, t: 'bath', dim: 0.85, tile: 1 },
        { id: 'hal', name: '玄关', x: 54, y: 56, w: 32, h: 26, area: 4, t: 'hall', dim: 0.78 }
      ]
    },
    {
      id: '2br', name: '两室一厅一卫', area: 89, tag: '小两口 · 首套刚需',
      rooms: [
        { id: 'bal', name: '阳台', x: 8, y: 0, w: 52, h: 12, area: 6, t: 'balcony', dim: 0.72, tile: 1 },
        { id: 'liv', name: '客厅', x: 8, y: 12, w: 52, h: 44, area: 23, t: 'living' },
        { id: 'din', name: '餐厅', x: 60, y: 12, w: 32, h: 26, area: 8, t: 'dining', dim: 0.9 },
        { id: 'kit', name: '厨房', x: 60, y: 38, w: 32, h: 18, area: 6, t: 'kitchen', tile: 1 },
        { id: 'hal', name: '过道', x: 92, y: 12, w: 20, h: 44, area: 9, t: 'hall', dim: 0.78 },
        { id: 'br1', name: '主卧', x: 8, y: 56, w: 44, h: 36, area: 16, t: 'bedroom', dim: 0.82 },
        { id: 'br2', name: '次卧', x: 52, y: 56, w: 40, h: 36, area: 14, t: 'bedroom', dim: 0.82 },
        { id: 'bat', name: '卫生间', x: 92, y: 56, w: 20, h: 36, area: 7, t: 'bath', dim: 0.85, tile: 1 }
      ]
    },
    {
      id: '3br', name: '三室一厅两卫', area: 118, tag: '三口之家 · 主流改善',
      rooms: [
        { id: 'bal', name: '阳台', x: 6, y: 0, w: 58, h: 11, area: 6, t: 'balcony', dim: 0.72, tile: 1 },
        { id: 'liv', name: '客厅', x: 6, y: 11, w: 58, h: 46, area: 27, t: 'living' },
        { id: 'din', name: '餐厅', x: 64, y: 11, w: 34, h: 24, area: 8, t: 'dining', dim: 0.9 },
        { id: 'kit', name: '厨房', x: 64, y: 35, w: 34, h: 22, area: 8, t: 'kitchen', tile: 1 },
        { id: 'hal', name: '过道', x: 98, y: 11, w: 18, h: 46, area: 8, t: 'hall', dim: 0.78 },
        { id: 'br1', name: '主卧', x: 6, y: 57, w: 46, h: 43, area: 18, t: 'bedroom', dim: 0.82 },
        { id: 'br2', name: '次卧', x: 52, y: 57, w: 36, h: 43, area: 14, t: 'bedroom', dim: 0.82 },
        { id: 'br3', name: '儿童房', x: 88, y: 57, w: 28, h: 43, area: 12, t: 'bedroom', dim: 0.8 },
        { id: 'bat1', name: '主卫', x: 116, y: 57, w: 18, h: 22, area: 4, t: 'bath', dim: 0.85, tile: 1 },
        { id: 'bat2', name: '客卫', x: 116, y: 79, w: 18, h: 21, area: 4, t: 'bath', dim: 0.85, tile: 1 }
      ]
    },
    {
      id: '4br', name: '四室一厅两卫', area: 143, tag: '二孩 / 三代同住',
      rooms: [
        { id: 'bal', name: '阳台', x: 6, y: 0, w: 66, h: 11, area: 7, t: 'balcony', dim: 0.72, tile: 1 },
        { id: 'liv', name: '客厅', x: 6, y: 11, w: 66, h: 48, area: 30, t: 'living' },
        { id: 'din', name: '餐厅', x: 72, y: 11, w: 36, h: 24, area: 9, t: 'dining', dim: 0.9 },
        { id: 'kit', name: '厨房', x: 72, y: 35, w: 36, h: 24, area: 9, t: 'kitchen', tile: 1 },
        { id: 'hal', name: '过道', x: 108, y: 11, w: 26, h: 48, area: 9, t: 'hall', dim: 0.78 },
        { id: 'br1', name: '主卧', x: 6, y: 59, w: 52, h: 45, area: 22, t: 'bedroom', dim: 0.82 },
        { id: 'br2', name: '次卧', x: 58, y: 59, w: 36, h: 45, area: 15, t: 'bedroom', dim: 0.82 },
        { id: 'br3', name: '儿童房', x: 94, y: 59, w: 32, h: 45, area: 13, t: 'bedroom', dim: 0.8 },
        { id: 'std', name: '书房', x: 126, y: 59, w: 28, h: 45, area: 11, t: 'study', dim: 0.88 },
        { id: 'bat1', name: '主卫', x: 134, y: 11, w: 20, h: 24, area: 4, t: 'bath', dim: 0.85, tile: 1 },
        { id: 'bat2', name: '客卫', x: 134, y: 35, w: 20, h: 24, area: 4, t: 'bath', dim: 0.85, tile: 1 }
      ]
    }
  ];
  var PST = load('hmj_plan', {});   /* 各户型的配灯方案 */
  var CURPLAN = '';                 /* 当前户型 id */
  var GEN = { plan: '', room: '' };  /* 当前 3D 生成页 */

  function planOf(id) { for (var i = 0; i < PLANS.length; i++) if (PLANS[i].id === id) return PLANS[i]; return null; }
  function roomOf(plan, rid) { for (var i = 0; i < plan.rooms.length; i++) if (plan.rooms[i].id === rid) return plan.rooms[i]; return null; }
  function planState(id) {
    var s = PST[id];
    if (!s || typeof s !== 'object') s = PST[id] = {};
    if (typeof s.temp !== 'number') s.temp = 1;
    if (s.night == null) s.night = 1;
    if (!s.rooms || typeof s.rooms !== 'object') s.rooms = {};
    return s;
  }
  function savePlan() { save('hmj_plan', PST); }
  function rkinds(r) { return (ROOMKIND[r.t] || []).filter(function (k) { return KIND[k] && KIND[k].prods.length; }); }
  function prodsOfKinds(kinds) {
    var seen = {}, out = [];
    kinds.forEach(function (k) {
      ((KIND[k] || {}).prods || []).forEach(function (p) { if (!seen[p.id]) { seen[p.id] = 1; out.push(p); } });
    });
    return out;
  }
  /* 有图有价的排前面：客户先看能直接报钱的 */
  function sortPick(list) {
    var a = [], b = [], c = [];
    list.forEach(function (p) { if (realPic(p) && p.price != null) a.push(p); else if (realPic(p)) b.push(p); else c.push(p); });
    return a.concat(b, c);
  }
  function pickList(r, kinds) { return sortPick(prodsOfKinds(kinds || rkinds(r))); }
  function shortModel(p) {
    var s = String(p.model || nmTail(p) || '').replace(/\s+/g, ' ');
    return s.length > 12 ? s.slice(0, 12) + '…' : s;
  }
  function planBox(plan) {
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    plan.rooms.forEach(function (r) {
      if (r.x < x0) x0 = r.x; if (r.y < y0) y0 = r.y;
      if (r.x + r.w > x1) x1 = r.x + r.w; if (r.y + r.h > y1) y1 = r.y + r.h;
    });
    return [x0 - 1.8, y0 - 1.8, (x1 - x0) + 3.6, (y1 - y0) + 3.6];
  }

  /* 户型平面图：SVG 画，房间点得动；夜里每间按配的灯打一片光 */
  function fpSVG(plan, opts) {
    opts = opts || {};
    var st = planState(plan.id);
    var night = opts.night != null ? opts.night : !!st.night;
    var tc = TEMPC[st.temp || 0] || TEMPC[1];
    var bx = planBox(plan);
    var s = '<svg class="fp' + (night ? ' night' : ' day') + '" viewBox="' + bx.join(' ') +
      '" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet">';
    s += '<defs><filter id="fsh" x="-40%" y="-40%" width="180%" height="180%">' +
      '<feDropShadow dx="0" dy=".7" stdDeviation=".9" flood-color="#000" flood-opacity=".38"/></filter>' +
      '<pattern id="pwood" width="9" height="2.6" patternUnits="userSpaceOnUse">' +
      '<line class="pk" x1="0" y1="1.3" x2="9" y2="1.3"/><line class="pk" x1="4.5" y1="0" x2="4.5" y2="1.3"/></pattern>' +
      '<pattern id="ptile" width="3.4" height="3.4" patternUnits="userSpaceOnUse">' +
      '<rect class="pk2" x="0" y="0" width="3.4" height="3.4" fill="none"/></pattern>' +
      '<linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#071018" stop-opacity="0"/>' +
      '<stop offset=".6" stop-color="#071018" stop-opacity=".12"/>' +
      '<stop offset="1" stop-color="#071018" stop-opacity=".5"/></linearGradient>';
    plan.rooms.forEach(function (r) {
      var rad = Math.max(9, Math.min(r.w, r.h) * 0.62);
      s += '<radialGradient id="g_' + plan.id + '_' + r.id + '" gradientUnits="userSpaceOnUse" cx="' +
        (r.x + r.w / 2) + '" cy="' + (r.y + r.h / 2) + '" r="' + rad + '">' +
        '<stop offset="0" stop-color="#fff8ec" stop-opacity=".96"/>' +
        '<stop offset=".32" stop-color="' + tc + '" stop-opacity=".66"/>' +
        '<stop offset=".68" stop-color="' + tc + '" stop-opacity=".2"/>' +
        '<stop offset="1" stop-color="' + tc + '" stop-opacity="0"/>' +
        '</radialGradient>';
    });
    s += '</defs>';
    s += '<rect class="fbase" x="' + bx[0] + '" y="' + bx[1] + '" width="' + bx[2] + '" height="' + bx[3] + '"/>';
    plan.rooms.forEach(function (r) {
      var pid = st.rooms[r.id], p = pid && MAP[pid];
      var lit = !!(p && night);
      var ph = !!(p && realPic(p));
      s += '<g class="rm' + (p ? ' has' : '') + (ph ? ' ph' : '') + '"' + (opts.interactive ? ' data-act="planroom" data-room="' + r.id + '"' : '') + '>';
      s += '<rect class="fr' + (r.tile ? ' tile' : '') + '" x="' + (r.x + 0.9) + '" y="' + (r.y + 0.9) + '" width="' +
        (r.w - 1.8) + '" height="' + (r.h - 1.8) + '" rx="1"/>';
      s += '<rect class="fx" x="' + (r.x + 0.9) + '" y="' + (r.y + 0.9) + '" width="' + (r.w - 1.8) + '" height="' +
        (r.h - 1.8) + '" rx="1" fill="url(#' + (r.tile ? 'ptile' : 'pwood') + ')"/>';
      if (lit && !ph) {
        s += '<rect class="fgl" x="' + (r.x + 0.9) + '" y="' + (r.y + 0.9) + '" width="' + (r.w - 1.8) + '" height="' +
          (r.h - 1.8) + '" fill="url(#g_' + plan.id + '_' + r.id + ')" opacity="' + ((r.dim || 1) * 0.95).toFixed(2) + '"/>';
      }
      if (p) {
        var ix = r.x + 0.9, iy = r.y + 0.9, iw = r.w - 1.8, ih = r.h - 1.8;
        var irx = Math.min(1.6, Math.max(0.8, ih * 0.16));
        if (ph) {
          /* 选了灯就把实拍铺满整间房：中间一小块白卡太像图标，铺满才像真的配了这盏灯 */
          var cid = 'rc_' + plan.id + '_' + r.id;
          s += '<clipPath id="' + cid + '"><rect x="' + ix + '" y="' + iy + '" width="' + iw + '" height="' + ih +
            '" rx="' + irx + '"/></clipPath>';
          s += '<image clip-path="url(#' + cid + ')" href="' + th(p.thumb) + '" x="' + ix + '" y="' + iy +
            '" width="' + iw + '" height="' + ih + '" preserveAspectRatio="xMidYMid slice"/>';
          if (lit) {
            s += '<rect class="fgl" x="' + ix + '" y="' + iy + '" width="' + iw + '" height="' + ih +
              '" fill="url(#g_' + plan.id + '_' + r.id + ')" opacity="' + ((r.dim || 1) * 0.34).toFixed(2) + '"/>';
          }
          s += '<rect x="' + ix + '" y="' + iy + '" width="' + iw + '" height="' + ih + '" fill="url(#scrim)"/>';
          s += '<rect class="frs" x="' + ix + '" y="' + iy + '" width="' + iw + '" height="' + ih + '" rx="' + irx + '"/>';
        } else {
          var cx = r.x + r.w / 2, cy = r.y + r.h / 2 - (r.h > 30 ? 1.4 : 0.4);
          var sz = Math.min(12.5, r.w * 0.4, r.h * 0.4);
          s += '<rect class="lcard" x="' + (cx - sz / 2) + '" y="' + (cy - sz / 2) + '" width="' + sz + '" height="' +
            sz + '" rx="' + (sz * 0.22) + '" filter="url(#fsh)"/>';
          s += '<text class="lchk" x="' + cx + '" y="' + (cy + sz * 0.16) + '" text-anchor="middle" font-size="' + (sz * 0.44) + '">✓</text>';
        }
      } else {
        var mx = r.h < 16 ? (r.x + r.w - 9) : (r.x + r.w / 2), my = r.y + r.h / 2;
        var rr = Math.min(6.5, r.w * 0.2, r.h * 0.2);
        s += '<circle class="addc" cx="' + mx + '" cy="' + my + '" r="' + rr + '"/>';
        s += '<text class="addp" x="' + mx + '" y="' + (my + rr * 0.34) + '" text-anchor="middle">＋</text>';
      }
      s += '<text class="rn" x="' + (r.x + 3.2) + '" y="' + (r.y + r.h - 3) + '">' + esc(r.name) +
        (r.w < 26 ? '' : '<tspan class="ra" dx="1.6">' + r.area + '㎡</tspan>') + '</text>';
      s += '</g>';
    });
    return s + '</svg>';
  }

  function viewEffect() {
    setTab('effect');
    var html = brandbar();
    html += '<div class="eff-hero"><b>整屋配灯 · 先看效果再询价</b>' +
      '<p>挑一个户型，点房间选灯，开灯后这间屋子亮成什么样，直接看。</p>' +
      '<div class="eff-steps"><span><i>1</i>选户型</span><span><i>2</i>点房间配灯</span><span><i>3</i>看夜间光效</span></div></div>';
    html += '<div class="sec-title"><h3>选户型</h3><span class="cnt">点进去配灯</span></div><div class="plancards">';
    PLANS.forEach(function (pl) {
      var st = planState(pl.id), n = 0;
      pl.rooms.forEach(function (r) { if (st.rooms[r.id] && MAP[st.rooms[r.id]]) n++; });
      html += '<a class="plancard" href="#/effect/' + pl.id + '">' +
        '<div class="mini">' + fpSVG(pl, { night: false }) + '</div>' +
        '<div class="pmeta"><b>' + esc(pl.name) + '</b>' +
        '<span>约 ' + pl.area + '㎡ · ' + pl.rooms.length + ' 个空间</span>' +
        '<span>' + esc(pl.tag) + '</span>' +
        '<em class="' + (n ? 'on' : '') + '">' + (n ? '已配 ' + n + '/' + pl.rooms.length + ' 间' : '还没配灯') + '</em>' +
        '<i>进去配灯 ›</i></div></a>';
    });
    html += '</div>';
    html += '<div class="eff-tip">配好的方案存在这台手机上，下次进来还在。价格是图册指导价，实际以门店开单为准。</div>';
    app.innerHTML = html;
  }

  function viewPlan(id) {
    var plan = planOf(id);
    if (!plan) { location.hash = '#/effect'; return; }
    setTab('effect');
    CURPLAN = plan.id;
    var st = planState(plan.id);
    var n = 0, total = 0, qn = 0;
    plan.rooms.forEach(function (r) {
      var p = st.rooms[r.id] && MAP[st.rooms[r.id]];
      if (!p) return;
      n++;
      if (p.price != null) total += p.price; else qn++;
    });
    var html = hd(plan.name + ' · 配灯', '约 ' + plan.area + '㎡ · ' + plan.rooms.length + ' 个空间', true);
    html += '<div class="pctl">' +
      '<div class="seg2"><button class="' + (st.night ? '' : 'on') + '" data-act="planmode" data-v="0">白天</button>' +
      '<button class="' + (st.night ? 'on' : '') + '" data-act="planmode" data-v="1">夜晚</button></div>' +
      '<div class="seg3">' + ['暖光', '中性', '白光'].map(function (t, i) {
        return '<button class="' + (st.temp === i ? 'on' : '') + '" data-act="plantemp" data-v="' + i + '">' + t + '</button>';
      }).join('') + '</div></div>';
    html += '<div class="fpwrap">' + fpSVG(plan, { interactive: true }) +
      '<span class="fphint">' + (st.night ? '夜间光效示意 · 点任何一间挑灯' : '白天模式 · 点任何一间挑灯') + '</span></div>';
    html += '<button class="genbtn' + (n ? ' on' : '') + '" data-act="gen3d">' +
      '<i>◈</i><span><b>生成实景效果</b><em>' +
      (n ? '把配好的 ' + n + ' 盏灯装进真实房间，选房间进去看开灯后的样子'
         : '先配灯，再看每间屋子开灯后的样子') +
      '</em></span><u>生成 ›</u></button>';
    html += '<div class="planlist">';
    plan.rooms.forEach(function (r) {
      var p = st.rooms[r.id] && MAP[st.rooms[r.id]];
      html += '<button class="prow" data-act="planroom" data-room="' + r.id + '">' +
        '<b>' + esc(r.name) + '</b>' +
        (p && realPic(p) ? '<img src="' + th(p.thumb) + '" alt="">' : '<i class="padd">＋</i>') +
        '<span class="pn">' + (p ? esc(p.name) : '还没配灯 · 点这里选') + '</span>' +
        '<span class="pp">' + (p ? priceTxt(p) : '') + '</span></button>';
    });
    html += '</div>';
    html += '<div class="plansum">已配 <b>' + n + '</b>/' + plan.rooms.length + ' 间 · 指导价合计 <b>¥' + fmt(total) + '</b>' +
      (qn ? ' · ' + qn + ' 间需询价' : '') + '</div>';
    html += '<div class="plansp"></div><div class="dock2"><div class="inner">' +
      '<button class="btn ghost" data-act="planclear">清空</button>' +
      '<button class="btn mid" data-act="planauto">一键配齐</button>' +
      '<button class="btn main" data-act="plancart"' + (n ? '' : ' disabled') + '>加入询价车(' + n + ')</button>' +
      '</div></div>';
    app.innerHTML = html;
    /* 在户型这一页就把房间照片按顺序偷偷拉好，点「生成实景效果」进房间时就不用现等 */
    phWarm(!!st.night);
    if (window._wantRoom) {
      var wr = window._wantRoom; window._wantRoom = '';
      openRoom(plan.id, wr);
    }
  }

  /* ---------- 生成 3D 效果：把配好的灯装进真实的房间 ---------- */
  function genPick(plan, rid) {
    var st = planState(plan.id), r = rid ? roomOf(plan, rid) : null;
    if (r) return r;
    for (var i = 0; i < plan.rooms.length; i++) {
      if (st.rooms[plan.rooms[i].id] && MAP[st.rooms[plan.rooms[i].id]]) return plan.rooms[i];
    }
    return plan.rooms[0];
  }
  function viewGen(planId, rid) {
    var plan = planOf(planId);
    if (!plan) { location.hash = '#/effect'; return; }
    setTab('effect');
    CURPLAN = plan.id;
    var st = planState(plan.id);
    var r = genPick(plan, rid);
    GEN.plan = plan.id; GEN.room = r.id;
    var p = st.rooms[r.id] && MAP[st.rooms[r.id]];
    var idx = plan.rooms.indexOf(r);
    var html = hd(plan.name + ' · 实景效果', plan.rooms.length + ' 间', true);
    html += '<div class="genchips">';
    plan.rooms.forEach(function (rr) {
      var has = !!(st.rooms[rr.id] && MAP[st.rooms[rr.id]]);
      html += '<button class="gchip' + (rr.id === r.id ? ' on' : '') + (has ? ' has' : '') +
        '" data-act="genroom" data-room="' + rr.id + '"><i>' + (has ? '✓' : '·') + '</i>' + esc(rr.name) + '</button>';
    });
    html += '</div>';
    html += '<div class="gwrap" id="gwrap" data-on="1" data-t="' + (st.temp || 0) + '">' +
      '<div class="rph' + (p ? '' : ' bare') + '" id="gen3d">' +
      '<span class="gtag">' + esc(r.name) + ' · ' + r.area + '㎡' + (p ? '' : ' · 空房') + '</span>' +
      '<button class="garrow l" data-act="genprev"' + (idx > 0 ? '' : ' disabled') + ' aria-label="上一间">‹</button>' +
      '<button class="garrow r" data-act="gennext"' + (idx < plan.rooms.length - 1 ? '' : ' disabled') + ' aria-label="下一间">›</button>' +
      '</div>';
    if (p) {
      html += '<div class="gctl"><button class="gsw on" data-act="genlight" aria-label="开关">关灯</button>' +
        '<div class="seg3 gseg">' + ['暖光', '中性', '白光'].map(function (t, i) {
          return '<button class="' + ((st.temp || 0) === i ? 'on' : '') + '" data-act="gentemp" data-v="' + i + '">' + t + '</button>';
        }).join('') + '</div></div>';
      html += '<div class="gfoot"><img src="' + th(p.thumb) + '" alt="">' +
        '<div><b>' + esc(p.name) + '</b><span>' + esc(r.name) + ' · ' + priceTxt(p) + '</span></div>' +
        '<a href="#/effect/' + plan.id + '">改配 ›</a></div>';
    } else {
      html += '<div class="gnone"><b>这间还没配灯</b><span>先给它选一盏，再回来看开灯后的样子。</span>' +
        '<button class="btn main" data-act="genpickthis">去配这间</button></div>';
    }
    html += '<div class="gtip">房间是实拍效果图：尺寸、地面、陈设按这间房的常见做法摆，灯具按吊装位置合成上去；' +
      '实际光效和尺寸以实物为准。</div></div>';
    app.innerHTML = html;
    startGenPhoto(r, p, st);
  }
  /* ==================================================================
     实拍房间：AI 生成的房间照片打底，把选中的灯按吊装位置叠上去。
     之前这里用 three.js 现搭房间，客户说「像游戏里的房间」，
     照片观感更接近售楼处实拍；照片加载失败再退回 3D。
     锚点 = [灯具中心 x, 中心 y, 灯具宽度]，都是占画幅的比例；null 表示
     这张照片画面里没有能挂灯的天花，只叠光晕不放灯具。
     ================================================================== */
  var PHTYPE = { living: 1, bedroom: 1, kid: 1, kitchen: 1, bath: 1, dining: 1, hall: 1, study: 1, balcony: 1 };
  /* 吊装位置是量出来的：每张夜景图里原灯的中心和宽度，按图幅比例记 */
  var PHANCH = {
    living:  { day: [0.490, 0.190, 0.32], night: [0.505, 0.170, 0.215] },
    bedroom: { day: [0.500, 0.130, 0.20], night: [0.481, 0.112, 0.20] },
    kid:     { day: [0.500, 0.130, 0.20], night: [0.505, 0.150, 0.225] },
    kitchen: { day: [0.470, 0.120, 0.16], night: [0.478, 0.105, 0.16] },
    bath:    { day: [0.520, 0.090, 0.15], night: [0.458, 0.132, 0.18] },
    dining:  { day: [0.494, 0.222, 0.135], night: [0.494, 0.222, 0.135] },
    hall:    { day: [0.490, 0.068, 0.14], night: [0.490, 0.068, 0.14] },
    study:   { day: [0.480, 0.120, 0.16], night: [0.504, 0.117, 0.17] },
    balcony: { day: [0.515, 0.130, 0.16], night: [0.515, 0.125, 0.16] }
  };
  /* 落地灯 / 台灯 / 壁灯的落点：按房间类型给一个靠得住的位置；
     没有可靠位置的房间宁可不画灯（只留光），也不要把灯画到半空里 */
  var PHSPOT = {
    living:  { floor: [0.155, 0.875] },
    bedroom: { table: [0.945, 0.650], floor: [0.205, 0.882], wall: [0.795, 0.262] },
    kid:     { table: [0.900, 0.445], floor: [0.090, 0.882], wall: [0.560, 0.300] },
    study:   { table: [0.660, 0.625], floor: [0.115, 0.885], wall: [0.056, 0.428] },
    dining:  { table: [0.498, 0.698] }
  };
  /* 三档色温：光晕色 + 全画面染色（只画光晕时三档几乎看不出差别，
     客户说的就是这个问题：照片本身亮度高，一团低透明度的光盖不住底色，
     所以要像调白平衡一样给整幅画面压一层乘法色偏） */
  var TEMPRGB = [[255, 176, 86], [255, 226, 188], [200, 230, 255]];
  var TEMPMUL = [[255, 228, 194], [254, 249, 243], [194, 223, 255]];
  var TEMPA = [0.70, 0.26, 0.62];
  var PHV = 4;                       /* 照片版本号，换图时升一下冲缓存 */
  function phType(r) {
    if (!r) return 'living';
    if (r.t === 'bedroom' && /儿童/.test(r.name || '')) return 'kid';
    return PHTYPE[r.t] ? r.t : 'living';
  }
  function phURL(t, night) { return 'img/rooms/' + t + '-' + (night ? 'night' : 'day') + '.jpg?v=' + PHV; }
  /* 加载过的房间照片留在内存里（留最近 8 张）：客户来回翻房间、来回切白天夜晚，
     不必每次都重新等网络。手机上反复重下 40KB 的图，就是「调取房间很卡」的来源 */
  var PHCACHE = {}, PHCKEY = [];
  function phKeep(src, im) {
    if (!PHCACHE[src]) PHCKEY.push(src);
    PHCACHE[src] = im;
    while (PHCKEY.length > 8) { var k = PHCKEY.shift(); if (k !== src) delete PHCACHE[k]; }
  }
  function phLoad(src, ms) {
    var hit = PHCACHE[src];
    if (hit && hit.naturalWidth) return Promise.resolve(hit);
    return new Promise(function (res, rej) {
      var done = false, im = new Image();
      var to = setTimeout(function () {
        if (done) return; done = true; rej(new Error('timeout'));
      }, ms || 12000);
      im.onload = function () { if (done) return; done = true; clearTimeout(to); phKeep(src, im); res(im); };
      im.onerror = function () { if (done) return; done = true; clearTimeout(to); rej(new Error('load')); };
      im.src = src;
    });
  }
  /* ============ 灯具画法 ============
     客户的原话是「效果里面的灯都是一个样式，没办法根据不同的商品进行显示」。
     房间照片里的天花灯是照片自带的，不动它就会被当成「所有灯都长一样」。
     这里按商品的品类在照片上画出这盏灯：吸顶灯/吊灯/风扇灯/筒射灯/
     灯带/壁灯/落地灯/台灯，宽窄按规格（300、380、500…）缩放。 */
  var K_PEND = /吊灯|餐吊|圈形吊|楼梯长吊/;
  var K_FAN = /风扇/;
  var K_CRYS = /水晶/;
  var K_SPOT = /筒射|射灯|筒灯|埋地/;
  var K_STRIP = /灯带|线条灯/;
  var K_WALL = /壁灯|柱头灯/;
  var K_FLOOR = /落地灯/;
  var K_TABLE = /台灯/;
  function phE(ctx, x, y, rx, ry, fill) {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.6, rx), Math.max(0.6, ry), 0, 0, 6.2832);
    ctx.fillStyle = fill; ctx.fill();
  }
  function phRR(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function phGlow(ctx, x, y, r, rgb, al) {
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(' + rgb.join(',') + ',' + al + ')');
    g.addColorStop(0.30, 'rgba(' + rgb.join(',') + ',' + (al * 0.62).toFixed(3) + ')');
    g.addColorStop(0.62, 'rgba(' + rgb.join(',') + ',' + (al * 0.22).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(' + rgb.join(',') + ',0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  /* 吸顶灯：圆/方两种轮廓。画成贴在天花上的扁灯盘，不是悬着的碟子 */
  function phDisc(ctx, x, y, w, square) {
    var ry = w * 0.135;
    if (square) {
      var h = w * 0.62, r = w * 0.06;
      phE(ctx, x, y + ry * 0.42, w * 0.50, ry * 1.10, 'rgba(28,22,14,.14)');
      ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.46);
      phRR(ctx, -w * 0.50, -h * 0.50, w, h, r); ctx.fillStyle = '#ece3d2'; ctx.fill();
      var gs = ctx.createLinearGradient(0, -h * 0.5, 0, h * 0.5);
      gs.addColorStop(0, '#ffffff');
      gs.addColorStop(0.55, '#fdf9f0');
      gs.addColorStop(1, '#e8dcc6');
      phRR(ctx, -w * 0.455, -h * 0.455, w * 0.91, h * 0.91, r * 0.8);
      ctx.fillStyle = gs; ctx.fill();
      phRR(ctx, -w * 0.30, -h * 0.30, w * 0.60, h * 0.60, r * 0.6);
      ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fill();
      ctx.restore();
      return;
    }
    phE(ctx, x, y + ry * 0.42, w * 0.50, ry * 1.10, 'rgba(28,22,14,.14)');
    phE(ctx, x, y, w * 0.50, ry, '#e9dfcd');
    var g = ctx.createLinearGradient(0, y - ry, 0, y + ry);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.60, '#fdf8ee');
    g.addColorStop(1, '#e6dac4');
    phE(ctx, x, y, w * 0.455, ry * 0.84, g);
    phE(ctx, x, y - ry * 0.14, w * 0.30, ry * 0.42, 'rgba(255,255,255,.90)');
    ctx.beginPath();
    ctx.ellipse(x, y, w * 0.455, ry * 0.84, 0, 0, 6.2832);
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = Math.max(0.8, w * 0.006);
    ctx.stroke();
  }
  function phCrystal(ctx, x, y, w) {
    phDisc(ctx, x, y, w, false);
    var n = 18, ry = w * 0.165;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * 6.2832;
      var px = x + Math.cos(a) * w * 0.44, py = y + Math.sin(a) * ry * 0.92;
      ctx.beginPath(); ctx.arc(px, py, Math.max(0.8, w * 0.014), 0, 6.2832);
      ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fill();
    }
  }
  /* 吊灯：底盘 + 吊线 + N 个灯头 */
  function phPend(ctx, x, y, w, heads) {
    var drop = w * 0.92;
    ctx.strokeStyle = 'rgba(64,56,46,.50)';
    ctx.lineWidth = Math.max(1, w * 0.012);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + drop - w * 0.06); ctx.stroke();
    phE(ctx, x, y, w * 0.09, w * 0.030, 'rgba(230,222,208,.96)');
    var n = Math.max(1, Math.min(9, heads || 1));
    var R = w * 0.30;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * 6.2832 - 1.5708;
      var hx = x + (n === 1 ? 0 : Math.cos(a) * R);
      var hy = y + drop + (n === 1 ? 0 : Math.sin(a) * R * 0.46);
      ctx.beginPath();
      ctx.moveTo(hx, hy - w * 0.115);
      ctx.lineTo(hx + w * 0.062, hy);
      ctx.lineTo(hx - w * 0.062, hy);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,252,244,.97)'; ctx.fill();
      var gg = ctx.createRadialGradient(hx, hy, 0, hx, hy, w * 0.19);
      gg.addColorStop(0, 'rgba(255,255,255,.96)');
      gg.addColorStop(1, 'rgba(255,238,206,0)');
      ctx.beginPath(); ctx.arc(hx, hy, w * 0.19, 0, 6.2832);
      ctx.fillStyle = gg; ctx.fill();
    }
    ctx.strokeStyle = 'rgba(64,56,46,.35)';
    ctx.lineWidth = Math.max(0.8, w * 0.008);
    for (var j = 0; j < n; j++) {
      var a2 = (j / n) * 6.2832 - 1.5708;
      ctx.beginPath();
      ctx.moveTo(x, y + drop - w * 0.06);
      ctx.lineTo(x + Math.cos(a2) * R, y + drop + Math.sin(a2) * R * 0.46);
      ctx.stroke();
    }
  }
  /* 餐厅那种吊在桌子上方的罩子灯：吊线从画面顶端垂下来，
     罩子罩住照片里原来的那盏灯（位置、大小都是照着照片量的） */
  function phShadePend(ctx, x, y, w, topY, rgb) {
    var hw = w * 0.50, hh = w * 0.46;
    ctx.strokeStyle = 'rgba(70,62,52,.45)';
    ctx.lineWidth = Math.max(1, w * 0.014);
    ctx.beginPath(); ctx.moveTo(x, topY); ctx.lineTo(x, y - hh * 0.72); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - hw, y + hh * 0.30);
    ctx.bezierCurveTo(x - hw * 0.92, y - hh * 0.62, x - hw * 0.46, y - hh * 0.98, x, y - hh * 0.98);
    ctx.bezierCurveTo(x + hw * 0.46, y - hh * 0.98, x + hw * 0.92, y - hh * 0.62, x + hw, y + hh * 0.30);
    ctx.closePath();
    var g = ctx.createLinearGradient(x - hw, 0, x + hw, 0);
    g.addColorStop(0, 'rgba(226,218,204,.98)');
    g.addColorStop(0.35, '#fffdf8');
    g.addColorStop(0.65, '#fffdf8');
    g.addColorStop(1, 'rgba(222,214,200,.98)');
    ctx.fillStyle = g; ctx.fill();
    /* 罩口那圈亮边 + 落到桌面的光 */
    phE(ctx, x, y + hh * 0.30, hw * 0.92, hh * 0.16, 'rgba(255,253,244,.98)');
    phGlow(ctx, x, y + hh * 0.55, w * 0.95, rgb, 0.22);
  }
  /* 风扇灯：扇叶 + 中间灯盘 */
  function phFan(ctx, x, y, w) {
    for (var i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(x, y); ctx.rotate(i * 2.0944);
      ctx.beginPath();
      ctx.ellipse(w * 0.34, 0, w * 0.34, w * 0.10, 0, 0, 6.2832);
      ctx.fillStyle = 'rgba(250,246,238,.55)'; ctx.fill();
      ctx.restore();
    }
    phDisc(ctx, x, y, w * 0.56, false);
  }
  /* 筒射灯：嵌在天花上的小圆 */
  function phSpotDraw(ctx, x, y, w) {
    var ry = w * 0.42;
    phE(ctx, x, y, w / 2, ry, 'rgba(226,218,204,.95)');
    var g = ctx.createRadialGradient(x, y, 0, x, y, w * 0.44);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.7, '#fff8ea');
    g.addColorStop(1, 'rgba(240,228,206,0)');
    phE(ctx, x, y, w * 0.42, ry * 0.82, g);
  }
  /* 灯带 / 线条灯：贴着天花的一条光 */
  function phStripDraw(ctx, x, y, w) {
    var g = ctx.createLinearGradient(0, y - w * 0.05, 0, y + w * 0.05);
    g.addColorStop(0, 'rgba(255,252,242,0)');
    g.addColorStop(0.5, 'rgba(255,252,242,.92)');
    g.addColorStop(1, 'rgba(255,252,242,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - w / 2, y - w * 0.05, w, w * 0.10);
    var g2 = ctx.createLinearGradient(0, y, 0, y + w * 0.5);
    g2.addColorStop(0, 'rgba(255,240,214,.55)');
    g2.addColorStop(1, 'rgba(255,240,214,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g2;
    ctx.fillRect(x - w / 2, y, w, w * 0.5);
    ctx.globalCompositeOperation = 'source-over';
  }
  /* 壁灯：墙面底座 + 向上的罩 */
  function phWallDraw(ctx, x, y, w, side) {
    var d = side || 1;
    phRR(ctx, x - w * 0.06, y - w * 0.20, w * 0.12, w * 0.40, w * 0.03);
    ctx.fillStyle = 'rgba(226,218,204,.95)'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y - w * 0.34);
    ctx.lineTo(x + d * w * 0.30, y - w * 0.42);
    ctx.lineTo(x + d * w * 0.30, y - w * 0.22);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,252,244,.95)'; ctx.fill();
    var g = ctx.createRadialGradient(x + d * w * 0.20, y - w * 0.34, 0, x + d * w * 0.20, y - w * 0.34, w * 0.34);
    g.addColorStop(0, 'rgba(255,255,255,.92)');
    g.addColorStop(1, 'rgba(255,236,200,0)');
    ctx.beginPath(); ctx.arc(x + d * w * 0.20, y - w * 0.34, w * 0.34, 0, 6.2832);
    ctx.fillStyle = g; ctx.fill();
  }
  /* 落地灯 / 台灯：底板 + 杆 + 罩（y 是落点） */
  function phStand(ctx, x, y, w, tall) {
    var h = tall ? w * 3.4 : w * 1.5;
    phE(ctx, x, y, w * 0.34, w * 0.085, 'rgba(52,44,36,.42)');
    ctx.strokeStyle = 'rgba(74,66,56,.75)';
    ctx.lineWidth = Math.max(1, w * (tall ? 0.030 : 0.045));
    ctx.beginPath(); ctx.moveTo(x, y - w * 0.02); ctx.lineTo(x, y - h); ctx.stroke();
    var tw = w * 0.62, th = w * 0.46;
    ctx.beginPath();
    ctx.moveTo(x - tw * 0.34, y - h - th);
    ctx.lineTo(x + tw * 0.34, y - h - th);
    ctx.lineTo(x + tw * 0.50, y - h);
    ctx.lineTo(x - tw * 0.50, y - h);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,252,242,.96)'; ctx.fill();
    var g = ctx.createRadialGradient(x, y - h, 0, x, y - h, tw * 0.85);
    g.addColorStop(0, 'rgba(255,255,255,.95)');
    g.addColorStop(1, 'rgba(255,238,204,0)');
    ctx.beginPath(); ctx.arc(x, y - h, tw * 0.85, 0, 6.2832);
    ctx.fillStyle = g; ctx.fill();
  }
  /* 这盏灯装在哪、多大 */
  function phPlace(r, p) {
    var t = phType(r), kind = (p && p.kind) || '', sn = p ? specNums(p) : {};
    var k = sn.w ? Math.max(0.70, Math.min(1.35, sn.w / 0.45)) : 1;
    var sp = PHSPOT[t] || {};
    if (K_WALL.test(kind)) return sp.wall ? { x: sp.wall[0], y: sp.wall[1], w: 0.105 * k, mode: 'wall' } : null;
    if (K_FLOOR.test(kind)) return sp.floor ? { x: sp.floor[0], y: sp.floor[1], w: 0.062 * k, mode: 'floor' } : null;
    if (K_TABLE.test(kind)) return sp.table ? { x: sp.table[0], y: sp.table[1], w: 0.048 * k, mode: 'table' } : null;
    var a = (PHANCH[t] || {})[PHPLACE.night ? 'night' : 'day'];
    if (!a) return null;
    return { x: a[0], y: a[1], w: a[2] * k, mode: 'ceil' };
  }
  var PHPLACE = { night: 1 };
  function phDrawLamp(ctx, p, r, rc, night, rgb) {
    if (!p) return;
    PHPLACE.night = night ? 1 : 0;
    var q = phPlace(r, p);
    if (!q) return;
    /* 锚点是「照片上的比例」，照片被封面裁过，所以按实际绘制矩形换算 */
    var x = rc.x + q.x * rc.w, y = rc.y + q.y * rc.h, w = q.w * rc.w;
    var kind = p.kind || '';
    if (q.mode === 'ceil' || q.mode === 'wall' || q.mode === 'floor' || q.mode === 'table') {
      if (q.mode === 'ceil') phGlow(ctx, x, y, w * (night ? 1.9 : 1.5), rgb, night ? 0.34 : 0.20);
      else phGlow(ctx, x, y - w * 1.2, w * 1.7, rgb, night ? 0.26 : 0.16);
    }
    if (/[?&]phdbg=1/.test(location.search)) {
      ctx.strokeStyle = '#ff0033'; ctx.lineWidth = Math.max(1.5, w * 0.02);
      ctx.beginPath(); ctx.arc(x, y, w * 0.5, 0, 6.2832); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - w * 0.6, y); ctx.lineTo(x + w * 0.6, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, y - w * 0.4); ctx.lineTo(x, y + w * 0.4); ctx.stroke();
    }
    if (K_STRIP.test(kind)) { phStripDraw(ctx, x, y, Math.min(rc.w * 0.62, w * 2.2)); return; }
    if (K_FLOOR.test(kind)) { phStand(ctx, x, y, w, true); return; }
    if (K_TABLE.test(kind)) { phStand(ctx, x, y, w, false); return; }
    if (K_WALL.test(kind)) { phWallDraw(ctx, x, y, w, 1); return; }
    if (K_SPOT.test(kind)) { phSpotDraw(ctx, x, y, Math.max(w, rc.w * 0.07)); return; }
    if (K_FAN.test(kind)) { phFan(ctx, x, y, w); return; }
    if (K_PEND.test(kind)) {
      /* 餐厅照片里本来就有一盏吊在桌上方的罩子灯，我们照它的位置和大小画，正好盖住 */
      if (phType(r) === 'dining') { phShadePend(ctx, x, y, w, rc.y, rgb); return; }
      phPend(ctx, x, y, w, (specNums(p).heads) || 1); return;
    }
    if (K_CRYS.test(kind)) { phCrystal(ctx, x, y, w); return; }
    phDisc(ctx, x, y, w, /方|长条/.test(kind + (p.name || '')));
  }
  /* 柔性椭圆遮罩：产品图是白底的，直接贴会是一块白方块；
     羽化之后融进白天花板，看不出接缝 */
  function phFeather(ctx, im, cx, cy, w) {
    var h = w * (im.height / im.width);
    var oc = document.createElement('canvas');
    oc.width = Math.max(4, Math.round(w * 1.24));
    oc.height = Math.max(4, Math.round(h * 1.24));
    var g = oc.getContext('2d');
    g.drawImage(im, (oc.width - w) / 2, (oc.height - h) / 2, w, h);
    g.globalCompositeOperation = 'destination-in';
    var mx = Math.max(oc.width, oc.height) / 2;
    var rg = g.createRadialGradient(oc.width / 2, oc.height / 2, mx * 0.46, oc.width / 2, oc.height / 2, mx);
    rg.addColorStop(0, 'rgba(0,0,0,1)');
    rg.addColorStop(0.66, 'rgba(0,0,0,.96)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg; g.fillRect(0, 0, oc.width, oc.height);
    ctx.drawImage(oc, cx - oc.width / 2, cy - oc.height / 2);
  }
  /* 角标小图：产品图本身是「灯装在房间里」的实拍照，直接贴到天花板上
     会像墙上开了个窗；改成右上角一枚圆角小卡，标明这间配的是哪盏灯 */
  function phSticker(ctx, im, x, y, w, dpr) {
    var h = Math.min(w * (im.height / im.width), w * 0.86);
    var r = Math.round(9 * dpr);
    function rr() {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 8 * dpr; ctx.shadowOffsetY = 2 * dpr;
    rr(); ctx.fillStyle = 'rgba(255,255,255,.94)'; ctx.fill();
    ctx.restore();
    ctx.save(); rr(); ctx.clip();
    ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w, h);
    var pad = 4 * dpr;
    var iw = w - pad * 2, ih = h - pad * 2;
    var s = Math.min(iw / im.width, ih / im.height);
    ctx.drawImage(im, x + (w - im.width * s) / 2, y + (h - im.height * s) / 2, im.width * s, im.height * s);
    ctx.restore();
  }
  function phRender(host, st) {
    var cv = host.querySelector('canvas'), ctx = cv && cv.getContext('2d');
    if (!ctx) return;
    var o = host._ph; if (!o) return;
    var W = cv.width, H = cv.height, dpr = o.dpr;
    ctx.clearRect(0, 0, W, H);
    var rc = { x: 0, y: 0, w: W, h: H };      /* 照片实际画在画布上的矩形 */
    if (o.photo) {                            /* 照片按封面方式铺满 */
      var iw = o.photo.width, ih = o.photo.height;
      var s = Math.max(W / iw, H / ih), dw = iw * s, dh = ih * s;
      rc = { x: (W - dw) / 2, y: (H - dh) / 2, w: dw, h: dh };
      ctx.drawImage(o.photo, rc.x, rc.y, dw, dh);
    }
    var night = o.night, on = o.on, rgb = TEMPRGB[o.temp] || TEMPRGB[0];
    /* 关灯：照片压暗去色，模拟屋里没开灯的样子 */
    if (!on) {
      ctx.fillStyle = 'rgba(14,18,26,.52)'; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = 'rgba(128,128,128,.45)'; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (on) {                                  /* 灯亮：先给整幅画面压一层色温 */
      var mul = TEMPMUL[o.temp] || TEMPMUL[0];
      var ma = (TEMPA[o.temp] == null ? TEMPA[0] : TEMPA[o.temp]) + (night ? 0.08 : 0);
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgba(' + mul.join(',') + ',' + Math.min(0.9, ma).toFixed(2) + ')';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      /* 再把客户选的那盏灯画到它该在的位置上（吊灯吊下来、壁灯挂墙上、
         落地灯落地），灯本身跟着商品变，不再是一团光 */
      PHPLACE.night = night ? 1 : 0;
      if (o.prod && phPlace(o.r, o.prod)) {
        phDrawLamp(ctx, o.prod, o.r, rc, night, rgb);
      } else {                                /* 没有可靠位置：只在顶部铺一层柔光 */
        var tg = ctx.createLinearGradient(0, 0, 0, H * 0.40);
        tg.addColorStop(0, 'rgba(' + rgb.join(',') + ',' + (night ? 0.18 : 0.11) + ')');
        tg.addColorStop(1, 'rgba(' + rgb.join(',') + ',0)');
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = tg; ctx.fillRect(0, 0, W, H * 0.40);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    /* 这间配的是哪盏灯：右上角一枚圆角小卡 */
    if (o.prodImg) {
      var sw = W * 0.19;
      phSticker(ctx, o.prodImg, W - sw - W * 0.028, H * 0.030, sw, dpr);
    }
  }
  function phSet(host, on, temp) {
    var o = host._ph; if (!o) return;
    o.on = on !== false; o.temp = temp || 0;
    phRender(host, o);
  }
  function startGenPhoto(r, p, st) {
    var host = document.getElementById('gen3d');
    if (!host) return;
    var night = st.night == null ? 1 : (st.night ? 1 : 0);
    var opt = { r: r, night: !!night, on: true, temp: st.temp || 0, dpr: Math.min(2, window.devicePixelRatio || 1) };
    var w = host.clientWidth || 380, h = host.clientHeight || 300;
    /* 只换画布，别把左右翻页按钮和房间标签一起冲掉 */
    host.querySelectorAll('canvas,.phwait').forEach(function (n) { n.parentNode.removeChild(n); });
    var cv = document.createElement('canvas');
    cv.width = Math.round(w * opt.dpr); cv.height = Math.round(h * opt.dpr);
    cv.style.width = '100%'; cv.style.height = '100%';
    host.appendChild(cv);
    var wt = document.createElement('span'); wt.className = 'phwait'; wt.textContent = '正在调取实拍房间…';
    host.appendChild(wt);
    /* 房间照片和灯款小图各自加载：灯款图挂了不能让整间房一起白屏 */
    var src1 = phURL(phType(r), !!night);
    var slow = setTimeout(function () {
      var n = host.querySelector('.phwait'); if (n) n.textContent = '网络有点慢，正在再试一次…';
    }, 5000);
    /* 第一张照片在国内 4G 上经常要好几秒，甚至第一次请求卡住：
       8 秒没下来就换缓存参数重要一次，再不行先用另一档（白天/夜晚）的照片顶上，
       绝不能一直停在「正在调取实拍房间」 */
    var photoJob = phLoad(src1, 8000)
      .catch(function () { return phLoad(src1 + '&r=2', 10000); })
      .catch(function () { return phLoad(phURL(phType(r), !night), 8000); });
    var prodJob = (p && realPic(p)) ? phLoad(th(p.thumb), 15000).catch(function () { return null; }) : Promise.resolve(null);
    /* 照片一到就先画出来：右上角那枚灯款小图晚到一会儿也没关系，
       以前两件事一起等，小图慢一点整间房就跟着一起转圈 */
    photoJob.then(function (im) {
      clearTimeout(slow);
      if (!document.body.contains(host)) return;
      opt.photo = im; opt.prod = p || null;
      host._ph = opt;
      var w1 = host.querySelector('.phwait'); if (w1) w1.parentNode.removeChild(w1);
      phRender(host, opt);
      window.HMJPhoto = window.HMJPhoto || {};
      window.HMJPhoto.setState = function (on, temp) { if (document.body.contains(host)) phSet(host, on, temp); };
      window.HMJPhoto.host = host;
      prodJob.then(function (pi) {
        if (!pi || host._ph !== opt) return;
        opt.prodImg = pi;
        phRender(host, opt);
      });
      phWarm(!!night, phType(r));
    }).catch(function () {
      clearTimeout(slow);
      /* 房间照片没下来：不要往 3D 兜（手机上会白屏），就在原位说明并给一次重试 */
      if (!document.body.contains(host)) return;
      var wt = host.querySelector('.phwait');
      if (!wt) return;
      wt.textContent = '房间照片没加载出来，点这里重试';
      wt.style.cursor = 'pointer';
      wt.onclick = function () { wt.onclick = null; startGenPhoto(r, p, st); };
    });
  }
  /* 一张照片下来之后，把同档（白天/夜晚）的其它房间先悄悄拉到本地：
     客户来回翻房间时就不用再等，避免每切一间都卡一次「正在调取」。
     关键是一张一张地拉——9 张一起发会把这间正要看的那张挤到队尾，反而更慢 */
  var PHWARM = {};
  function phWarm(night, firstType) {
    var key = night ? 'n' : 'd';
    if (PHWARM[key]) return;
    PHWARM[key] = 1;
    var types = Object.keys(PHTYPE);
    if (firstType && types.indexOf(firstType) > 0) {
      types.splice(types.indexOf(firstType), 1);
      types.unshift(firstType);
    }
    var i = 0;
    function step() {
      if (i >= types.length) return;
      var src = phURL(types[i++], !!night);
      if (PHCACHE[src]) { step(); return; }
      phLoad(src, 25000).then(step, step);
    }
    setTimeout(step, 1500);
  }

  function startGen3D(r, p, st) {
    var host = document.getElementById('gen3d');
    if (!host) return;
    if (!canWebGL()) {
      note3D(host, '这台设备／浏览器不支持 3D，先用平面示意看灯位；换台手机或电脑打开就是 3D', 'reg3d', r, p);
      return;
    }
    var opt = { room: r.t || 'living', rid: r.id || '', on: true, t: st.temp || 0 };
    if (p) {
      var sn = specNums(p);
      var o = threeDOpts(p, true, st.temp || 0, r.t);
      opt.kind = o.kind; opt.pos = o.pos; opt.strip = o.strip; opt.img = o.img; opt.w = sn.w; opt.h = sn.h;
    }
    var done = false;
    load3D(host, '正在生成 3D 房间…');
    var to = setTimeout(function () {
      if (done) return;
      note3D(host, '场景加载超时，先用平面示意看灯位，网好点「再试一次」', 'reg3d', r, p);
    }, 8000);
    function go() {
      if (!document.body.contains(host) || !window.HMJRoom) return;
      window.HMJRoom.mount(host, opt).then(function (h) {
        if (h && document.body.contains(host)) { done = true; clearTimeout(to); clear3DState(host); }
        else if (h) h.dispose();
      }).catch(function () {
        clearTimeout(to);
        note3D(host, '这台设备的显卡没跑起来，先用平面示意看灯位', 'reg3d', r, p);
      });
    }
    if (window.HMJRoom) { go(); return; }
    var s = document.createElement('script');
    s.src = 'js/room3d.js?v=28';
    s.onload = go;
    s.onerror = function () { clearTimeout(to); note3D(host, '3D 组件没加载下来，检查一下网络再点「再试一次」', 'reg3d', r, p); };
    document.head.appendChild(s);
  }
  function genStep(d) {
    var plan = planOf(GEN.plan); if (!plan) return;
    var i = -1;
    for (var k = 0; k < plan.rooms.length; k++) if (plan.rooms[k].id === GEN.room) i = k;
    var j = i + d;
    if (j < 0 || j >= plan.rooms.length) return;
    location.hash = '#/effect/' + plan.id + '/3d/' + plan.rooms[j].id;
  }

  /* 只重绘本页，不动滚动位置 */
  function refreshPlan() {
    if (!CURPLAN) return;
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    viewPlan(CURPLAN);
    window.scrollTo(0, y);
  }

  /* 这间房能装多大的灯（按规格宽度卡，宁可小一号也别装不下） */
  function roomCap(r) {
    if (/^(bath|kit|kitchen|hall)$/.test(r.t)) return 0.55;
    if (r.t === 'balcony') return 0.6;
    if (r.t === 'bedroom' || r.t === 'study') return 0.9;
    return 1.4;
  }
  /* 一键配齐：按房间尺寸挑灯，小房间只取便宜那一档；同型号只配一次 */
  function autoPick(r, used) {
    used = used || {};
    var ks = rkinds(r), cap = roomCap(r);
    var small = /^(bath|kit|kitchen|balcony|hall)$/.test(r.t);
    var lo = small ? 0 : 0.42;   /* 小房间从最便宜那款挑起，别一上来就配贵的 */
    function pickFrom(arr) {
      var byPrice = arr.slice().sort(function (a, b) { return (a.price == null ? 1e9 : a.price) - (b.price == null ? 1e9 : b.price); });
      var idx = Math.min(byPrice.length - 1, Math.floor(byPrice.length * lo));
      for (var j = 0; j < byPrice.length; j++) {
        var p = byPrice[(idx + j) % byPrice.length];
        if (used[p.id] || (p.model && used['m:' + p.model])) continue;
        return p.id;
      }
      return '';
    }
    for (var i = 0; i < ks.length; i++) {
      var all = prodsOfKinds([ks[i]]).filter(function (p) { return realPic(p); });
      if (!all.length) continue;
      /* 小房间（卫生间/厨房/阳台/过道）只上单头小灯：太宽的、多头的一律不配 */
      var fit = all.filter(function (p) {
        var s = specNums(p);
        if (s.w && s.w > cap) return false;
        if (small && s.heads > 1) return false;
        return true;
      });
      /* 没有规格的款（全库 40%）查不出尺寸和头数，小房间里先让位给有规格的 */
      if (small) {
        var sized = fit.filter(function (p) { return specNums(p).w > 0; });
        if (sized.length) fit = sized;
      }
      var id = pickFrom(fit.length ? fit : all.filter(function (p) { var s = specNums(p); return !s.w || s.w <= cap; }));
      if (id) return id;
    }
    var any = pickList(r);
    return any.length ? any[0].id : '';
  }

  /* ---------- 选灯面板（底部弹出） ---------- */
  function sheetEl() {
    var el = document.getElementById('psheet');
    if (!el) { el = document.createElement('div'); el.id = 'psheet'; document.body.appendChild(el); }
    return el;
  }
  function openRoom(planId, rid) {
    var plan = planOf(planId); if (!plan) return;
    var r = roomOf(plan, rid); if (!r) return;
    var ks = rkinds(r);
    if (!ks.length) { toast('这间房没有可配的灯具'); return; }
    window._sheet = { plan: planId, room: rid, kind: ks[0] };
    paintSheet();
  }
  function closeSheet() {
    var el = document.getElementById('psheet');
    if (el) { el.className = ''; el.innerHTML = ''; }
    window._sheet = null;
  }
  function paintSheet() {
    var sh = window._sheet; if (!sh) return;
    var plan = planOf(sh.plan), r = roomOf(plan, sh.room), st = planState(sh.plan);
    var ks = rkinds(r), cur = st.rooms[r.id] || '';
    var list = pickList(r, [sh.kind]).slice(0, 30);
    var el = sheetEl();
    el.className = 'on';
    el.innerHTML = '<div class="pmask" data-act="sheetclose"></div><div class="ppanel">' +
      '<div class="phead"><div><b>' + esc(r.name) + ' · 选灯</b>' +
      '<span>' + r.area + '㎡ · 已装：' + (cur && MAP[cur] ? esc(shortModel(MAP[cur])) : '还没有') + '</span></div>' +
      '<button class="px" data-act="sheetclose" aria-label="关闭">✕</button></div>' +
      '<div class="pchips">' + ks.map(function (k) {
        return '<button class="pchip' + (k === sh.kind ? ' on' : '') + '" data-act="plankind" data-v="' + esc(k) + '">' +
          esc(k) + '<em>' + ((KIND[k] || {}).prods || []).length + '</em></button>';
      }).join('') + '</div>' +
      '<div class="pgrid2">' + list.map(function (p) {
        /* 吸顶灯这类图册原图是一整间房，按卡片大小看灯只有一小块，几款放在一起几乎分不出；
           这里把画面放大到天花那块，让灯的边圈/材质看得见 */
        var zc = p.kind === '吸顶灯' ? ' zoom' : '';
        return '<button class="pitem' + (p.id === cur ? ' on' : '') + '" data-act="apply" data-pid="' + p.id + '">' +
          '<span class="imbox' + zc + '"><img src="' + th(p.thumb) + '" alt=""></span>' +
          '<b>' + esc(shortModel(p)) + '</b>' +
          (p.spec || p.desc ? '<span class="ps">' + esc(p.spec || p.desc) + '</span>' : '') +
          '<span class="pr">' + priceTxt(p) + '</span>' +
          (p.id === cur ? '<i class="ok">✓ 已选</i>' : '') + '</button>';
      }).join('') + '</div>' +
      '<div class="pfoot2">' +
      (cur ? '<button class="pclear" data-act="apply" data-pid="">这间先不装</button>' : '') +
      '<a class="pall" href="#/kind/' + encodeURIComponent(sh.kind) + '">看全部 ' + esc(sh.kind) + ' ›</a></div>' +
      '</div>';
  }

  /* ---------- 详情 ---------- */
  function viewDetail(id) {
    var p = prod(id);
    if (!p) { location.hash = '#/home'; return; }
    var z = secOf(p);
    var html = hd(p.name, z.groupName + ' · ' + z.name, true);
    html += noPic(p)
      ? '<div class="detail-img nopic"><b>' + esc(p.model || p.id) + '</b><span>实物图补拍中 · 现货在售，可按下方「看原页」核对</span></div>'
      : '<div class="detail-img"><img src="' + th(p.thumb) + '" alt="' + esc(p.name) + '"></div>';
    html += sceneHTML(p);
    html += '<div class="dt"><h1>' + esc(p.name) + '</h1>';
    html += '<div class="tagline"><i>品牌 ' + BRAND + '</i>' + (p.model == null ? '<i>按图款询价</i>' : (p.name.indexOf(p.model) < 0 ? '<i>型号 ' + esc(p.model) + '</i>' : '')) +
      '<i>' + esc(z.name || ('专区 ' + p.sec)) + '</i></div>';
    html += '<div class="price-line' + (p.price == null ? ' q' : '') + '">' + (p.price != null ? '¥' + fmt(p.price) : '价格面议 · 询价') + '</div>';
    if (p.desc) html += '<div class="kv"><b>描述</b><span>' + esc(p.desc) + '</span></div>';
    if (p.spec) html += '<div class="kv"><b>规格</b><span>' + esc(p.spec) + '</span></div>';
    html += '<div class="kv"><b>来源</b><span>图册 第 ' + p.page + ' 页 第 ' + p.cell + ' 款 · <a href="#/album/' + p.sec + '/' + p.page + '" style="color:#2f5f8f">看原页 ›</a></span></div>';
    html += '<div class="kv"><b>款号</b><span>' + esc(p.id) + '</span></div>';
    if (p.dup) html += '<div class="phnote">这个型号在图册里有多款（灯头数、尺寸或价格不同），报货时请带上款号 ' + esc(p.id) + '，以免发错。</div>';
    html += '<div class="foot">图片为图册原页裁出的产品图；型号、规格见上方，价格以门店开单为准。</div></div>';
    html += '<div class="dock"><div class="inner">' +
      '<button class="btn ghost" data-act="fav" data-id="' + p.id + '">' + (isFav(p.id) ? '♥ 已收藏' : '♡ 收藏') + '</button>' +
      '<button class="btn main" data-act="add" data-id="' + p.id + '">加入询价车</button></div></div>';
    app.innerHTML = html;
    startScene3D(p);
  }

  /* ---------- 搜索 ---------- */
  function viewSearch(q) {
    q = (q || '').trim();
    if (!q) { location.hash = '#/home'; return; }
    var lq = q.toLowerCase();
    var byId = [], idPart = [], exact = [], near = [], fuzzy = [];
    D.products.forEach(function (p) {
      var m = (p.model || '').toLowerCase(), i = (p.id || '').toLowerCase();
      /* 商家按款号找货：29-006-01 这种直接命中（先整号、再片段） */
      if (i && i === lq) byId.push(p);
      else if (m && m === lq) exact.push(p);
      else if (m && m.indexOf(lq) >= 0) near.push(p);
      else if (i && i.indexOf(lq) >= 0) idPart.push(p);
      else if (HAY[p.id].indexOf(lq) >= 0) fuzzy.push(p);
    });
    var all = byId.concat(exact, near, idPart, fuzzy);
    /* 专区名、品类名也搜（「网红爆款」这类词以前搜不到） */
    var zq = [], kq = [];
    Object.keys(SEC).forEach(function (id) {
      var z = SEC[id];
      if (z.count > 0 && (z.name || '').toLowerCase().indexOf(lq) >= 0) zq.push(z);
    });
    Object.keys(KIND).forEach(function (k) {
      if (k.indexOf('@big:') === 0) return;
      if (k.toLowerCase().indexOf(lq) >= 0 && (KIND[k].prods || []).length) kq.push(k);
    });
    var html = brandbar() + hd('搜索「' + q + '」', '商品 ' + all.length + ' 款' +
      (zq.length ? ' · 专区 ' + zq.length + ' 个' : '') + (kq.length ? ' · 品类 ' + kq.length + ' 个' : ''), true);
    if (!all.length && !zq.length && !kq.length) {
      html += '<div class="empty">没有匹配的商品<br><span style="font-size:12px">试试型号片段（晶韵、016-044）、品类名（吸顶灯、风扇灯）或专区名</span></div>';
      app.innerHTML = html; return;
    }
    if (kq.length) {
      html += '<div class="kchips" style="margin:2px 0 6px">' + kq.slice(0, 8).map(function (k) {
        return '<a class="kchip" href="#/kind/' + encodeURIComponent(k) + '">' + esc(k) + '<i>' + (KIND[k].prods || []).length + ' 款</i></a>';
      }).join('') + '</div>';
    }
    if (zq.length) {
      html += '<div class="zlist" style="margin-bottom:6px">' + zq.slice(0, 6).map(function (z) {
        return '<a class="row" href="#/sk/' + z.id + '"><div class="nm"><b>' + esc(z.name.replace(/^品牌-/, '')) + '</b>' +
          '<span>' + fmt(z.count) + ' 款 · 图册 ' + z.pages + ' 页</span></div><div class="go">›</div></a>';
      }).join('') + '</div>';
    }
    if (byId.length) html += '<div class="count">款号完全匹配 ' + byId.length + ' 款</div>';
    if (exact.length) html += '<div class="count">型号完全匹配 ' + exact.length + ' 款</div>';
    if (near.length) html += '<div class="count">型号包含「' + esc(q) + '」 ' + near.length + ' 款</div>';
    if (idPart.length) html += '<div class="count">款号包含「' + esc(q) + '」 ' + idPart.length + ' 款</div>';
    if (fuzzy.length) html += '<div class="count">名称/描述包含 ' + fuzzy.length + ' 款</div>';
    html += '<div class="grid2" id="grid">';
    all.slice(0, 60).forEach(function (p) { html += cardHTML(p); });
    html += '</div>';
    window._sr = all.slice(60);
    html += '<button class="more" id="morebtn"' + (window._sr.length ? '' : ' style="display:none"') + '>加载更多（还有 ' + window._sr.length + ' 款）</button>';
    app.innerHTML = html;
  }

  /* ---------- 收藏 ---------- */
  function viewFav() {
    setTab('fav');
    var list = S.favs.map(prod).filter(Boolean);
    var html = brandbar() + hd('收藏', list.length + ' 款', false);
    if (!list.length) html += '<div class="empty">还没有收藏<br><span style="font-size:12px">在商品卡片右上角点 ♡</span></div>';
    else {
      html += '<div class="grid2">';
      list.forEach(function (p) { html += cardHTML(p); });
      html += '</div>';
    }
    app.innerHTML = html;
  }

  /* ---------- 询价车（只提交询价，无支付） ---------- */
  function cartQty() { return S.cart.reduce(function (n, it) { return n + (it.qty || 0); }, 0); }
  function cartItems() { return S.cart.map(function (it) { return { it: it, p: prod(it.id) }; }).filter(function (x) { return x.p; }); }
  function cartTotal() { return cartItems().reduce(function (s, x) { if (x.it.checked === false) return s; return s + (x.p.price || 0) * x.it.qty; }, 0); }

  /* 询价单转成一段可以直接发微信给店员的文字 */
  function recText(rec) {
    var L = ['【花木匠·新派照明】询价单 ' + rec.no];
    var d = rec.at ? new Date(rec.at) : null;
    L.push('时间：' + ((d && !isNaN(d.getTime())) ? d.toLocaleString('zh-CN', { hour12: false }) : (rec.t || '')));
    if (rec.name) L.push('称呼：' + rec.name);
    L.push('电话：' + (rec.tel || ''));
    (rec.items || []).forEach(function (it, i) {
      var p2 = it.id ? prod(it.id) : null;
      L.push((i + 1) + '. ' + (it.title || (p2 && p2.name) || it.id || '已下架款') + '｜款号 ' + (it.id || '-') + (it.model ? '｜型号 ' + it.model : '') +
        (it.spec ? '｜' + it.spec : '') + ' × ' + it.qty + '｜' + (it.price != null ? '¥' + fmt(it.price) : '面议') +
        (it.note ? '｜备注：' + it.note : ''));
    });
    if (rec.total != null) L.push('合计（标价款）：¥' + fmt(rec.total) + '（面议款另报）');
    if (rec.memo) L.push('整单备注：' + rec.memo);
    return L.join('\n');
  }
  function copyText(txt, okMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast(okMsg); } catch (e) { toast('复制失败，请长按文字手动复制'); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { toast(okMsg); }, fallback);
    } else fallback();
  }
  function findRec(no) {
    var all = load('hmj_records', []);
    for (var i = 0; i < all.length; i++) if (all[i].no === no) return all[i];
    return null;
  }
  function viewCart(done, rec) {
    setTab('cart');
    if (done && rec) {
      toastEl.classList.remove('on');
      var rd = rec.at ? new Date(rec.at) : null;
      var rtime = (rd && !isNaN(rd.getTime())) ? rd.toLocaleString('zh-CN', { hour12: false }) : '';
      var ritems = (rec.items || []).map(function (it, i) {
        var p3 = it.id ? prod(it.id) : null;
        return '<li>' + esc(it.title || (p3 && p3.name) || it.id || '已下架款') +
          '<i>款号 ' + esc(it.id || '-') + (it.spec ? ' · ' + esc(it.spec) : '') + ' × ' + (it.qty || 1) + '</i></li>';
      }).join('');
      app.innerHTML = '<div class="donewrap"><div class="doneicon">✓</div><h2>询价单已提交</h2>' +
        '<div class="doneno">单号 <b>' + esc(rec.no) + '</b></div>' +
        '<div class="donemeta">' + (rtime ? esc(rtime) + ' · ' : '') + rec.count + ' 件 · 标价合计 ¥' + fmt(rec.total) + '（仅询价，不收款、不发货）</div>' +
        (ritems ? '<ul class="doneitems">' + ritems + '</ul>' : '') +
        '<div class="donecard"><b>接下来</b><span>把清单发微信给店员，报价按款号回给你；也可以直接去店里看样。</span></div>' +
        '<button class="btn main donebtn" data-act="copyrec" data-no="' + esc(rec.no) + '">复制清单 · 发微信报价</button>' +
        '<div class="doneacts"><button class="more" data-act="myinq">看我的询价</button><a class="more" href="#/home">继续逛</a></div></div>';
      return;
    }
    var list = cartItems();
    var html = hd('询价车', list.length + ' 款 · ' + cartQty() + ' 件', false);
    if (!list.length) {
      html += '<div class="empty">询价车是空的<br><span style="font-size:12px">在商品详情点「加入询价车」，价格面议的也能询</span></div>';
      html += storeHTML();
      html += recListHTML();
      app.innerHTML = html; return;
    }
    list.forEach(function (x) {
      var p = x.p, it = x.it;
      html += '<div class="cart-it"><div class="im' + (noPic(p) ? ' nopic' : '') + '">' +
        (noPic(p) ? '<span>补拍中</span>' : '<img loading="lazy" src="' + th(p.thumb) + '" alt="">') + '</div><div class="bd">' +
        '<div class="nm"><a href="#/p/' + p.id + '">' + esc(p.name) + '</a></div>' +
        '<div class="meta">' + (p.model && p.name.indexOf(p.model) < 0 ? '型号 ' + esc(p.model) + ' · ' : '') +
        '款号 ' + esc(p.id) + (p.spec ? ' · ' + esc(p.spec) : '') + '</div>' +
        '<div class="qty"><button data-act="minus" data-id="' + p.id + '">－</button><span>' + it.qty + '</span>' +
        '<button data-act="plus" data-id="' + p.id + '">＋</button></div>' +
        '<input class="note-in" data-note="' + p.id + '" value="' + esc(it.note || '') + '" maxlength="60" placeholder="备注：要三色调光 / 要 60cm…"></div>' +
        '<div class="pr">' + (p.price != null ? '¥' + fmt(p.price) : '询价') + '</div>' +
        '<button class="del" data-act="del" data-id="' + p.id + '" aria-label="删除">删除</button></div>';
    });
    html += '<div class="total"><span>合计（标价款）</span><b>¥' + fmt(cartTotal()) + '</b></div>';
    html += '<div class="count">价格面议的款不计入合计，门店报价后补；本页只提交询价，不收款、无支付入口。</div>';
    html += '<div class="search" style="height:44px;margin-bottom:8px"><input id="name" placeholder="称呼（选填）" style="font-size:14px"></div>';
    html += '<div class="search" style="height:44px;margin-bottom:8px"><input id="tel" inputmode="numeric" maxlength="11" placeholder="手机号（必填，用于报价回电）" style="font-size:14px"></div>';
    html += '<textarea id="memo" class="memo" maxlength="300" placeholder="整单备注（选填）：交期、安装地址、想要的色温或风格…"></textarea>';
    html += '<button class="more" data-act="submit" style="background:#1f3a5f;color:#fff">提交询价（' + cartQty() + ' 件）</button>';
    html += storeHTML();
    html += recListHTML();
    app.innerHTML = html;
  }
  function recListHTML() {
    var all = load('hmj_records', []);
    if (!all.length) return '';
    var html = '<div class="reclist" id="myinq"><div class="sec-title" style="margin-top:18px"><h3>我的询价</h3><span class="cnt">' + all.length + ' 条 · 存在本机</span></div>';
    all.slice().reverse().slice(0, 10).forEach(function (r) {
      var items = (r.items || []).filter(Boolean);
      var d = r.at ? new Date(r.at) : null;
      var when = (d && !isNaN(d.getTime())) ? d.toLocaleString('zh-CN', { hour12: false }) : esc(r.t || '');
      var cnt = r.count || items.reduce(function (a, it) { return a + (it.qty || 0); }, 0);
      html += '<div class="rec"><div class="rechd"><b>' + esc(r.no || '—') + '</b><span>' + when + '</span></div>' +
        '<div class="recmeta">' + cnt + ' 件' + (r.total != null ? ' · ¥' + fmt(r.total) : ' · 面议') + (r.memo ? ' · ' + esc(r.memo) : '') + '</div>' +
        '<div class="recitems">' + items.map(function (it) {
          var p2 = it.id ? prod(it.id) : null;
          var nm = it.title || (p2 && p2.name) || it.id || '已下架款';
          return esc(nm) + ' <i>×' + (it.qty || 1) + '</i>';
        }).join('、') + '</div>' +
        '<button class="btn ghost recbtn" data-act="copyrec" data-no="' + esc(r.no) + '">复制清单</button></div>';
    });
    html += '<div class="foot">询价记录存在这台手机上，换手机或清缓存就没了；重要报价请复制清单发微信留底。</div>';
    return html + '</div>';
  }

  function submitOrder() {
    var list = cartItems();
    if (!list.length) { toast('询价车是空的'); return; }
    var telEl = document.getElementById('tel'), nameEl = document.getElementById('name');
    var tel = (telEl && telEl.value || '').trim();
    if (!/^1\d{10}$/.test(tel)) { toast('手机号填 11 位'); return; }
    var total = cartTotal();
    var count = list.reduce(function (n, x) { return n + x.it.qty; }, 0);
    var memoEl = document.getElementById('memo');
    var rec = {
      no: orderNo(), name: ((nameEl && nameEl.value) || '').trim(), tel: tel, total: total, count: count,
      memo: ((memoEl && memoEl.value) || '').trim().slice(0, 300),
      items: list.map(function (x) {
        return { id: x.p.id, model: x.p.model || '', spec: x.p.spec || '', title: x.p.name, price: x.p.price, qty: x.it.qty, note: x.it.note || '' };
      }),
      at: Date.now(),
    };
    var all = load('hmj_records', []); all.push(rec); save('hmj_records', all);
    S.cart = S.cart.filter(function (it) { return it.checked === false; }); save('hmj_cart', S.cart); updateBadge();
    window.scrollTo(0, 0);
    viewCart(true, rec);
  }
  function orderNo() {
    var d = new Date();
    var ymd = '' + d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
    var seq = 1 + (load('hmj_seq', 0) % 999);
    save('hmj_seq', seq);
    return 'HM' + ymd + '-' + ('000' + seq).slice(-3);
  }
  function updateBadge() {
    var b = document.querySelector('#tabbar .badge');
    if (!b) return;
    var n = cartQty();
    b.style.display = n ? '' : 'none';
    b.textContent = n > 99 ? '99+' : n;
  }

  /* ---------- 事件 ---------- */
  function addCart(id, silent) {
    if (!prod(id)) return;
    var it = S.cart.filter(function (x) { return x.id === id; })[0];
    if (it) it.qty = Math.min(99, it.qty + 1);
    else S.cart.push({ id: id, qty: 1, checked: true, note: '' });
    save('hmj_cart', S.cart); updateBadge();
    if (!silent) toast('已加入询价车');
  }

  function onClick(e) {
    var el = e.target.closest('[data-act]');
    // 搜型号等表单里的按钮交给 submit
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act === 'back') { e.preventDefault(); history.length > 1 ? history.back() : (location.hash = '#/home'); return; }
    if (act === 'retryprod') { e.preventDefault(); render(); loadProducts(); return; }
    if (act === 'retryall') { e.preventDefault(); location.reload(); return; }
    if (act === 'try3d') { e.preventDefault(); if (window._try3d) startScene3D(window._try3d); return; }
    if (act === 'reg3d') { e.preventDefault(); viewGen(GEN.plan, GEN.room); return; }
    if (act === 'myinq') {
      /* 成功页的 hash 已经是 #/cart，改 hash 不会触发渲染，得手动重画并滚到记录 */
      e.preventDefault();
      render();
      var box = document.getElementById('myinq');
      if (box) {
        requestAnimationFrame(function () {
          var y = box.getBoundingClientRect().top + (window.pageYOffset || 0) - 8;
          window.scrollTo(0, Math.max(0, y));
        });
      } else toast('这单已存好，往下翻有「我的询价」');
      return;
    }
    if (act === 'copyrec') {
      e.preventDefault();
      var rc = findRec(el.getAttribute('data-no'));
      if (rc) copyText(recText(rc), '清单已复制，去微信粘贴发给店员');
      else toast('没找到这条询价');
      return;
    }
    if (act === 'fav') {
      e.preventDefault(); e.stopPropagation();
      var id = el.dataset.id, i = S.favs.indexOf(id);
      if (i >= 0) S.favs.splice(i, 1); else S.favs.push(id);
      save('hmj_favs', S.favs);
      var now = isFav(id);
      document.querySelectorAll('[data-act="fav"][data-id="' + id + '"]').forEach(function (b) {
        if (b.classList.contains('btn')) b.textContent = now ? '♥ 已收藏' : '♡ 收藏';
        else b.textContent = now ? '♥' : '♡';
      });
      toast(now ? '已收藏' : '已取消收藏');
      return;
    }
    if (act === 'add') { e.preventDefault(); addCart(el.dataset.id); return; }
    if (act === 'light' || act === 'temp') {
      e.preventDefault();
      var sc = document.getElementById('scene');
      if (!sc) return;
      if (act === 'light') {
        var on = sc.dataset.on === '1';
        sc.dataset.on = on ? '0' : '1';
        el.classList.toggle('on', !on);
        el.textContent = on ? '开灯' : '关灯';
      } else {
        sc.dataset.t = el.dataset.v;
        if (sc.dataset.on === '0') { sc.dataset.on = '1'; }
        var sw = sc.querySelector('.scsw');
        if (sw) { sw.classList.add('on'); sw.textContent = '关灯'; }
        sc.querySelectorAll('.sct').forEach(function (b) { b.classList.toggle('on', b === el); });
      }
      var room = sc.querySelector('.sc-room');
      if (room) { room.className = 'sc-room t' + sc.dataset.t + (sc.dataset.on === '1' ? ' lit' : ''); }
      if (window.HMJRoom) HMJRoom.setState(sc.dataset.on === '1', parseInt(sc.dataset.t, 10) || 0);
      return;
    }
    if (act === 'del') {
      S.cart = S.cart.filter(function (x) { return x.id !== el.dataset.id; });
      save('hmj_cart', S.cart); updateBadge(); viewCart(); return;
    }
    if (act === 'plus' || act === 'minus') {
      var it = S.cart.filter(function (x) { return x.id === el.dataset.id; })[0];
      if (!it) return;
      it.qty += act === 'plus' ? 1 : -1;
      if (it.qty > 99) it.qty = 99;
      if (it.qty <= 0) S.cart = S.cart.filter(function (x) { return x !== it; });
      save('hmj_cart', S.cart); updateBadge(); viewCart(); return;
    }
    if (act === 'submit') { submitOrder(); return; }
    /* —— 效果 · 户型配灯 —— */
    if (act === 'planroom') { openRoom(CURPLAN, el.getAttribute('data-room')); return; }
    if (act === 'gen3d') { if (CURPLAN) location.hash = '#/effect/' + CURPLAN + '/3d'; return; }
    if (act === 'genroom') { if (GEN.plan) location.hash = '#/effect/' + GEN.plan + '/3d/' + el.getAttribute('data-room'); return; }
    if (act === 'gennext') { genStep(1); return; }
    if (act === 'genprev') { genStep(-1); return; }
    if (act === 'genpickthis') {
      if (GEN.plan) { window._wantRoom = GEN.room; location.hash = '#/effect/' + GEN.plan; }
      return;
    }
    if (act === 'genlight') {
      var gw = document.getElementById('gwrap'); if (!gw) return;
      var gon = gw.getAttribute('data-on') !== '1';
      gw.setAttribute('data-on', gon ? '1' : '0');
      el.classList.toggle('on', gon);
      el.textContent = gon ? '关灯' : '开灯';
      if (window.HMJRoom) HMJRoom.setState(gon, parseInt(gw.getAttribute('data-t'), 10) || 0);
      if (window.HMJPhoto && HMJPhoto.setState) HMJPhoto.setState(gon, parseInt(gw.getAttribute('data-t'), 10) || 0);
      return;
    }
    if (act === 'gentemp') {
      var gw2 = document.getElementById('gwrap'); if (!gw2) return;
      var gt = parseInt(el.getAttribute('data-v'), 10) || 0;
      gw2.setAttribute('data-t', gt); gw2.setAttribute('data-on', '1');
      document.querySelectorAll('.gseg [data-act="gentemp"]').forEach(function (b) { b.classList.toggle('on', b === el); });
      var gsw = gw2.querySelector('.gsw'); if (gsw) { gsw.classList.add('on'); gsw.textContent = '关灯'; }
      planState(GEN.plan).temp = gt; savePlan();
      if (window.HMJRoom) HMJRoom.setState(true, gt);
      if (window.HMJPhoto && HMJPhoto.setState) HMJPhoto.setState(true, gt);
      return;
    }
    if (act === 'sheetclose') { closeSheet(); return; }
    if (act === 'plankind') { if (window._sheet) { window._sheet.kind = el.getAttribute('data-v'); paintSheet(); } return; }
    if (act === 'apply') {
      var sh = window._sheet; if (!sh) return;
      var pst = planState(sh.plan), apid = el.getAttribute('data-pid');
      if (apid) pst.rooms[sh.room] = apid; else delete pst.rooms[sh.room];
      savePlan(); closeSheet(); refreshPlan();
      toast(apid ? '装好了，看光效' : '这间先空着');
      return;
    }
    if (act === 'planmode') { planState(CURPLAN).night = el.getAttribute('data-v') === '1' ? 1 : 0; savePlan(); refreshPlan(); return; }
    if (act === 'plantemp') { planState(CURPLAN).temp = parseInt(el.getAttribute('data-v'), 10) || 0; savePlan(); refreshPlan(); return; }
    if (act === 'planauto') {
      var apl = planOf(CURPLAN), ast = planState(CURPLAN), added = 0, used = {};
      if (!apl) return;
      function mark(pid) {
        used[pid] = 1;
        var mp = MAP[pid];
        if (mp && mp.model) used['m:' + mp.model] = 1;
      }
      apl.rooms.forEach(function (r) { if (ast.rooms[r.id] && MAP[ast.rooms[r.id]]) mark(ast.rooms[r.id]); });
      apl.rooms.forEach(function (r) {
        if (ast.rooms[r.id] && MAP[ast.rooms[r.id]]) return;
        var pid2 = autoPick(r, used);
        if (pid2) { ast.rooms[r.id] = pid2; mark(pid2); added++; }
      });
      savePlan(); refreshPlan();
      toast(added ? '按常见做法配好 ' + added + ' 间，可逐间换' : '每一间都配好了');
      return;
    }
    if (act === 'planclear') {
      if (!confirm('清空这个户型的配灯？')) return;
      planState(CURPLAN).rooms = {}; savePlan(); refreshPlan(); toast('已清空');
      return;
    }
    if (act === 'plancart') {
      var cpl = planOf(CURPLAN), cst = planState(CURPLAN), kn = 0;
      if (!cpl) return;
      cpl.rooms.forEach(function (r) {
        var p = cst.rooms[r.id] && MAP[cst.rooms[r.id]];
        if (p) { addCart(p.id, true); kn++; }
      });
      updateBadge();
      toast('已把 ' + kn + ' 款灯放进询价车');
      location.hash = '#/cart';
      return;
    }
    if (act === 'ksort') {
      var v = el.dataset.v;
      if (!LK.kind || LK.sort === v) return;
      LK.sort = v; LK.shown = 0;
      document.querySelectorAll('[data-act="ksort"]').forEach(function (b) {
        b.classList.toggle('on', b.dataset.v === v);
      });
      var hint = document.getElementById('khint');
      if (hint) hint.textContent = v === 'price' ? '按价格从低到高；点开看型号、规格与图册原页' : '按图册顺序；点开看型号、规格与图册原页';
      var grid = document.getElementById('kgrid');
      if (grid) grid.innerHTML = '';
      var km = document.getElementById('kmore');
      if (km) km.style.display = '';
      moreKind();
      return;
    }
    if (act === 'tabalbum') { location.hash = '#/sec/' + el.dataset.id + '/album'; return; }
    if (act === 'tabprod2') { location.hash = '#/sec/' + el.dataset.id; return; }
    if (act === 'pgjump') {
      e.preventDefault();
      var pj = document.getElementById('pgjump'); if (pj) pj.blur();
      jumpAlbum();
      return;
    }
    if (act === 'pgprev' || act === 'pgnext') {
      var a = window._alb; if (!a) return;
      var j = a.i + (act === 'pgnext' ? 1 : -1);
      if (j >= 0 && j < a.pgs.length) location.hash = '#/album/' + a.sec + '/' + a.pgs[j].page;
      return;
    }
    if (act === 'zoomin') { Z.s = Math.min(4, +(Z.s + 0.5).toFixed(1)); if (Z.s === 1) { Z.x = 0; Z.y = 0; } applyZoom(); return; }
    if (act === 'zoomout') { Z.s = Math.max(1, +(Z.s - 0.5).toFixed(1)); if (Z.s === 1) { Z.x = 0; Z.y = 0; } applyZoom(); return; }
    if (act === 'zoomreset') { Z.s = 1; Z.x = 0; Z.y = 0; applyZoom(); return; }
    if (act === 'morebtn') { moreSearch(); return; }
  }
  function moreSearch() {
    var grid = document.getElementById('grid'); if (!grid || !window._sr) return;
    var buf = '';
    window._sr.slice(0, PAGE).forEach(function (p) { buf += cardHTML(p); });
    grid.insertAdjacentHTML('beforeend', buf);
    window._sr = window._sr.slice(PAGE);
    var btn = document.getElementById('morebtn');
    if (btn) { if (!window._sr.length) btn.style.display = 'none'; else btn.textContent = '加载更多（还有 ' + window._sr.length + ' 款）'; }
  }

  function onSubmit(e) {
    var f = e.target.closest && e.target.closest('[data-act="searchform"]');
    if (!f) return;
    e.preventDefault();
    var v = (f.querySelector('input') || {}).value || '';
    v = v.trim();
    if (v) location.hash = '#/search/' + encodeURIComponent(v);
  }

  /* 跳页：只在按「跳转」/回车/离开输入框时才走，边敲边跳会失焦（两位数根本敲不进去） */
  function jumpAlbum() {
    var el = document.getElementById('pgjump'), a = window._alb;
    if (!el || !a) return;
    var n = parseInt(el.value, 10);
    if (!n) { toast('先填要翻的页码'); return; }
    var pages = a.pgs.map(function (g) { return g.page; });
    var lo = pages[0], hi = pages[pages.length - 1];
    if (n < lo || n > hi) { toast('这个专区只有第 ' + lo + '–' + hi + ' 页'); return; }
    if (pages.indexOf(n) < 0) n = pages.reduce(function (best, x) { return Math.abs(x - n) < Math.abs(best - n) ? x : best; }, pages[0]);
    if (n === a.pgs[a.i].page) return;
    location.hash = '#/album/' + a.sec + '/' + n;
  }
  function onInput(e) {
    var el = e.target;
    if (el.matches && el.matches('#pgjump')) return;
    if (el.matches && el.matches('input[data-note]')) {
      var it = S.cart.filter(function (x) { return x.id === el.dataset.note; })[0];
      if (it) { it.note = el.value.slice(0, 200); save('hmj_cart', S.cart); }
    }
  }
  function onChange(e) {
    var el = e.target;
    if (el && el.id === 'pgjump') jumpAlbum();
  }

  // 加载更多按钮
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('#morebtn');
    if (!b) return;
    if (b.dataset.act === 'submit') return;
    if (location.hash.indexOf('#/sec/') === 0) more();
    else moreSearch();
  });

  // 点击 tabbar 时同步滚动
  window.addEventListener('hashchange', function () { updateBadge(); });
  /* 底栏点在「当前页」上（例如提交成功页再点「询价车」）时 hash 不变，浏览器不会重新渲染，这里手动重画 */
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('#tabbar a');
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (href === location.hash) { e.preventDefault(); render(); }
  });
})();
