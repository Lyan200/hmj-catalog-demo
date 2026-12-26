/* 花木匠 · 3D 实景试灯
 * 一间空房间（白墙 + 实木地板 + 窗 + 踢脚线），把这盏灯装进去点亮，可拖动换视角
 * 依赖 js/vendor/three.min.js（本地，按需加载，失败自动退回 CSS 示意房间）
 * 商品图：浅底的产品图自动抠出灯体贴进房间；深底/实景照抠不干净的，改用同品类 3D 灯体（取该款主色）
 */
(function () {
  'use strict';
  var THREE_URL = 'js/vendor/three.min.js';
  var _loading = null, _cur = null;

  function loadThree() {
    if (window.THREE) return Promise.resolve();
    if (_loading) return _loading;
    _loading = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = THREE_URL + '?v=1';
      s.async = true;
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error('three load fail')); };
      document.head.appendChild(s);
    });
    return _loading;
  }

  /* 取灯具主色：只看中心 60% 的区域，跳过接近纯白的背景和死黑，
     越有颜色（饱和度越高）的像素权重越大，金、铜、胡桃木、黑这些才抓得住 */
  function mainColor(img) {
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d');
    g.drawImage(img, 0, 0, 64, 64);
    var d = g.getImageData(0, 0, 64, 64).data;
    var r = 0, gg = 0, b = 0, k = 0, x, y;
    for (y = 12; y < 52; y++) for (x = 12; x < 52; x++) {
      var o = (y * 64 + x) * 4, R = d[o], G = d[o + 1], B = d[o + 2];
      var lum = 0.299 * R + 0.587 * G + 0.114 * B;
      if (lum > 244 || lum < 18) continue;
      var w = 1 + (Math.max(R, G, B) - Math.min(R, G, B)) / 40;
      r += R * w; gg += G * w; b += B * w; k += w;
    }
    if (!k) return 0xd9d2c6;
    return (((r / k) | 0) << 16) | (((gg / k) | 0) << 8) | ((b / k) | 0);
  }

  /* ---------- 程序化贴图 ---------- */
  /* 墙面色调：真实墙面从来不是纯白，从踢脚线往上有一层暖灰过渡 */
  function wallTexture(T) {
    var c = document.createElement('canvas'); c.width = 128; c.height = 256;
    var g = c.getContext('2d');
    var gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0.00, '#cfc7ba');
    gr.addColorStop(0.16, '#d6cec1');
    gr.addColorStop(0.55, '#dcd4c7');
    gr.addColorStop(1.00, '#c8c0b2');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 256);
    g.globalAlpha = 0.05;
    for (var q = 0; q < 900; q++) {
      g.fillStyle = Math.random() > 0.5 ? '#ffffff' : '#8f8778';
      g.fillRect(Math.random() * 128, Math.random() * 256, 1.4, 1.4);
    }
    g.globalAlpha = 1;
    var tex = new T.CanvasTexture(c);
    tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.repeat.set(2, 1);
    if ('sRGBEncoding' in T) tex.encoding = T.sRGBEncoding;
    return tex;
  }

  function woodTexture(T) {
    var c = document.createElement('canvas'); c.width = c.height = 512;
    var g = c.getContext('2d');
    g.fillStyle = '#7d6a55'; g.fillRect(0, 0, 512, 512);
    var rows = 4, rh = 512 / rows;
    for (var r = 0; r < rows; r++) {
      var x = r % 2 ? -110 : 0;
      while (x < 512) {
        var len = 300 + Math.random() * 220, t = Math.random();
        /* 冷一点的橡木色，不要橙；板与板之间明度差要大，才像拼接的地板 */
        g.fillStyle = 'rgb(' + (139 + t * 30 | 0) + ',' + (120 + t * 26 | 0) + ',' + (98 + t * 22 | 0) + ')';
        g.fillRect(x, r * rh, len, rh);
        /* 木纹：一条主纹 + 若干细纹，让地板有方向感 */
        g.strokeStyle = 'rgba(38,26,16,.16)'; g.lineWidth = 1.4;
        for (var k = 0; k < 14; k++) {
          var yy = r * rh + (k + .5) * rh / 14 + (Math.random() - .5) * 5;
          g.beginPath(); g.moveTo(x, yy);
          g.bezierCurveTo(x + len * .3, yy + (Math.random() - .5) * 7, x + len * .7, yy + (Math.random() - .5) * 7, x + len, yy);
          g.stroke();
        }
        g.fillStyle = 'rgba(30,20,12,.34)'; g.fillRect(x, r * rh, 1.6, rh);   /* 板缝 */
        x += len;
      }
      g.fillStyle = 'rgba(30,20,12,.30)'; g.fillRect(0, r * rh, 512, 1.4);
    }
    var tex = new T.CanvasTexture(c);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.repeat.set(1.0, 1.5);
    tex.anisotropy = 8;
    if ('sRGBEncoding' in T) tex.encoding = T.sRGBEncoding;
    return tex;
  }

  /* 瓷砖/石材地面：砖缝一定要有，没有缝的浅色地面看起来是「塑料板」 */
  function tileTexture(T, mode) {
    var c = document.createElement('canvas'); c.width = c.height = 512;
    var g = c.getContext('2d');
    var n = mode === 'stone' ? 2 : 6, cell = 512 / n;
    g.fillStyle = '#6f7275'; g.fillRect(0, 0, 512, 512);
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      var t = Math.random();
      var base = mode === 'stone'
        ? [146 + t * 24, 143 + t * 24, 136 + t * 22]
        : [163 + t * 26, 166 + t * 26, 168 + t * 26];
      g.fillStyle = 'rgb(' + (base[0] | 0) + ',' + (base[1] | 0) + ',' + (base[2] | 0) + ')';
      g.fillRect(x * cell + 1.6, y * cell + 1.6, cell - 3.2, cell - 3.2);
      g.globalAlpha = 0.1;
      for (var k = 0; k < 10; k++) {
        g.fillStyle = Math.random() > 0.5 ? '#ffffff' : '#5d6165';
        g.fillRect(x * cell + Math.random() * cell, y * cell + Math.random() * cell, 2.4, 2.4);
      }
      g.globalAlpha = 1;
    }
    g.strokeStyle = 'rgba(62,64,66,.5)'; g.lineWidth = 3;
    for (var i = 0; i <= n; i++) {
      g.beginPath(); g.moveTo(i * cell, 0); g.lineTo(i * cell, 512); g.stroke();
      g.beginPath(); g.moveTo(0, i * cell); g.lineTo(512, i * cell); g.stroke();
    }
    var tex = new T.CanvasTexture(c);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.repeat.set(1.3, 1.3);
    tex.anisotropy = 8;
    if ('sRGBEncoding' in T) tex.encoding = T.sRGBEncoding;
    return tex;
  }

  function noiseTexture(T) {
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var g = c.getContext('2d'), im = g.createImageData(128, 128);
    for (var i = 0; i < im.data.length; i += 4) {
      var v = 126 + Math.random() * 12;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = v;
      im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    var tex = new T.CanvasTexture(c);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.repeat.set(3, 3);
    return tex;
  }

  function radialTexture(T, hard) {
    var c = document.createElement('canvas'); c.width = c.height = 256;
    var g = c.getContext('2d');
    var gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    if (hard) {
      /* 灯泡周围的光晕：必须一路软到底，不能有实心平台，
         否则在纯白墙上会糊成一个死白圆盘。 */
      gr.addColorStop(0, 'rgba(255,255,255,0.55)');
      gr.addColorStop(0.18, 'rgba(255,255,255,0.22)');
      gr.addColorStop(0.45, 'rgba(255,255,255,0.06)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
    } else {
      gr.addColorStop(0, 'rgba(255,255,255,0.85)');
      gr.addColorStop(0.30, 'rgba(255,255,255,0.34)');
      gr.addColorStop(0.62, 'rgba(255,255,255,0.08)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
    }
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    var tex = new T.CanvasTexture(c);
    if ('sRGBEncoding' in T) tex.encoding = T.sRGBEncoding;
    return tex;
  }

  function duskTexture(T) {
    var c = document.createElement('canvas'); c.width = 64; c.height = 128;
    var g = c.getContext('2d');
    var gr = g.createLinearGradient(0, 0, 0, 128);
    /* 窗外是白天：亮到近乎过曝，才像真的窗，而不是墙上贴的海报 */
    gr.addColorStop(0, '#c3d2e2');
    gr.addColorStop(0.55, '#dfe6ec');
    gr.addColorStop(1, '#f2ead9');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 128);
    var tex = new T.CanvasTexture(c);
    if ('sRGBEncoding' in T) tex.encoding = T.sRGBEncoding;
    return tex;
  }

  /* 墙面底部/顶部的一圈暗角，让空房间不发飘。
     真实照片里这层过渡很轻，画重了就变成贴在墙上的灰带，所以 alpha 压到 .16。 */
  function edgeShade(T, top, alpha) {
    var c = document.createElement('canvas'); c.width = 8; c.height = 64;
    var g = c.getContext('2d');
    var gr = g.createLinearGradient(0, top ? 0 : 64, 0, top ? 64 : 0);
    gr.addColorStop(0, 'rgba(0,0,0,' + (alpha || 0.16) + ')');
    gr.addColorStop(0.55, 'rgba(0,0,0,' + ((alpha || 0.16) * 0.18).toFixed(3) + ')');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 8, 64);
    return new T.CanvasTexture(c);
  }

  /* 环境贴图：一张很小的 equirect 渐变（上亮下暗、左窗偏冷、右墙偏暖），
     交给 PMREM 生成粗糙度 mip 链。没有它，MeshStandardMaterial 的漫反射和
     高光全靠直射灯，出来的就是「3D 盒子」而不是「照片」。 */
  function envTexture(T, renderer) {
    var c = document.createElement('canvas'); c.width = 64; c.height = 32;
    var g = c.getContext('2d');
    var gr = g.createLinearGradient(0, 0, 0, 32);
    gr.addColorStop(0.00, '#faf7f1');
    gr.addColorStop(0.42, '#ddd6c8');
    gr.addColorStop(0.62, '#ad9f8e');
    gr.addColorStop(1.00, '#6b5c4c');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 32);
    /* 窗的一侧补一块冷光，让墙面有左右明暗差 */
    var wg = g.createRadialGradient(10, 13, 0, 10, 13, 16);
    wg.addColorStop(0, 'rgba(224,236,250,.85)');
    wg.addColorStop(1, 'rgba(224,236,250,0)');
    g.fillStyle = wg; g.fillRect(0, 0, 64, 32);
    var tex = new T.CanvasTexture(c);
    tex.mapping = T.EquirectangularReflectionMapping;
    if ('sRGBEncoding' in T) tex.encoding = T.sRGBEncoding;
    var pm = new T.PMREMGenerator(renderer);
    pm.compileEquirectangularShader();
    var rt = pm.fromEquirectangular(tex);
    pm.dispose(); tex.dispose();
    return rt.texture;
  }

  var TEMPS = [0xffa54f, 0xffd7a4, 0xd7e8ff];

  function mount(el, opt) {
    return loadThree().then(function () {
      if (!el || !el.parentNode) return null;
      var T = window.THREE;
      if (_cur) { try { _cur.dispose(); } catch (e) {} _cur = null; }

      var host = el;
      /* 房型：尺寸、地面、墙面按房间种类走。同一盏灯装进客厅、卧室、卫生间，
         看到的是「这间屋子里」的真实亮度，而不是同一个白盒子。 */
      var RD = {
        living:  { w: 4.20, h: 2.78, d: 3.70, fl: 'wood' },
        dining:  { w: 3.60, h: 2.72, d: 3.20, fl: 'wood' },
        bedroom: { w: 3.70, h: 2.70, d: 3.40, fl: 'wood' },
        study:   { w: 3.30, h: 2.70, d: 3.00, fl: 'wood' },
        kitchen: { w: 3.00, h: 2.48, d: 2.70, fl: 'tile' },
        bath:    { w: 2.45, h: 2.38, d: 2.30, fl: 'tile', tw: 1 },
        balcony: { w: 3.50, h: 2.55, d: 1.95, fl: 'tile', bright: 1 },
        hall:    { w: 2.70, h: 2.60, d: 3.10, fl: 'stone' },
        def:     { w: 3.60, h: 2.65, d: 3.30, fl: 'wood' }
      };
      var RT = (opt.room && RD[opt.room]) || RD.def;
      var W = RT.w, H = RT.h, D = RT.d, W2 = W / 2, D2 = D / 2;

      var renderer = new T.WebGLRenderer({ antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(host.clientWidth || 360, host.clientHeight || 270, false);
      if ('outputEncoding' in renderer) renderer.outputEncoding = T.sRGBEncoding;
      if ('toneMapping' in renderer) { renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.88; }
      /* 窗光是唯一有方向的硬光，让它投软阴影：灯体、踢脚线、窗框在地面和墙上的
         那几道影子，比任何贴图都更像一张照片。 */
      /* 实时阴影：部分移动端 GPU/软件渲染器上深度贴图会整屏变黑，
         宁可不要影子也不能给一坨黑图，所以关掉，影子用贴花模拟。 */
      renderer.shadowMap.enabled = false;
      renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
      host.appendChild(renderer.domElement);
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';

      /* 胶片颗粒 + 暗角：三维渲染干净得不像照片，压一层噪点立刻就「拍出来」了 */
      var grain = document.createElement('div');
      grain.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2;' +
        'background-image:radial-gradient(ellipse at 48% 44%,rgba(0,0,0,0) 58%,rgba(18,12,6,.13) 100%),' +
        'url("data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3"/><feColorMatrix type="saturate" values="0"/></filter><rect width="120" height="120" filter="url(%23n)" opacity="0.075"/></svg>') + '");' +
        'background-size:cover,120px 120px;mix-blend-mode:normal;opacity:.85';
      host.appendChild(grain);

      var scene = new T.Scene();
      scene.background = new T.Color(0x0d0a07);
      scene.environment = envTexture(T, renderer);

      /* 50mm 左右的视角。70° 会把人眼熟悉的内景拉成鱼眼盒子，一眼假 */
      /* 小房间（卫生间、阳台、过道）必须退得更远、镜头更广，否则只能拍到一面空墙 */
      var cam = new T.PerspectiveCamera(D < 2.7 ? 64 : 55, 1, 0.05, 40);
      cam.rotation.order = 'YXZ';
      /* 相机退到前墙外面：前墙是单面材质，从外面看不见，等于把房间剖开看 */
      cam.position.set(W * 0.14, Math.min(1.38, H * 0.50), D2 + (D < 2.7 ? 1.10 : D * 0.24));
      var yaw = D < 2.7 ? 0.13 : 0.24, pitch = D < 2.7 ? 0.028 : 0.012;
      function look() { cam.rotation.y = yaw; cam.rotation.x = pitch; }
      look();

      /* 房间 */
      var noise = noiseTexture(T);
      var flTex = RT.fl === 'wood' ? woodTexture(T) : tileTexture(T, RT.fl === 'stone' ? 'stone' : 'tile');
      if (RT.fl === 'tile') flTex.repeat.set(1.7, 1.7);
      var floorMat = new T.MeshStandardMaterial({ map: flTex, roughness: RT.fl === 'wood' ? 0.55 : 0.34, metalness: 0,
        envMapIntensity: RT.fl === 'wood' ? 0.30 : 0.40 });
      var wallMat;
      if (RT.tw) {
        var wt = tileTexture(T, 'tile'); wt.repeat.set(2.2, 2.2);
        wallMat = new T.MeshStandardMaterial({ map: wt, color: 0xffffff, roughness: 0.36, metalness: 0,
          bumpMap: noise, bumpScale: 0.004, envMapIntensity: 0.34 });
      } else {
        wallMat = new T.MeshStandardMaterial({ map: wallTexture(T), color: 0xffffff, roughness: 0.92, metalness: 0,
          bumpMap: noise, bumpScale: 0.008, envMapIntensity: 0.26 });
      }
      var ceilMat = new T.MeshStandardMaterial({ color: 0xd6d0c4, roughness: 0.95, metalness: 0, bumpMap: noise, bumpScale: 0.006, envMapIntensity: 0.22 });

      var floor = new T.Mesh(new T.PlaneGeometry(W, D), floorMat);
      floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
      var ceil = new T.Mesh(new T.PlaneGeometry(W, D), ceilMat);
      ceil.rotation.x = Math.PI / 2; ceil.position.y = H; ceil.receiveShadow = true; scene.add(ceil);
      var back = new T.Mesh(new T.PlaneGeometry(W, H), wallMat);
      back.position.set(0, H / 2, -D2); back.receiveShadow = true; scene.add(back);
      var left = new T.Mesh(new T.PlaneGeometry(D, H), wallMat);
      left.rotation.y = Math.PI / 2; left.position.set(-W2, H / 2, 0); left.receiveShadow = true; scene.add(left);
      var right = new T.Mesh(new T.PlaneGeometry(D, H), wallMat);
      right.rotation.y = -Math.PI / 2; right.position.set(W2, H / 2, 0); right.receiveShadow = true; scene.add(right);
      var front = new T.Mesh(new T.PlaneGeometry(W, H), wallMat);
      front.rotation.y = Math.PI; front.position.set(0, H / 2, D2); front.receiveShadow = true; scene.add(front);

      /* 墙角、墙脚、墙顶的环境阴影：真实房间的墙角永远比墙心暗 */
      function shadeStrip(wd, ht, x, y, z, ry, top) {
        var m = new T.Mesh(new T.PlaneGeometry(wd, ht),
          new T.MeshBasicMaterial({ map: edgeShade(T, top), transparent: true, depthWrite: false }));
        m.position.set(x, y, z); m.rotation.y = ry || 0; scene.add(m);
      }
      shadeStrip(W, 0.62, 0, 0.31, -D2 + 0.006, 0, false);
      shadeStrip(D, 0.62, -W2 + 0.006, 0.31, 0, Math.PI / 2, false);
      shadeStrip(D, 0.62, W2 - 0.006, 0.31, 0, -Math.PI / 2, false);
      shadeStrip(W, 0.40, 0, H - 0.20, -D2 + 0.006, 0, true);
      shadeStrip(D, 0.40, -W2 + 0.006, H - 0.20, 0, Math.PI / 2, true);
      shadeStrip(D, 0.40, W2 - 0.006, H - 0.20, 0, -Math.PI / 2, true);

      /* 墙角的一道竖向暗带（两墙相交处） */
      function cornerShade(wd, x, z, ry) {
        var cv = document.createElement('canvas'); cv.width = 64; cv.height = 4;
        var cg = cv.getContext('2d');
        var cgr = cg.createLinearGradient(0, 0, 64, 0);
        cgr.addColorStop(0, 'rgba(0,0,0,.26)');
        cgr.addColorStop(0.35, 'rgba(0,0,0,.08)');
        cgr.addColorStop(1, 'rgba(0,0,0,0)');
        cg.fillStyle = cgr; cg.fillRect(0, 0, 64, 4);
        var m = new T.Mesh(new T.PlaneGeometry(wd, H),
          new T.MeshBasicMaterial({ map: new T.CanvasTexture(cv), transparent: true, depthWrite: false }));
        m.position.set(x, H / 2, z); m.rotation.y = ry; scene.add(m);
      }
      cornerShade(0.34, -W2 + 0.007, -D2 + 0.009, 0);
      cornerShade(0.34, -W2 + 0.009, -D2 + 0.007, Math.PI / 2);

      var bbMat = new T.MeshStandardMaterial({ color: 0xf6f2ea, roughness: 0.5 });
      function baseboard(w, x, z, ry) {
        var bq = new T.Mesh(new T.BoxGeometry(w, 0.1, 0.022), bbMat);
        bq.position.set(x, 0.05, z); bq.rotation.y = ry || 0;
        bq.receiveShadow = true; bq.castShadow = true; scene.add(bq);
      }
      baseboard(W, 0, -D2 + 0.012);
      baseboard(D, -W2 + 0.012, 0, Math.PI / 2);
      baseboard(D, W2 - 0.012, 0, Math.PI / 2);

      /* 窗 */
      var WIN = {
        living: [1.70, 1.34, 1.72], dining: [1.30, 1.26, 1.70], bedroom: [1.40, 1.26, 1.68],
        study: [1.20, 1.18, 1.70], kitchen: [1.05, 0.95, 1.66], bath: [0.78, 0.56, 1.76],
        balcony: [1.70, 1.62, 1.50], hall: [0.66, 0.52, 1.74]
      };
      var wv = WIN[opt.room] || [1.52, 1.30, 1.72];
      var winW = Math.min(wv[0], D * 0.70), winH = wv[1], winY = wv[2], winZ = -D * 0.17;
      var sky = new T.Mesh(new T.PlaneGeometry(winW, winH), new T.MeshBasicMaterial({ map: duskTexture(T) }));
      sky.rotation.y = Math.PI / 2;
      sky.position.set(-W2 + 0.02, winY, winZ);
      scene.add(sky);
      var frMat = new T.MeshStandardMaterial({ color: 0xf2ede5, roughness: 0.48 });
      function frameBar(wd, ht, y, z, dep) {
        var fb = new T.Mesh(new T.BoxGeometry(dep || 0.09, ht, wd), frMat);
        fb.position.set(-W2 + (dep || 0.09) / 2, y, z);
        fb.receiveShadow = true; fb.castShadow = true; scene.add(fb);
      }
      frameBar(winW + 0.11, 0.05, winY + winH / 2, winZ);
      frameBar(winW + 0.11, 0.05, winY - winH / 2, winZ);
      frameBar(0.05, winH + 0.11, winY, winZ - winW / 2);
      frameBar(0.05, winH + 0.11, winY, winZ + winW / 2);
      frameBar(0.035, winH, winY, winZ);                       /* 中竖梃 */
      frameBar(winW, 0.03, winY, winZ, 0.07);                  /* 中横梃 */
      /* 窗台 */
      var sill = new T.Mesh(new T.BoxGeometry(0.16, 0.04, winW + 0.2), frMat);
      sill.position.set(-W2 + 0.09, winY - winH / 2 - 0.03, winZ);
      sill.receiveShadow = true; sill.castShadow = true; scene.add(sill);
      /* 窗光外溢：贴着窗的一层亮雾，让窗「发光」而不是像一块板 */



      /* ---------- 家具：让每间房一眼认得出是什么房间 ---------- */
      var F = {
        wood:  new T.MeshStandardMaterial({ color: 0x7a5b3e, roughness: 0.66, metalness: 0.03, envMapIntensity: 0.4 }),
        lwood: new T.MeshStandardMaterial({ color: 0x9c7a52, roughness: 0.7, metalness: 0.03, envMapIntensity: 0.4 }),
        white: new T.MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.5, metalness: 0.04, envMapIntensity: 0.35 }),
        cream: new T.MeshStandardMaterial({ color: 0xdcd1bf, roughness: 0.92, metalness: 0, envMapIntensity: 0.3 }),
        fab:   new T.MeshStandardMaterial({ color: 0x5e6877, roughness: 0.96, metalness: 0, envMapIntensity: 0.3 }),
        fab2:  new T.MeshStandardMaterial({ color: 0x7d7365, roughness: 0.96, metalness: 0, envMapIntensity: 0.3 }),
        fabL:  new T.MeshStandardMaterial({ color: 0x7c8798, roughness: 0.96, metalness: 0, envMapIntensity: 0.3 }),
        dark:  new T.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.42, metalness: 0.5, envMapIntensity: 0.5 }),
        green: new T.MeshStandardMaterial({ color: 0x35583b, roughness: 0.88, metalness: 0, envMapIntensity: 0.3 }),
        pot:   new T.MeshStandardMaterial({ color: 0x5f544a, roughness: 0.85, metalness: 0, envMapIntensity: 0.3 }),
        glass: new T.MeshStandardMaterial({ color: 0xbcd2d8, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.22, envMapIntensity: 0.9 }),
        mirror: new T.MeshStandardMaterial({ color: 0xcbd6da, roughness: 0.05, metalness: 0.9, envMapIntensity: 1.2 })
      };
      /* 布料贴图：斜纹 + 细颗粒。纯色块在灯下会渲成一块塑料，加了织纹才有布的感觉 */
      function lcg(s) { return function () { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }
      function texFabric(base, weave, seed, rep) {
        var S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
        var g2 = cv.getContext('2d');
        g2.fillStyle = base; g2.fillRect(0, 0, S, S);
        g2.globalAlpha = 0.05; g2.strokeStyle = weave; g2.lineWidth = 1;
        for (var i = -S; i < S * 2; i += 3) { g2.beginPath(); g2.moveTo(i, 0); g2.lineTo(i + S, S); g2.stroke(); }
        g2.globalAlpha = 1;
        var id = g2.getImageData(0, 0, S, S), dd = id.data, rnd = lcg(seed || 7);
        for (var p = 0; p < dd.length; p += 4) {
          var n = (rnd() - 0.5) * 20;
          dd[p] += n; dd[p + 1] += n; dd[p + 2] += n;
        }
        g2.putImageData(id, 0, 0);
        var t = new T.CanvasTexture(cv);
        t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep || 2, rep || 2);
        if (T.sRGBEncoding !== undefined) t.encoding = T.sRGBEncoding;
        t.anisotropy = 4;
        return t;
      }
      function fabMat(base, weave, seed, rep) {
        return new T.MeshStandardMaterial({ map: texFabric(base, weave, seed, rep), roughness: 0.97, metalness: 0, envMapIntensity: 0.25 });
      }
      F.sofa = fabMat('#5a6473', '#e8ecf2', 11, 3);
      F.sofaC = fabMat('#6a7480', '#f2f5f8', 13, 2);
      F.pillow = fabMat('#dbd3c5', '#fffdf8', 17, 2);
      F.duvet = fabMat('#ece7dc', '#ffffff', 23, 3);
      F.throwB = fabMat('#8b8172', '#f0ece4', 29, 2);
      F.ceramic = new T.MeshStandardMaterial({ color: 0xd8d1c3, roughness: 0.42, metalness: 0.05, envMapIntensity: 0.5 });
      F.knit = fabMat('#c3b6a2', '#f3ecdf', 37, 4);
      /* 圆角软包：把盒子的顶点按半径收圆，法线按球面重算，接缝处也不会出棱 */
      function rbox(w, h, d, r, mat) {
        r = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
        var g2 = new T.BoxGeometry(w, h, d, 7, 7, 7);
        var pos = g2.attributes.position, nrm = g2.attributes.normal;
        var hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
        var v = new T.Vector3();
        for (var i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          var cx = Math.max(-hx, Math.min(hx, v.x)),
            cy = Math.max(-hy, Math.min(hy, v.y)),
            cz = Math.max(-hz, Math.min(hz, v.z));
          var dx = v.x - cx, dy = v.y - cy, dz = v.z - cz, L = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (L > 1e-6) v.set(cx + dx / L * r, cy + dy / L * r, cz + dz / L * r);
          pos.setXYZ(i, v.x, v.y, v.z);
          var ex = v.x - cx, ey = v.y - cy, ez = v.z - cz, el = Math.sqrt(ex * ex + ey * ey + ez * ez);
          if (el > 1e-5) nrm.setXYZ(i, ex / el, ey / el, ez / el);
          else {
            var d1 = Math.abs(Math.abs(v.x) - w / 2), d2 = Math.abs(Math.abs(v.y) - h / 2), d3 = Math.abs(Math.abs(v.z) - d / 2);
            if (d1 <= d2 && d1 <= d3) nrm.setXYZ(i, v.x < 0 ? -1 : 1, 0, 0);
            else if (d2 <= d3) nrm.setXYZ(i, 0, v.y < 0 ? -1 : 1, 0);
            else nrm.setXYZ(i, 0, 0, v.z < 0 ? -1 : 1);
          }
        }
        pos.needsUpdate = true; nrm.needsUpdate = true;
        var m = new T.Mesh(g2, mat); m.castShadow = true; m.receiveShadow = true;
        return m;
      }
      function sofa(x, z, ry, sw) {
        sw = sw || 2.05;
        var dep = 0.92, g = new T.Group();
        var base = rbox(sw, 0.22, dep, 0.04, F.sofa); base.position.y = 0.24; g.add(base);
        var back = rbox(sw, 0.60, 0.17, 0.06, F.sofa);
        back.position.set(0, 0.56, -dep / 2 + 0.085); back.rotation.x = 0.06; g.add(back);
        [-1, 1].forEach(function (s) {
          var arm = rbox(0.18, 0.36, dep - 0.02, 0.06, F.sofa);
          arm.position.set(s * (sw / 2 - 0.09), 0.45, 0); g.add(arm);
        });
        var cw = (sw - 0.40) / 3;
        for (var i = 0; i < 3; i++) {
          var cxx = -sw / 2 + 0.20 + cw * (i + 0.5);
          var cu = rbox(cw - 0.03, 0.15, dep - 0.26, 0.05, F.sofaC);
          cu.position.set(cxx, 0.40, 0.02); g.add(cu);
          var bk = rbox(cw - 0.04, 0.40, 0.15, 0.05, F.sofaC);
          bk.position.set(cxx, 0.60, -dep / 2 + 0.235); bk.rotation.x = -0.12; g.add(bk);
        }
        var p1 = rbox(0.40, 0.38, 0.13, 0.06, F.pillow);
        p1.position.set(-sw / 2 + 0.42, 0.62, -dep / 2 + 0.34); p1.rotation.set(-0.22, 0.26, 0.06); g.add(p1);
        var p2 = rbox(0.40, 0.38, 0.13, 0.06, F.throwB);
        p2.position.set(sw / 2 - 0.44, 0.62, -dep / 2 + 0.36); p2.rotation.set(-0.20, -0.30, -0.05); g.add(p2);
        /* 靠右坐垫上搭一条毯子，再从坐沿垂下来一截 */
        var tk1 = rbox(0.56, 0.05, 0.62, 0.025, F.knit);
        tk1.position.set(sw / 2 - 0.36, 0.505, 0.06); tk1.rotation.z = 0.02; g.add(tk1);
        var tk2 = rbox(0.54, 0.28, 0.045, 0.02, F.knit);
        tk2.position.set(sw / 2 - 0.36, 0.36, dep / 2 - 0.02); tk2.rotation.x = 0.04; g.add(tk2);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (p) {
          var lg = new T.Mesh(new T.CylinderGeometry(0.015, 0.026, 0.17, 10), F.wood);
          lg.position.set(p[0] * (sw / 2 - 0.12), 0.085, p[1] * (dep / 2 - 0.10));
          g.add(lg);
        });
        g.position.set(x, 0, z); g.rotation.y = ry || 0;
        g.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        scene.add(g); return g;
      }
      function bed(x, z, ry) {
        var g = new T.Group();
        var fr = rbox(1.80, 0.24, 2.04, 0.03, F.wood); fr.position.y = 0.20; g.add(fr);
        var mt = rbox(1.66, 0.28, 1.94, 0.08, F.white); mt.position.y = 0.44; g.add(mt);
        /* 被子盖住脚侧 2/3，床尾压一条搭毯，被头翻一道折边 */
        var du = rbox(1.72, 0.14, 1.52, 0.07, F.duvet); du.position.set(0, 0.60, 0.36); g.add(du);
        var fd = rbox(1.70, 0.10, 0.24, 0.05, F.duvet); fd.position.set(0, 0.645, -0.34); fd.rotation.x = 0.06; g.add(fd);
        var th = rbox(1.75, 0.055, 0.30, 0.03, F.knit); th.position.set(0, 0.678, 0.86); g.add(th);
        [-1, 1].forEach(function (s) {
          var pl = rbox(0.66, 0.40, 0.17, 0.07, F.pillow);
          pl.position.set(s * 0.40, 0.72, -0.82); pl.rotation.x = -0.42; g.add(pl);
          /* 前面再叠一只小花枕，床看起来才有层次 */
          var ap = rbox(0.44, 0.34, 0.14, 0.06, F.throwB);
          ap.position.set(s * 0.40, 0.70, -0.60); ap.rotation.set(-0.30, s * 0.12, s * 0.05); g.add(ap);
        });
        /* 软包床头板 */
        var hb = rbox(1.82, 0.94, 0.11, 0.05, F.pillow); hb.position.set(0, 0.62, -1.02); g.add(hb);
        var hbw = new T.Mesh(new T.BoxGeometry(1.86, 1.00, 0.05), F.lwood);
        hbw.position.set(0, 0.60, -1.09); g.add(hbw);
        g.position.set(x, 0, z); g.rotation.y = ry || 0;
        g.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        scene.add(g); return g;
      }
      /* 窗帘：一块带竖向褶皱的软布，挂在窗两侧 */
      F.curtain = fabMat('#d3caba', '#f4efe6', 31, 2);
      function curtain(z, hgt, yTop) {
        var g2 = new T.PlaneGeometry(0.36, hgt, 16, 1);
        var p = g2.attributes.position;
        for (var i = 0; i < p.count; i++) {
          p.setZ(i, Math.sin(p.getX(i) * 34) * 0.038);
        }
        g2.computeVertexNormals();
        var m = new T.Mesh(g2, F.curtain);
        m.rotation.y = Math.PI / 2;
        m.position.set(-W2 + 0.115, yTop - hgt / 2, z);
        m.castShadow = true; m.receiveShadow = true;
        scene.add(m); return m;
      }
      function curtains() {
        var hgt = Math.min(H - 0.30, winY + winH / 2 + 0.14);
        curtain(winZ - winW / 2 - 0.18, hgt, hgt + 0.02);
        curtain(winZ + winW / 2 + 0.18, hgt, hgt + 0.02);
        /* 帘杆 */
        var rod = new T.Mesh(new T.CylinderGeometry(0.012, 0.012, winW + 0.66, 10), F.dark);
        rod.rotation.x = Math.PI / 2;
        rod.position.set(-W2 + 0.115, hgt + 0.05, winZ);
        scene.add(rod);
      }
      /* 挂画：画框 + 一幅素色抽象画（自绘，不是任何现成素材） */
      function artTexture() {
        var cv = document.createElement('canvas'); cv.width = 220; cv.height = 150;
        var g2 = cv.getContext('2d');
        g2.fillStyle = '#efe9dd'; g2.fillRect(0, 0, 220, 150);
        g2.fillStyle = '#c6b49a';
        g2.beginPath(); g2.arc(84, 96, 52, Math.PI, 0); g2.fill();
        g2.fillStyle = '#9aa79c';
        g2.beginPath(); g2.arc(152, 104, 34, Math.PI, 0); g2.fill();
        g2.fillStyle = '#b8a58c'; g2.fillRect(0, 122, 220, 28);
        var t = new T.CanvasTexture(cv);
        if (T.sRGBEncoding !== undefined) t.encoding = T.sRGBEncoding;
        return t;
      }
      var artMat = new T.MeshStandardMaterial({ map: artTexture(), roughness: 0.9, metalness: 0, envMapIntensity: 0.2 });
      var artFrame = new T.MeshStandardMaterial({ color: 0x4a3d31, roughness: 0.6, metalness: 0.05, envMapIntensity: 0.3 });
      function art(w, h, x, y, z, ry) {
        var g2 = new T.Group();
        var f = new T.Mesh(new T.BoxGeometry(w + 0.05, h + 0.05, 0.03), artFrame); g2.add(f);
        var cv = new T.Mesh(new T.PlaneGeometry(w, h), artMat); cv.position.z = 0.017; g2.add(cv);
        g2.position.set(x, y, z); g2.rotation.y = ry || 0;
        g2.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        scene.add(g2); return g2;
      }
      /* 床头/边几小台灯 */
      function tableLamp(x, y, z) {
        cy(0.055, 0.075, 0.03, x, y + 0.015, z, F.dark, 14);
        cy(0.012, 0.012, 0.20, x, y + 0.13, z, F.dark, 8);
        var sh = new T.Mesh(new T.CylinderGeometry(0.075, 0.105, 0.15, 16, 1, true), F.pillow);
        sh.position.set(x, y + 0.30, z);
        sh.material.side = T.DoubleSide;
        scene.add(sh);
        return sh;
      }
      function bx(w, h, d, x, y, z, mat, ry) {
        var m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z); if (ry) m.rotation.y = ry;
        m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
      }
      function cy(rt, rb, h, x, y, z, mat, seg) {
        var m = new T.Mesh(new T.CylinderGeometry(rt, rb, h, seg || 18), mat);
        m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
      }
      function plant(x, z, sc) {
        sc = sc || 1;
        cy(0.16 * sc, 0.12 * sc, 0.26 * sc, x, 0.13 * sc, z, F.pot, 16);
        var f = new T.Mesh(new T.SphereGeometry(0.3 * sc, 12, 9), F.green);
        f.position.set(x, 0.52 * sc, z); f.scale.y = 1.3; scene.add(f);
        var f2 = new T.Mesh(new T.SphereGeometry(0.2 * sc, 10, 8), F.green);
        f2.position.set(x + 0.15 * sc, 0.42 * sc, z + 0.09 * sc); scene.add(f2);
      }
      /* 家具脚下的接触阴影：没有这一圈，家具都像贴在平面上的贴纸 */
      var shCv = document.createElement('canvas'); shCv.width = shCv.height = 128;
      var shG = shCv.getContext('2d');
      var shGr = shG.createRadialGradient(64, 64, 0, 64, 64, 64);
      shGr.addColorStop(0, 'rgba(0,0,0,.46)');
      shGr.addColorStop(0.5, 'rgba(0,0,0,.2)');
      shGr.addColorStop(1, 'rgba(0,0,0,0)');
      shG.fillStyle = shGr; shG.fillRect(0, 0, 128, 128);
      var shTex = new T.CanvasTexture(shCv);
      function shadow(w, d, x, z, op) {
        var m = new T.Mesh(new T.PlaneGeometry(w, d),
          new T.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false, opacity: op || 0.9 }));
        m.rotation.x = -Math.PI / 2; m.position.set(x, 0.009, z); scene.add(m);
      }
      /* 地毯：米灰底 + 一圈深色包边 + 织纹，纯色平面在地上像贴纸 */
      var rugCv = document.createElement('canvas'); rugCv.width = rugCv.height = 128;
      var rg = rugCv.getContext('2d');
      rg.fillStyle = '#a99c87'; rg.fillRect(0, 0, 128, 128);
      rg.globalAlpha = 0.07; rg.strokeStyle = '#6f6555'; rg.lineWidth = 1;
      for (var ry2 = 0; ry2 < 128; ry2 += 2) { rg.beginPath(); rg.moveTo(0, ry2); rg.lineTo(128, ry2); rg.stroke(); }
      rg.globalAlpha = 1;
      rg.strokeStyle = '#8b7f6b'; rg.lineWidth = 5; rg.strokeRect(6, 6, 116, 116);
      rg.strokeStyle = '#c4b9a5'; rg.lineWidth = 1.5; rg.strokeRect(11, 11, 106, 106);
      var rugTex = new T.CanvasTexture(rugCv);
      if (T.sRGBEncoding !== undefined) rugTex.encoding = T.sRGBEncoding;
      F.rug = new T.MeshStandardMaterial({ map: rugTex, roughness: 0.96, metalness: 0 });
      function rug(w, d, x, z) {
        var m = new T.Mesh(new T.PlaneGeometry(w, d), F.rug);
        m.rotation.x = -Math.PI / 2; m.position.set(x, 0.012, z);
        m.receiveShadow = true; scene.add(m);
      }
      function chair(x, z, ry) {
        var g = new T.Group();
        var s1 = rbox(0.44, 0.07, 0.42, 0.03, F.fab2); s1.position.y = 0.44; g.add(s1);
        var b1 = rbox(0.44, 0.46, 0.07, 0.03, F.fab2); b1.position.set(0, 0.67, -0.19); g.add(b1);
        [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]].forEach(function (p) {
          var l1 = new T.Mesh(new T.BoxGeometry(0.045, 0.43, 0.045), F.wood);
          l1.position.set(p[0], 0.215, p[1]); g.add(l1);
        });
        g.position.set(x, 0, z); g.rotation.y = ry || 0;
        g.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        scene.add(g);
      }

      var RY = opt.room || '';
      if (RY === 'living') {
        rug(2.6, 1.9, -0.15, 0.55);
        /* 沙发靠后墙正对镜头，茶几在中间，电视上右墙 */
        sofa(-0.15, -D2 + 0.62, 0);
        bx(0.88, 0.04, 0.46, -0.15, 0.17, 0.10, F.lwood);
        cy(0.03, 0.03, 0.20, -0.58, 0.28, -0.16, F.dark, 10);
        cy(0.03, 0.03, 0.20, 0.28, 0.28, -0.16, F.dark, 10);
        cy(0.03, 0.03, 0.20, -0.58, 0.28, 0.36, F.dark, 10);
        cy(0.03, 0.03, 0.20, 0.28, 0.28, 0.36, F.dark, 10);
        /* 茶几上的两本书 + 一只陶碗，让台面不像一块光板 */
        bx(0.26, 0.028, 0.19, -0.42, 0.415, 0.06, F.pillow, 0.16);
        bx(0.23, 0.026, 0.17, -0.41, 0.442, 0.045, F.throwB, -0.10);
        cy(0.075, 0.05, 0.055, 0.16, 0.415, 0.12, F.ceramic, 20);
        /* 电视柜 + 电视（右墙） */
        bx(0.36, 0.38, 1.90, W2 - 0.22, 0.28, -0.30, F.lwood);
        bx(0.05, 0.72, 1.22, W2 - 0.05, 1.14, -0.30, F.dark);
        plant(-W2 + 0.40, -D2 + 0.42, 1.0);
        art(0.92, 0.62, -0.15, 1.84, -D2 + 0.03);
        curtains();
        shadow(2.6, 1.35, -0.15, -D2 + 0.62, 0.95);
        shadow(1.35, 0.85, -0.15, 0.10, 0.8);
        shadow(0.75, 2.2, W2 - 0.22, -0.30, 0.7);
      } else if (RY === 'bedroom') {
        bed(-0.10, -D2 + 1.06, 0);
        bx(0.46, 0.44, 0.42, -1.30, 0.22, -D2 + 0.28, F.wood);
        bx(0.46, 0.44, 0.42, 1.06, 0.22, -D2 + 0.28, F.wood);
        bx(0.58, 2.05, 1.30, W2 - 0.30, 1.03, 0.55, F.lwood);
        bx(0.02, 2.00, 0.014, W2 - 0.605, 1.03, 0.55, F.wood);
        tableLamp(-1.30, 0.44, -D2 + 0.28);
        tableLamp(1.06, 0.44, -D2 + 0.28);
        art(1.00, 0.62, -0.10, 1.90, -D2 + 0.03);
        curtains();
        rug(1.9, 1.30, -0.35, 0.80);
        shadow(2.1, 2.4, -0.10, -D2 + 1.06, 0.95);
        shadow(0.62, 0.62, -1.30, -D2 + 0.28, 0.6);
        shadow(0.62, 0.62, 1.06, -D2 + 0.28, 0.6);
        shadow(0.85, 1.55, W2 - 0.30, 0.55, 0.7);
      } else if (RY === 'dining') {
        bx(1.35, 0.06, 0.92, 0, 0.74, -0.72, F.lwood);
        [[-0.55, -1.10], [0.55, -1.10], [-0.55, -0.34], [0.55, -0.34]].forEach(function (p) {
          bx(0.07, 0.72, 0.07, p[0], 0.36, p[1], F.wood);
        });
        chair(-1.02, -0.72, -Math.PI / 2);
        chair(1.02, -0.72, Math.PI / 2);
        chair(0, -1.36, Math.PI);
        chair(0, -0.08, 0);
        bx(Math.min(1.5, W - 1.1), 0.82, 0.36, -W2 + 0.60, 0.41, -D2 + 0.22, F.lwood);
        plant(W2 - 0.36, -D2 + 0.44, 0.95);
        shadow(1.8, 1.5, 0, -0.72, 0.95);
        shadow(0.55, 0.55, -1.02, -0.72, 0.5);
        shadow(0.55, 0.55, 1.02, -0.72, 0.5);
        shadow(0.55, 0.55, 0, -1.36, 0.5);
        shadow(0.55, 0.55, 0, -0.08, 0.5);
      } else if (RY === 'kitchen') {
        var cw = Math.max(1.4, W - 1.45);
        bx(cw, 0.84, 0.60, -W2 + cw / 2 + 0.12, 0.42, -D2 + 0.31, F.white);
        bx(cw + 0.06, 0.05, 0.64, -W2 + cw / 2 + 0.12, 0.865, -D2 + 0.31, F.dark);
        bx(cw, 0.70, 0.34, -W2 + cw / 2 + 0.12, 1.86, -D2 + 0.18, F.white);
        bx(0.42, 0.03, 0.34, -W2 + cw * 0.6, 0.90, -D2 + 0.30, F.dark);
        cy(0.02, 0.02, 0.26, -W2 + cw * 0.6, 1.00, -D2 + 0.16, F.dark, 10);
        bx(0.62, 1.78, 0.66, W2 - 0.38, 0.89, 0.30, F.white);
        bx(0.02, 1.70, 0.02, W2 - 0.06, 0.95, 0.62, F.dark);
        cy(0.05, 0.05, 0.02, W2 - 0.38, 1.20, 0.30, F.dark, 12);
        shadow(cw + 0.5, 1.0, -W2 + cw / 2 + 0.12, -D2 + 0.31, 0.6);
        shadow(0.85, 0.9, W2 - 0.38, 0.30, 0.6);
      } else if (RY === 'bath') {
        bx(0.92, 0.80, 0.48, -0.42, 0.40, -D2 + 0.24, F.lwood);
        bx(0.95, 0.10, 0.50, -0.42, 0.85, -D2 + 0.24, F.white);
        cy(0.17, 0.14, 0.10, -0.42, 0.92, -D2 + 0.24, F.white, 24);
        bx(0.78, 0.66, 0.03, -0.42, 1.52, -D2 + 0.035, F.mirror);
        bx(0.38, 0.40, 0.52, W2 - 0.36, 0.20, -D2 + 0.55, F.white);
        bx(0.38, 0.34, 0.18, W2 - 0.36, 0.55, -D2 + 0.36, F.white);
        bx(0.02, 2.00, 0.92, -W2 + 0.95, 1.00, 0.85, F.glass);
        cy(0.012, 0.012, 0.30, -W2 + 0.26, 2.14, 0.52, F.dark, 8);
        bx(0.20, 0.02, 0.20, -W2 + 0.36, 2.26, 0.52, F.dark);
        bx(0.70, 0.02, 0.30, -0.42, 1.30, -D2 + 0.18, F.dark);
        shadow(1.2, 0.8, -0.42, -D2 + 0.24, 0.6);
        shadow(0.6, 0.75, W2 - 0.36, -D2 + 0.55, 0.55);
      } else if (RY === 'balcony') {
        bx(0.62, 0.86, 0.60, -W2 + 0.42, 0.43, -D2 + 0.34, F.white);
        var drum = new T.Mesh(new T.CircleGeometry(0.19, 26), F.dark);
        drum.position.set(-W2 + 0.42, 0.50, -D2 + 0.645); scene.add(drum);
        plant(W2 - 0.45, -D2 + 0.40, 1.15);
        plant(0.40, D2 - 0.40, 0.85);
        bx(0.40, 0.05, 0.40, 0.55, 0.42, -0.10, F.lwood);
        bx(0.04, 0.42, 0.04, 0.55, 0.21, -0.26, F.dark);
        bx(0.40, 0.44, 0.04, 0.55, 0.66, -0.28, F.lwood);
        var bar = cy(0.012, 0.012, Math.min(1.5, W - 0.9), 0, 1.86, -0.10, F.dark, 8);
        bar.rotation.z = Math.PI / 2;
        bx(0.42, 0.28, 0.02, -0.55, 1.55, -0.10, F.cream);
        shadow(1.0, 1.0, -W2 + 0.42, -D2 + 0.50, 0.7);
        shadow(0.6, 0.6, 0.55, -0.10, 0.5);
      } else if (RY === 'hall') {
        bx(1.04, 1.02, 0.36, -0.38, 0.51, -D2 + 0.20, F.lwood);
        bx(0.70, 1.16, 0.04, 0.62, 1.50, -D2 + 0.035, F.mirror);
        bx(0.34, 0.09, 0.90, W2 - 0.32, 0.44, 0.55, F.wood);
        bx(0.30, 0.42, 0.06, W2 - 0.32, 0.21, 0.16, F.dark);
        bx(0.30, 0.42, 0.06, W2 - 0.32, 0.21, 0.94, F.dark);
        rug(0.90, 1.7, -0.10, 0.60);
        plant(W2 - 0.32, D2 - 0.42, 0.8);
        shadow(1.5, 1.0, -0.38, -D2 + 0.40, 0.7);
        shadow(0.55, 1.15, W2 - 0.32, 0.55, 0.55);
      } else if (RY === 'study') {
        /* 书房 */
        bx(1.35, 0.05, 0.66, -0.30, 0.74, -D2 + 0.44, F.lwood);
        [[-0.90, -D2 + 0.20], [0.30, -D2 + 0.20], [-0.90, -D2 + 0.68], [0.30, -D2 + 0.68]].forEach(function (p) {
          bx(0.05, 0.72, 0.05, p[0], 0.36, p[1], F.wood);
        });
        bx(0.30, 0.26, 0.02, -0.60, 0.98, -D2 + 0.20, F.dark);
        bx(0.10, 0.02, 0.10, -0.60, 0.85, -D2 + 0.30, F.dark);
        chair(-0.30, -D2 + 0.95, Math.PI);
        bx(0.90, 1.95, 0.34, 0.95, 0.98, -D2 + 0.17, F.wood);
        for (var si = 0; si < 4; si++) {
          bx(0.86, 0.02, 0.30, 0.95, 0.30 + si * 0.44, -D2 + 0.18, F.lwood);
        }
        rug(1.3, 1.0, -0.45, 0.55);
        plant(-W2 + 0.42, D2 - 0.42, 0.85);
        shadow(1.7, 1.0, -0.30, -D2 + 0.44, 0.65);
        shadow(1.1, 0.65, 0.95, -D2 + 0.17, 0.6);
      }

      /* 灯光 */
      var amb = new T.AmbientLight(0xa9b8cf, 0.05); scene.add(amb);
      var hemi = new T.HemisphereLight(0xcfdcee, 0x9c9082, 0.16); scene.add(hemi);
      /* 窗光：从左窗斜射进房间，给出方向感和明暗过渡，并投软阴影 */
      var winLight = new T.DirectionalLight(0xdbe8f8, 0.55);
      winLight.position.set(-W2 - 1.6, winY + 1.1, winZ + 0.7);
      winLight.target.position.set(1.0, 0.1, 0.35);
      winLight.castShadow = false;
      winLight.shadow.mapSize.width = winLight.shadow.mapSize.height = 1024;
      var sc = winLight.shadow.camera;
      sc.left = -3.2; sc.right = 3.2; sc.top = 3.0; sc.bottom = -2.4; sc.near = 0.5; sc.far = 12;
      sc.updateProjectionMatrix();
      winLight.shadow.bias = -0.0006;
      winLight.shadow.normalBias = 0.02;
      winLight.shadow.radius = 3;
      scene.add(winLight.target); scene.add(winLight);

      var lampLight = new T.PointLight(TEMPS[1], 0, 5.0, 2);
      lampLight.castShadow = true;
      lampLight.shadow.mapSize.width = lampLight.shadow.mapSize.height = 1024;
      lampLight.shadow.camera.near = 0.12;
      lampLight.shadow.camera.far = 9;
      lampLight.shadow.bias = -0.0014;
      lampLight.shadow.normalBias = 0.02;
      scene.add(lampLight);
      var bounce = new T.PointLight(TEMPS[1], 0, 3.0, 2); scene.add(bounce);

      var pool = new T.Mesh(new T.CircleGeometry(1, 48),
        new T.MeshBasicMaterial({ map: radialTexture(T, false), transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, color: TEMPS[1] }));
      pool.rotation.x = -Math.PI / 2; pool.position.y = 0.013; scene.add(pool);

      var glow = new T.Sprite(new T.SpriteMaterial({ map: radialTexture(T, true), transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, color: TEMPS[1] }));
      scene.add(glow);

      /* 灯打在墙上的光晕：没有实时阴影时，靠这层柔光把「灯真的亮着」做出来。
         光打在墙上那块亮斑，是照片里最能说明问题的东西。 */
      var washTex = radialTexture(T, false);
      var wallWash = new T.Mesh(new T.PlaneGeometry(1, 1),
        new T.MeshBasicMaterial({ map: washTex, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, color: TEMPS[1] }));
      wallWash.position.set(0, 1.7, -D2 + 0.012); wallWash.scale.set(Math.min(3.6, W), Math.min(2.4, H * 0.9), 1); scene.add(wallWash);
      var ceilWash = new T.Mesh(new T.PlaneGeometry(1, 1),
        new T.MeshBasicMaterial({ map: washTex, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, color: TEMPS[1] }));
      ceilWash.rotation.x = Math.PI / 2; ceilWash.position.set(0, H - 0.012, -0.5);
      ceilWash.scale.set(1.9, 1.9, 1); scene.add(ceilWash);

      /* 落地/台灯脚下的接触阴影：有没有这一圈，决定灯是「放」在地上还是「飘」在地上 */
      var contactCv = document.createElement('canvas'); contactCv.width = contactCv.height = 128;
      var contactCg = contactCv.getContext('2d');
      var cgr = contactCg.createRadialGradient(64, 64, 0, 64, 64, 64);
      cgr.addColorStop(0, 'rgba(0,0,0,0.58)');
      cgr.addColorStop(0.45, 'rgba(0,0,0,0.22)');
      cgr.addColorStop(1, 'rgba(0,0,0,0)');
      contactCg.fillStyle = cgr; contactCg.fillRect(0, 0, 128, 128);
      var contact = new T.Mesh(new T.CircleGeometry(1, 40),
        new T.MeshBasicMaterial({ map: new T.CanvasTexture(contactCv), transparent: true, depthWrite: false, opacity: 0 }));
      contact.rotation.x = -Math.PI / 2; contact.position.set(0, 0.012, 0); scene.add(contact);
      function showContact(x, z, r) {
        contact.position.set(x, 0.012, z);
        contact.scale.set(r, r, 1);
        contact.material.opacity = 1;
      }

      var lampRoot = new T.Group(); scene.add(lampRoot);
      var kind = opt.kind || '', pos = opt.pos || 'ceiling';
      if (pos === 'floor') { pitch = -0.035; look(); }
      else if (pos === 'table') { pitch = -0.075; look(); }
      else if (pos === 'wall') { pitch = 0.04; look(); }
      var lampZ = -0.90;
      var lightPos = new T.Vector3(0, H - 0.22, lampZ);
      var emissives = [], billboards = [];

      /* ---- 实景合成：抠掉白底，把商品图做成朝向镜头的灯体 ---- */
      function keyWhite(img) {
        var maxS = 720;
        var sc = Math.min(1, maxS / Math.max(img.width, img.height));
        var w = Math.max(1, Math.round(img.width * sc)), h = Math.max(1, Math.round(img.height * sc));
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var g = c.getContext && c.getContext('2d');
        if (!g) return null;
        g.drawImage(img, 0, 0, w, h);
        var id = g.getImageData(0, 0, w, h), d = id.data;
        var i, o, r, gg, b, mn, mx, x, y, n = w * h;

        /* 白底判定：四边一圈绝大多数是接近纯白的无彩色像素 */
        var bc = 0, bt = 0;
        for (i = 0; i < w; i++) {
          bt += 2;
          o = i * 4; mn = Math.min(d[o], d[o + 1], d[o + 2]); mx = Math.max(d[o], d[o + 1], d[o + 2]);
          if (mn >= 228 && mx - mn <= 16) bc++;
          o = ((h - 1) * w + i) * 4; mn = Math.min(d[o], d[o + 1], d[o + 2]); mx = Math.max(d[o], d[o + 1], d[o + 2]);
          if (mn >= 228 && mx - mn <= 16) bc++;
        }
        for (i = 0; i < h; i++) {
          bt += 2;
          o = (i * w) * 4; mn = Math.min(d[o], d[o + 1], d[o + 2]); mx = Math.max(d[o], d[o + 1], d[o + 2]);
          if (mn >= 228 && mx - mn <= 16) bc++;
          o = (i * w + w - 1) * 4; mn = Math.min(d[o], d[o + 1], d[o + 2]); mx = Math.max(d[o], d[o + 1], d[o + 2]);
          if (mn >= 228 && mx - mn <= 16) bc++;
        }
        if (!bt || bc / bt < 0.80) return null;

        /* 白色区做连通域：只有和画布边缘连通的白色才算背景，
           灯体内部的白色（白亚克力罩、白灯盘）必须留下来 */
        var white = new Uint8Array(n), bg = new Uint8Array(n);
        for (i = 0; i < n; i++) {
          o = i * 4; mn = Math.min(d[o], d[o + 1], d[o + 2]); mx = Math.max(d[o], d[o + 1], d[o + 2]);
          white[i] = (mn >= 226 && mx - mn <= 26) ? 1 : 0;
        }
        var stack = new Int32Array(n), sp = 0, k, px, py;
        function push(idx) { if (!bg[idx] && white[idx]) { bg[idx] = 1; stack[sp++] = idx; } }
        for (x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
        for (y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
        while (sp > 0) {
          k = stack[--sp];
          px = k % w; py = (k - px) / w;
          if (px > 0) push(k - 1);
          if (px < w - 1) push(k + 1);
          if (py > 0) push(k - w);
          if (py < h - 1) push(k + w);
        }

        /* 边缘一像素羽化，避免锯齿 */
        var alpha = new Uint8Array(n);
        for (i = 0; i < n; i++) alpha[i] = bg[i] ? 0 : 255;
        for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
          i = y * w + x;
          if (!alpha[i]) continue;
          if ((x > 0 && bg[i - 1]) || (x < w - 1 && bg[i + 1]) ||
              (y > 0 && bg[i - w]) || (y < h - 1 && bg[i + w])) alpha[i] = 168;
        }
        for (i = 0; i < n; i++) d[i * 4 + 3] = alpha[i];

        var x0 = w, y0 = h, x1 = -1, y1 = -1, kept = 0;
        for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
          if (alpha[y * w + x] > 40) {
            kept++;
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
        }
        if (x1 < 0) return null;
        var cov = kept / n;
        var bwid = (x1 - x0 + 1) / w, bhei = (y1 - y0 + 1) / h;
        if (cov < 0.05 || cov > 0.80 || bwid < 0.12 || bhei < 0.12) return null;
        if (x0 <= 1 || y0 <= 1 || x1 >= w - 2 || y1 >= h - 2) return null;
        /* 抠出来如果是一整块方方正正的矩形，那它其实是一张带白边的实景照，
           不是白底棚拍的单品——这种照片贴进房间会变成墙上的一块白卡片。 */
        var fill = kept / ((x1 - x0 + 1) * (y1 - y0 + 1));
        if (fill > 0.88) return null;

        g.putImageData(id, 0, 0);
        var pad = 2;
        var cx = Math.max(0, x0 - pad), cy = Math.max(0, y0 - pad);
        var cw = Math.min(w, x1 + pad + 1) - cx, ch = Math.min(h, y1 + pad + 1) - cy;
        var out = document.createElement('canvas'); out.width = cw; out.height = ch;
        out.getContext('2d').drawImage(c, cx, cy, cw, ch, 0, 0, cw, ch);
        return { canvas: out, w: cw, h: ch };
      }

      var BOX = { ceiling: 0.70, pendant: 0.56, wall: 0.44, floor: 0.50, table: 0.36, spot: 0.18 };

      function photoLamp(img) {
        var cut;
        try { cut = keyWhite(img); } catch (e) { return false; }
        if (!cut) return false;

        var tex = new T.CanvasTexture(cut.canvas);
        if ('sRGBEncoding' in T) tex.encoding = T.sRGBEncoding;
        tex.minFilter = T.LinearFilter;
        var mat = new T.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.22, side: T.DoubleSide });
        var w = BOX[pos] || 0.45, h = w * (cut.h / cut.w);
        var mesh = new T.Mesh(new T.PlaneGeometry(w, h), mat);
        billboards.push(mesh);
        lampRoot.add(mesh);

        var cy;
        if (pos === 'ceiling') {
          cy = H - h / 2 - 0.015;
          mesh.position.set(0, cy, lampZ);
          lightPos.set(0, H - 0.18, lampZ);
          glow.position.set(0, cy, lampZ); glow.scale.set(w * 1.45, w * 0.78, 1); glow.visible = false;
          pool.position.set(0, 0.013, lampZ); pool.scale.set(w * 2.1, w * 2.1, 1);
        } else if (pos === 'pendant') {
          var top = H, drop = Math.min(1.05, h + 0.45);
          cy = top - drop;
          mesh.position.set(0, cy, lampZ);
          var cord = new T.Mesh(new T.CylinderGeometry(0.0055, 0.0055, Math.max(0.05, drop - h / 2), 8),
            new T.MeshBasicMaterial({ color: 0x6b6259 }));
          cord.position.set(0, (top + cy + h / 2) / 2, lampZ);
          lampRoot.add(cord);
          lightPos.set(0, cy - 0.06, lampZ);
          glow.position.set(0, cy, lampZ); glow.scale.set(w * 1.1, w * 1.1, 1);
          pool.position.set(0, 0.013, lampZ); pool.scale.set(w * 2.6, w * 2.6, 1);
        } else if (pos === 'wall') {
          cy = 1.72;
          mesh.position.set(0.05, cy, -D2 + 0.045);
          lightPos.set(0.05, cy, -D2 + 0.66);
          glow.position.set(0.05, cy, -D2 + 0.07); glow.scale.set(w * 1.5, w * 1.5, 1);
          pool.position.set(0.05, 0.013, -D2 + 0.7); pool.scale.set(w * 3.2, w * 3.2, 1);
        } else if (pos === 'floor') {
          cy = 0.86;
          mesh.position.set(0.50, cy, -0.62);
          lightPos.set(0.50, Math.max(0.55, cy + h * 0.28), -0.62);
          glow.position.set(0.50, lightPos.y, -0.62); glow.scale.set(w * 1.1, w * 1.1, 1);
          pool.position.set(0.50, 0.013, -0.40); pool.scale.set(w * 2.4, w * 2.4, 1);
          showContact(0.50, -0.62, 0.52);
        } else if (pos === 'table') {
          cy = 0.80;
          mesh.position.set(0.52, cy, -0.58);
          lightPos.set(0.52, cy + h * 0.22, -0.58);
          glow.position.set(0.52, cy, -0.58); glow.scale.set(w * 1.2, w * 1.2, 1);
          pool.position.set(0.5, 0.013, -0.38); pool.scale.set(w * 2.4, w * 2.4, 1);
          showContact(0.52, -0.58, 0.4);
        } else {
          cy = H - h / 2 - 0.005;
          mesh.position.set(0, cy, lampZ);
          lightPos.set(0, H - 0.18, lampZ);
          glow.position.set(0, cy, lampZ); glow.scale.set(w * 3.0, w * 1.4, 1);
          pool.position.set(0, 0.013, lampZ); pool.scale.set(w * 2.0, w * 2.0, 1);
        }
        return true;
      }

      /* ---- 3D 灯体（抠不干净的图才用） ---- */
      function genericLamp(colorHex) {
        var metal = new T.MeshStandardMaterial({ color: colorHex, roughness: 0.45, metalness: 0.35 });
        var soft = new T.MeshStandardMaterial({ color: colorHex, roughness: 0.75, metalness: 0.1 });
        var diff = new T.MeshBasicMaterial({ color: TEMPS[1] });
        emissives.push(diff);
        var g = new T.Group(), m, j;

        function cord(top, bot, z) {
          var c = new T.Mesh(new T.CylinderGeometry(0.006, 0.006, Math.max(0.04, top - bot), 8),
            new T.MeshStandardMaterial({ color: 0xb6ac9d, roughness: 0.85 }));
          c.position.set(0, (top + bot) / 2, z || lampZ); g.add(c);
        }

        if (pos === 'ceiling') {
          if (kind === '风扇灯') {
            m = new T.Mesh(new T.CylinderGeometry(0.24, 0.26, 0.12, 40), metal);
            m.position.set(0, H - 0.07, lampZ); g.add(m);
            for (j = 0; j < 3; j++) {
              var bl = new T.Mesh(new T.BoxGeometry(0.62, 0.012, 0.13), soft);
              bl.position.set(0, H - 0.13, lampZ);
              bl.rotation.y = j * Math.PI * 2 / 3;
              bl.translateX(0.42);
              g.add(bl);
            }
          } else {
            m = new T.Mesh(new T.CylinderGeometry(0.33, 0.35, 0.085, 44), soft);
            m.position.set(0, H - 0.043, lampZ); g.add(m);
            var d1 = new T.Mesh(new T.CylinderGeometry(0.30, 0.30, 0.012, 44), diff);
            d1.position.set(0, H - 0.09, lampZ); g.add(d1);
          }
          lightPos.set(0, H - 0.16, lampZ);
          glow.position.set(0, H - 0.1, lampZ); glow.scale.set(1.4, 0.62, 1);
          pool.position.set(0, 0.013, lampZ); pool.scale.set(1.3, 1.3, 1);
        } else if (pos === 'spot') {
          m = new T.Mesh(new T.CylinderGeometry(0.075, 0.075, 0.1, 28), soft);
          m.position.set(0, H - 0.05, lampZ); g.add(m);
          var d2m = new T.Mesh(new T.CylinderGeometry(0.062, 0.062, 0.012, 28), diff);
          d2m.position.set(0, H - 0.101, lampZ); g.add(d2m);
          lightPos.set(0, H - 0.16, lampZ);
          glow.position.set(0, H - 0.12, lampZ); glow.scale.set(0.7, 0.4, 1);
          pool.position.set(0, 0.013, lampZ); pool.scale.set(0.9, 0.9, 1);
        } else if (pos === 'pendant') {
          var ring = /圈形/.test(kind);
          if (ring) {
            m = new T.Mesh(new T.TorusGeometry(0.42, 0.035, 16, 60), diff);
            m.rotation.x = Math.PI / 2; m.position.set(0, 1.9, lampZ); g.add(m);
            cord(H, 1.94);
            lightPos.set(0, 1.88, lampZ);
            glow.position.set(0, 1.88, lampZ); glow.scale.set(1.0, 1.0, 1);
          } else if (/水晶|全铜|艺术/.test(kind)) {
            /* 枝形吊灯：中柱 + 三臂 + 吊坠 */
            m = new T.Mesh(new T.CylinderGeometry(0.03, 0.05, 0.5, 16), metal);
            m.position.set(0, 2.05, lampZ); g.add(m);
            cord(H, 2.3);
            for (j = 0; j < 3; j++) {
              var arm = new T.Mesh(new T.BoxGeometry(0.42, 0.02, 0.02), metal);
              arm.position.set(0, 1.82, lampZ); arm.rotation.y = j * Math.PI * 2 / 3;
              arm.translateX(0.21); g.add(arm);
            }
            for (j = 0; j < 6; j++) {
              var a = j / 6 * Math.PI * 2, r = 0.2 + (j % 2) * 0.2;
              var bulb2 = new T.Mesh(new T.SphereGeometry(0.045, 14, 10), diff);
              bulb2.position.set(Math.cos(a) * r, 1.78, lampZ + Math.sin(a) * r);
              g.add(bulb2);
            }
            lightPos.set(0, 1.82, lampZ);
            glow.position.set(0, 1.82, lampZ); glow.scale.set(1.0, 1.0, 1);
          } else {
            m = new T.Mesh(new T.CylinderGeometry(0.16, 0.33, 0.33, 40, 1, true),
              new T.MeshStandardMaterial({ color: colorHex, roughness: 0.6, metalness: 0.2, side: T.DoubleSide }));
            m.position.set(0, 1.95, lampZ); g.add(m);
            var bulb = new T.Mesh(new T.SphereGeometry(0.1, 24, 16), diff);
            bulb.position.set(0, 1.83, lampZ); g.add(bulb);
            cord(H, 2.12);
            lightPos.set(0, 1.84, lampZ);
            glow.position.set(0, 1.84, lampZ); glow.scale.set(0.85, 0.85, 1);
          }
          pool.position.set(0, 0.013, lampZ); pool.scale.set(1.0, 1.0, 1);
        } else if (pos === 'wall') {
          m = new T.Mesh(new T.CylinderGeometry(0.09, 0.02, 0.22, 24, 1, true), soft);
          m.rotation.z = Math.PI / 2;
          m.position.set(-0.9, 1.66, -D2 + 0.14); g.add(m);
          var s2 = new T.Mesh(new T.SphereGeometry(0.05, 16, 12), diff);
          s2.position.set(-0.9, 1.6, -D2 + 0.2); g.add(s2);
          lightPos.set(-0.9, 1.58, -D2 + 0.32);
          glow.position.set(-0.9, 1.56, -D2 + 0.2); glow.scale.set(0.7, 0.7, 1);
          pool.position.set(-0.55, 0.013, -D2 + 0.9); pool.scale.set(0.72, 0.72, 1);
        } else if (pos === 'floor') {
          m = new T.Mesh(new T.CylinderGeometry(0.02, 0.02, 1.25, 12), metal);
          m.position.set(0.50, 0.63, -0.55); g.add(m);
          var base = new T.Mesh(new T.CylinderGeometry(0.16, 0.17, 0.03, 32), metal);
          base.position.set(0.50, 0.02, -0.55); g.add(base);
          var shd = new T.Mesh(new T.CylinderGeometry(0.15, 0.24, 0.26, 32, 1, true),
            new T.MeshStandardMaterial({ color: colorHex, roughness: 0.7, side: T.DoubleSide }));
          shd.position.set(0.50, 1.38, -0.55); g.add(shd);
          var b2 = new T.Mesh(new T.SphereGeometry(0.06, 16, 12), diff);
          b2.position.set(0.50, 1.3, -0.55); g.add(b2);
          lightPos.set(0.50, 1.34, -0.55);
          glow.position.set(0.50, 1.3, -0.55); glow.scale.set(0.8, 0.8, 1);
          pool.position.set(0.4, 0.013, -0.35); pool.scale.set(0.75, 0.75, 1);
          showContact(0.50, -0.55, 0.5);
        } else {
          /* 台灯总得放在什么上面：一张很矮的圆边几，不是家具，只是让灯不悬空 */
          var pl = new T.Mesh(new T.CylinderGeometry(0.26, 0.24, 0.52, 32),
            new T.MeshStandardMaterial({ color: 0x9a7f5f, roughness: 0.55, metalness: 0.05 }));
          pl.position.set(0.34, 0.26, -1.02); g.add(pl);
          m = new T.Mesh(new T.CylinderGeometry(0.09, 0.22, 0.26, 32, 1, true),
            new T.MeshStandardMaterial({ color: colorHex, roughness: 0.72, side: T.DoubleSide }));
          m.position.set(0.34, 0.64, -1.02); g.add(m);
          var b3 = new T.Mesh(new T.SphereGeometry(0.055, 16, 12), diff);
          b3.position.set(0.34, 0.56, -1.02); g.add(b3);
          lightPos.set(0.34, 0.59, -1.02);
          glow.position.set(0.34, 0.57, -1.02); glow.scale.set(0.6, 0.6, 1);
          pool.position.set(0.30, 0.013, -0.82); pool.scale.set(0.62, 0.62, 1);
          showContact(0.34, -1.02, 0.42);
        }
        /* 灯体投影：壁灯/落地灯/台灯打出的影子，是「真的灯」最快的证据 */
        g.traverse(function (o) {
          if (o.isMesh) { o.castShadow = true; if (o.material === diff) o.castShadow = false; }
        });
        lampRoot.add(g);
      }

      if (opt.strip) {
        var tubeMat = new T.MeshBasicMaterial({ color: TEMPS[1] });
        emissives.push(tubeMat);
        var tube = new T.Mesh(new T.BoxGeometry(W * 0.72, 0.03, 0.03), tubeMat);
        tube.position.set(0, H - 0.05, -D2 + 0.26); lampRoot.add(tube);
        var tb2 = tube.clone(); tb2.position.z = D2 - 0.26; lampRoot.add(tb2);
        var tb3 = new T.Mesh(new T.BoxGeometry(0.03, 0.03, D * 0.58), tubeMat);
        tb3.position.set(-W2 + 0.34, H - 0.05, -0.2); lampRoot.add(tb3);
        lightPos.set(0, H - 0.32, -0.4);
        glow.position.set(0, H - 0.12, -D2 + 0.26); glow.scale.set(3.0, 0.6, 1);
        pool.position.set(0, 0.013, -0.4); pool.scale.set(1.6, 1.6, 1);
      } else if (opt.kind) {
        /* 灯体一律用 3D 几何体（按品类建模 + 取商品图主色）。
           商品图是白底棚拍或带墙/窗帘的实景照，抠不干净的照片贴进房间比示意灯更假，
           所以这里不贴商品图，只用它定颜色。 */
        var img = new Image();
        img.onload = function () {
          var ok = false;
          try { ok = photoLamp(img); } catch (e) { ok = false; }
          if (!ok) {
            try { genericLamp(mainColor(img)); } catch (e2) { try { genericLamp(0xd9d2c6); } catch (e3) {} }
          }
          syncLight(); apply(ti, true);
        };
        img.onerror = function () {
          try { genericLamp(0xd9d2c6); } catch (e) {}
          syncLight(); apply(ti, true);
        };
        img.src = opt.img;
      }

            /* 各类灯的照度：点位离墙越近，强度越要压，否则光斑过曝、外面死黑 */
      var INTS = { ceiling: 3.6, pendant: 3.6, spot: 2.6, wall: 3.0, floor: 3.4, table: 3.2 };
      var on = !!opt.on, ti = opt.t | 0;
      if (ti < 0 || ti > 2) ti = 1;
      var curInt = 0, wantInt = 0, curPool = 0, wantPool = 0;
      /* 同样 3.6 的强度，在 4.2 米的大客厅里会显得偏暗，按地面面积放大 */
      var LSC = Math.max(0.9, Math.min(2.0, (W * D) / (3.6 * 3.3)));

      function syncLight() {
        lampLight.position.copy(lightPos);
        bounce.position.set(lightPos.x, Math.max(0.25, lightPos.y * 0.35), lightPos.z);
        wallWash.position.set(lightPos.x, Math.min(H - 0.55, lightPos.y + 0.1), -D2 + 0.012);
        ceilWash.position.set(lightPos.x, H - 0.012, lightPos.z);
        /* 吊在顶上/吸顶的灯，光洒在天花板上；落地/台灯才在墙上留光斑 */
        ceilWash.visible = (pos !== 'wall');
        wallWash.visible = (pos !== 'ceiling' && pos !== 'pendant' && pos !== 'spot');
        ceilWash.scale.set(pos === 'ceiling' || pos === 'pendant' ? 2.6 : 1.9, pos === 'ceiling' || pos === 'pendant' ? 2.6 : 1.9, 1);
      }
      function apply(t, instant) {
        if (t >= 0) ti = t;
        var c = TEMPS[ti];
        lampLight.color.setHex(c);
        bounce.color.setHex(c);
        pool.material.color.setHex(c);
        glow.material.color.setHex(c);
        wallWash.material.color.setHex(c);
        ceilWash.material.color.setHex(c);
        lampRoot.traverse(function (o) {
          if (o.isMesh && o.material && o.material.isMeshStandardMaterial && o.material.roughness >= 0.6) {
            o.material.emissive.setHex(c);
            o.material.emissiveIntensity = on ? 0.30 : 0;
          }
        });
        for (var i = 0; i < emissives.length; i++) emissives[i].color.setHex(c);
        amb.intensity = on ? 0.045 : 0.10;
        hemi.intensity = on ? 0.14 : 0.36;
        winLight.intensity = on ? (RT.bright ? 0.34 : 0.26) : (RT.bright ? 0.86 : 0.62);
        wantInt = on ? (INTS[pos] || 1.55) * LSC : 0;
        wantPool = on ? 0.30 : 0;
        if (instant) { curInt = wantInt; curPool = wantPool; }
      }
      apply(ti, true);
      syncLight();

      /* 拖动换角度 */
      var drag = null, dom = renderer.domElement;
      dom.addEventListener('pointerdown', function (e) {
        drag = { x: e.clientX, y: e.clientY, yaw: yaw, pitch: pitch };
        try { dom.setPointerCapture(e.pointerId); } catch (er) {}
      });
      dom.addEventListener('pointermove', function (e) {
        if (!drag) return;
        yaw = Math.max(-0.55, Math.min(1.05, drag.yaw - (e.clientX - drag.x) * 0.0032));
        pitch = Math.max(-0.22, Math.min(0.34, drag.pitch + (e.clientY - drag.y) * 0.0024));
        look();
      });
      dom.addEventListener('pointerup', function () { drag = null; });
      dom.addEventListener('pointercancel', function () { drag = null; });

      function resize() {
        var w = host.clientWidth || 360, h = host.clientHeight || 270;
        renderer.setSize(w, h, false);
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
      }
      resize();
      var ro = null;
      if (window.ResizeObserver) { ro = new ResizeObserver(resize); ro.observe(host); }
      else window.addEventListener('resize', resize);

      var raf = 0, alive = true, clock = new T.Clock();
      function tick() {
        if (!alive) return;
        raf = requestAnimationFrame(tick);
        var kk = Math.min(1, clock.getDelta() * 5);
        curInt += (wantInt - curInt) * (0.22 + kk * 0.4);
        curPool += (wantPool - curPool) * (0.22 + kk * 0.4);
        lampLight.intensity = curInt;
        bounce.intensity = curInt * 0.18;
        pool.material.opacity = curPool;
        glow.material.opacity = curPool * 0.34;
        wallWash.material.opacity = curPool * 0.36;
        ceilWash.material.opacity = curPool * 0.42;
        for (var bi = 0; bi < billboards.length; bi++) billboards[bi].quaternion.copy(cam.quaternion);
        renderer.render(scene, cam);
      }
      tick();

      var handle = {
        setState: function (o, t) { on = !!o; apply(t, false); },
        dispose: function () {
          alive = false;
          cancelAnimationFrame(raf);
          if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
          scene.traverse(function (o) {
            if (o.geometry) o.geometry.dispose();
            if (o.material) {
              var m = o.material;
              if (m.map) m.map.dispose();
              if (m.bumpMap && m.bumpMap !== noise) m.bumpMap.dispose();
              m.dispose();
            }
          });
          if (noise) noise.dispose();
          renderer.dispose();
          try { renderer.forceContextLoss(); } catch (e) {}
          if (dom.parentNode) dom.parentNode.removeChild(dom);
        }
      };
      _cur = handle;
      return handle;
    });
  }

  window.HMJRoom = {
    mount: mount,
    /* 页面上的开关/色温按钮走这里，否则 3D 房间收不到状态 */
    setState: function (o, t) { if (_cur && _cur.setState) _cur.setState(o, t); },
    color: mainColor,
    dispose: function () { if (_cur) { try { _cur.dispose(); } catch (e) {} _cur = null; } }
  };
})();
