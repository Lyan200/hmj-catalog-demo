/* 花木匠·新派照明 —— 全量现货图册 H5（9 一级分类 / 30 专区 / 3035 款 / 507 页图册）
 * 数据：data/catalog.json（一次 fetch，本地检索）
 * 交易：只到「提交询价」，无支付；询价车/收藏/询价记录存 localStorage（hmj_cart / hmj_favs / hmj_records / hmj_seq）
 * 2026-12-24 全量版：替换骨架 40 条演示数据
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
    '燃气灶': '25-005-01', '线条灯': '24-014-02', '地埋灯': '24-017-01', '灯带': '05-018-16',
    '晾衣架': '05-020-01', '浴霸': '03-002-01', '三防灯': '13-019-01', '户外柱头灯': '24-011-01',
    '空气净化灯': '27-001-01'
  };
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

  /* ---------- 启动 ---------- */
  fetch('data/catalog.json?v=' + IMGV).then(function (r) { return r.json(); }).then(function (d) {
    D = d;
    buildIndex();
    window.addEventListener('hashchange', render);
    document.addEventListener('click', onClick);
    document.addEventListener('submit', onSubmit);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    render();
    updateBadge();
  }).catch(function (e) {
    app.innerHTML = '<div class="empty">数据加载失败：' + esc(e.message) + '<br>请通过 http://127.0.0.1:8902/ 打开，不要直接双击 html。</div>';
  });

  function buildIndex() {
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
      var kkv = KIND[k], cid = KINDCOVER[k], cov = cid && MAP[cid] && realPic(MAP[cid]) ? MAP[cid].thumb : '';
      if (!cov) {
        for (var i = 0; i < kkv.prods.length; i++) {
          if (kkv.prods[i].price != null && realPic(kkv.prods[i])) { cov = kkv.prods[i].thumb; break; }
        }
      }
      kkv.cover = cov || firstPic(kkv.prods);
    });
    var kmap = {};
    (D.kinds || []).forEach(function (k) { kmap[k.name] = k.count; });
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
    /* 大类合成一份「全部商品」清单，供大类页的「看全部」用 */
    BIGLIST.forEach(function (bg) {
      var all = [];
      bg.kinds.forEach(function (k) { ((KIND[k.name] || {}).prods || []).forEach(function (p) { all.push(p); }); });
      all.sort(function (x, y) { return (x.sec - y.sec) || (x.page - y.page) || ((x.cell || 0) - (y.cell || 0)); });
      var ss = {};
      all.forEach(function (p) { ss[p.sec] = 1; });
      KIND['@big:' + bg.name] = { name: bg.name, prods: all, secs: ss };
    });
    (D.pages || []).forEach(function (g) { (SECPAGES[g.sec] = SECPAGES[g.sec] || []).push(g); });
    Object.keys(SECPAGES).forEach(function (k) { SECPAGES[k].sort(function (a, b) { return a.page - b.page; }); });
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
    D.categories.forEach(function (c) {
      CAT[c.id] = c;
      c.children.forEach(function (z) {
        SEC[z.id] = { id: z.id, name: z.name, count: z.count, pages: z.pages, qr: z.qr, group: c.id, groupName: c.name };
      });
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
  function cardHTML(p) {
    /* 图在上，型号 / 规格 / 价格都在图下面，逐行排开 */
    var modelLine = '<div class="md">' + (p.model == null ? '无型号 · 按图款报价' : '型号 ' + esc(p.model)) + '</div>';
    var specLine = p.spec ? '<div class="ds">' + esc(p.spec) + '</div>' : '';
    return '<a class="card" href="#/p/' + p.id + '">' +
      '<div class="im' + (isSheet(p.kind) ? ' sheet' : '') + '"><img loading="lazy" src="' + th(p.thumb) + '" alt="' + esc(p.name) + '">' + favBtn(p) + '</div>' +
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
  function render() {
    var h = location.hash.replace(/^#\/?/, '') || 'home';
    var q = h.split('?')[0];
    var seg = q.split('/');
    if (io) { io.disconnect(); io = null; }
    if (window.HMJRoom) HMJRoom.dispose();
    window.scrollTo(0, 0);
    setTab('');
    document.body.classList.toggle('ondetail', seg[0] === 'p');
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
      '<div class="hbadge"><div><b>3000+</b><span>现货产品</span></div>' +
      '<div><b>50+</b><span>灯饰品类</span></div>' +
      '<div><b>24H</b><span>发货 · 现货供应</span></div></div>' +
      '<div class="hstat">全册 ' + fmt(st.products || D.products.length) + ' 款 · ' + (st.pages || D.pages.length) + ' 页图册 · ' +
      BIGLIST.length + ' 大类 ' + (D.categories.reduce(function (n, c) { return n + c.children.length; }, 0)) + ' 专区</div></div>';
    html += '<div class="sec-title"><h3>按大类选灯</h3><a href="#/category">全部分类 ›</a></div>' + kingGrid();
    html += '<div class="sec-title"><h3>热门专区</h3><a href="#/album">按图册翻 ›</a></div><div class="hot">';
    hot.forEach(function (z) {
      var ps = SECPROD[z.id] || [];
      var cover = firstPic(ps) || PENDING;
      html += '<a class="z" href="#/sec/' + z.id + '">' + (cover ? '<img loading="lazy" src="' + th(cover) + '" alt="">' : '') +
        '<b>' + esc(z.name) + '</b><span>' + zoneMeta(z) + '</span></a>';
    });
    html += '</div>';
    html += '<div class="sec-title"><h3>特惠清仓</h3><a href="#/sec/' + nextSecOf('H') + '">进入 ›</a></div>';
    html += '<div class="foot">' + BRAND + '·新派照明 · 全册 ' + fmt(st.products || D.products.length) + ' 款，价格均为图册指导价，实际以门店开单为准；' +
      (st.with_price != null ? fmt(st.with_price) + ' 款标价、' + fmt((st.products || 0) - st.with_price) + ' 款询价。' : '') + '</div>';
    app.innerHTML = html;
  }
  function nextSecOf(g) { var c = CAT[g]; return c && c.children[0] ? c.children[0].id : ''; }

  /* ---------- 分类（9 大类 → 30 专区） ---------- */
  /* 分类第一级：品牌 / 专区（点进去再是小类） */
  function viewCategory(sel) {
    setTab('category');
    var html = brandbar() + cswitch(sel);
    if (!sel) {
      html += '<div class="sec-title"><h3>品牌 · 专区</h3><span class="cnt">' +
        (D.categories.reduce(function (n, c) { return n + c.children.length; }, 0)) + ' 个专区 · 点进去看小类</span></div>';
      html += '<div class="zgrid">';
      D.categories.forEach(function (c) {
        c.children.forEach(function (z) {
          if (!z.count) return;
          var ps = SECPROD[z.id] || [], cover = firstPic(ps) || PENDING;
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
    var zone = !sel || sel === 'sec';
    return '<div class="csw">' +
      '<a class="' + (zone ? 'on' : '') + '" href="#/category">品牌 · 专区</a>' +
      '<a class="' + (zone ? '' : 'on') + '" href="#/category/' + encodeURIComponent((BIGLIST[0] || {}).name || '吸顶灯') + '">灯具类型</a></div>';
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
    var pos = scenePos(p.kind);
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
  function startScene3D(p) {
    var sc = document.getElementById('scene'), host = document.getElementById('sc3d3d');
    if (!sc || !host || !p || !realPic(p) || !canWebGL()) return;
    function go() {
      if (!document.body.contains(host) || !window.HMJRoom) return;
      sc.classList.add('webgl');          /* 先占位显示，才能量到真实宽高 */
      window.HMJRoom.mount(host, {
        kind: p.kind || '', pos: scenePos(p.kind), strip: isSheet(p.kind),
        img: th(p.img), on: sc.dataset.on === '1', t: parseInt(sc.dataset.t, 10) || 0
      }).then(function (h) {
        if (h && document.body.contains(host)) { /* ok */ }
        else { sc.classList.remove('webgl'); if (h) h.dispose(); }
      }).catch(function () { sc.classList.remove('webgl'); });
    }
    if (window.HMJRoom) { go(); return; }
    var s = document.createElement('script');
    s.src = 'js/room3d.js?v=4';
    s.onload = go;
    s.onerror = function () {};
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
      var kk = KIND[k.name] || {}, kcv = kk.cover || PENDING;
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
        var kc = (KIND[b.kinds[ci].name] || {}).cover || '';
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

  /* ---------- 图册 tab：30 专区页数 ---------- */
  function viewAlbumIndex() {
    setTab('album');
    var html = brandbar() + hd('图册原页', '共 ' + D.pages.length + ' 页，按专区翻看');
    D.categories.forEach(function (c) {
      if (!c.children.length) return;
      html += '<div class="gcat"><h3>' + esc(c.name) + '<span class="cnt">' + catMetaTxt(c) + '</span></h3><div class="zlist">';
      c.children.forEach(function (z) {
        html += '<a class="row" href="#/sec/' + z.id + '/album"><div class="nm"><b>' + esc(z.name) + '</b>' +
          '<span>' + (z.count > 0 ? '图册 ' + z.pages + ' 页 · ' + fmt(z.count) + ' 款' : z.pages + ' 页资料') + '</span></div><div class="go">›</div></a>';
      });
      html += '</div></div>';
    });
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
      '<div class="pgno">第 <input id="pgjump" type="number" min="1" value="' + g.page + '"> 页 / 共 ' + pgs.length + ' 页</div>' +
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

  /* ---------- 详情 ---------- */
  function viewDetail(id) {
    var p = prod(id);
    if (!p) { location.hash = '#/home'; return; }
    var z = secOf(p);
    var html = hd(p.name, z.groupName + ' · ' + z.name, true);
    html += '<div class="detail-img"><img src="' + th(p.img) + '" alt="' + esc(p.name) + '"></div>';
    if ((p.img || '').indexOf('_pending') >= 0) html += '<div class="phnote">产品图补拍中 · 现货在售，可点下方「看原页」核对</div>';
    html += sceneHTML(p);
    html += '<div class="dt"><h1>' + esc(p.name) + '</h1>';
    html += '<div class="tagline"><i>品牌 ' + BRAND + '</i>' + (p.model == null ? '<i>按图款询价</i>' : (p.name.indexOf(p.model) < 0 ? '<i>型号 ' + esc(p.model) + '</i>' : '')) +
      '<i>' + esc(z.name || ('专区 ' + p.sec)) + '</i></div>';
    html += '<div class="price-line' + (p.price == null ? ' q' : '') + '">' + (p.price != null ? '¥' + fmt(p.price) : '价格面议 · 询价') + '</div>';
    if (p.desc) html += '<div class="kv"><b>描述</b><span>' + esc(p.desc) + '</span></div>';
    if (p.spec) html += '<div class="kv"><b>规格</b><span>' + esc(p.spec) + '</span></div>';
    html += '<div class="kv"><b>来源</b><span>图册 第 ' + p.page + ' 页 第 ' + p.cell + ' 款 · <a href="#/album/' + p.sec + '/' + p.page + '" style="color:#2f5f8f">看原页 ›</a></span></div>';
    html += '<div class="kv"><b>编号</b><span>' + esc(p.id) + '</span></div>';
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
    var exact = [], near = [], fuzzy = [];
    D.products.forEach(function (p) {
      var m = (p.model || '').toLowerCase();
      if (m && m === lq) exact.push(p);
      else if (m && m.indexOf(lq) >= 0) near.push(p);
      else if (HAY[p.id].indexOf(lq) >= 0) fuzzy.push(p);
    });
    var all = exact.concat(near, fuzzy);
    var html = brandbar() + hd('搜索「' + q + '」', '命中 ' + all.length + ' 款', true);
    if (!all.length) {
      html += '<div class="empty">没有匹配的商品<br><span style="font-size:12px">试试型号片段，如 晶韵、016-044，或专区名</span></div>';
      app.innerHTML = html; return;
    }
    if (exact.length) html += '<div class="count">型号完全匹配 ' + exact.length + ' 款</div>';
    if (near.length) html += '<div class="count">型号包含「' + esc(q) + '」 ' + near.length + ' 款</div>';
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

  function viewCart(done, rec) {
    setTab('cart');
    if (done && rec) {
      app.innerHTML = '<div class="empty" style="padding-top:80px"><div style="font-size:44px">✓</div><h2 style="color:#1f3a5f">询价单已提交</h2>' +
        '<div>单号 <b>' + esc(rec.no) + '</b></div><div style="font-size:12px;margin:8px 0 16px">' + rec.count + ' 件 · 合计 ¥' + fmt(rec.total) +
        '（仅询价，不收款、不发货）</div><a class="more" href="#/home" style="max-width:260px;margin:0 auto">继续逛</a></div>';
      return;
    }
    var list = cartItems();
    var html = hd('询价车', list.length + ' 款 · ' + cartQty() + ' 件', false);
    if (!list.length) { html += '<div class="empty">询价车是空的<br><span style="font-size:12px">在商品详情点「加入询价车」，价格面议的也能询</span></div>'; app.innerHTML = html; return; }
    list.forEach(function (x) {
      var p = x.p, it = x.it;
      html += '<div class="cart-it"><div class="im"><img loading="lazy" src="' + th(p.thumb) + '" alt=""></div><div class="bd">' +
        '<div class="nm"><a href="#/p/' + p.id + '">' + esc(p.name) + '</a></div>' +
        '<div class="meta">' + (p.model && p.name.indexOf(p.model) < 0 ? '型号 ' + esc(p.model) + ' · ' : '') + '图册第' + p.page + '页第' + p.cell + '款</div>' +
        '<div class="qty"><button data-act="minus" data-id="' + p.id + '">－</button><span>' + it.qty + '</span>' +
        '<button data-act="plus" data-id="' + p.id + '">＋</button></div></div>' +
        '<div class="pr">' + (p.price != null ? '¥' + fmt(p.price) : '询价') + '</div>' +
        '<button class="del" data-act="del" data-id="' + p.id + '" aria-label="删除">删除</button></div>';
    });
    html += '<div class="total"><span>合计（标价款）</span><b>¥' + fmt(cartTotal()) + '</b></div>';
    html += '<div class="count">价格面议的款不计入合计，门店报价后补；本页只提交询价，不收款、无支付入口。</div>';
    html += '<div class="search" style="height:44px;margin-bottom:8px"><input id="name" placeholder="称呼（选填）" style="font-size:14px"></div>';
    html += '<div class="search" style="height:44px;margin-bottom:8px"><input id="tel" inputmode="numeric" maxlength="11" placeholder="手机号（必填，用于报价回电）" style="font-size:14px"></div>';
    html += '<button class="more" data-act="submit" style="background:#1f3a5f;color:#fff">提交询价（' + cartQty() + ' 件）</button>';
    app.innerHTML = html;
  }

  function submitOrder() {
    var list = cartItems();
    if (!list.length) { toast('询价车是空的'); return; }
    var telEl = document.getElementById('tel'), nameEl = document.getElementById('name');
    var tel = (telEl && telEl.value || '').trim();
    if (!/^1\d{10}$/.test(tel)) { toast('手机号填 11 位'); return; }
    var total = cartTotal();
    var count = list.reduce(function (n, x) { return n + x.it.qty; }, 0);
    var rec = {
      no: orderNo(), name: ((nameEl && nameEl.value) || '').trim(), tel: tel, total: total, count: count,
      items: list.map(function (x) {
        return { id: x.p.id, model: x.p.model || '', title: x.p.name, price: x.p.price, qty: x.it.qty, note: x.it.note || '' };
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
    var act = el.dataset.act;
    if (act === 'back') { e.preventDefault(); history.length > 1 ? history.back() : (location.hash = '#/home'); return; }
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

  function onInput(e) {
    var el = e.target;
    if (el.matches && el.matches('#pgjump')) {
      var a = window._alb; if (!a) return;
      var n = parseInt(el.value, 10);
      if (!n) return;
      var hit = a.pgs.filter(function (g) { return g.page === n; })[0];
      if (hit) location.hash = '#/album/' + a.sec + '/' + n;
      return;
    }
    if (el.matches && el.matches('input[data-note]')) {
      var it = S.cart.filter(function (x) { return x.id === el.dataset.note; })[0];
      if (it) { it.note = el.value.slice(0, 200); save('hmj_cart', S.cart); }
    }
  }
  function onChange() {}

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
})();
