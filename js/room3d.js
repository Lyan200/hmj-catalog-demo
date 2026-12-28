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
    gr.addColorStop(0.00, '#c3bbae');
    gr.addColorStop(0.16, '#cac2b5');
    gr.addColorStop(0.55, '#cfc7ba');
    gr.addColorStop(1.00, '#bdb5a7');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 256);
    g.globalAlpha = 0.018;
    for (var q = 0; q < 260; q++) {
      g.fillStyle = Math.random() > 0.5 ? '#ffffff' : '#9b9384';
      g.fillRect(Math.random() * 128, Math.random() * 256, 1.6, 1.6);
    }
    g.globalAlpha = 1;
    var tex = new T.CanvasTexture(c);
    tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.repeat.set(4, 2.4);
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
        g.fillStyle = 'rgb(' + (124 + t * 26 | 0) + ',' + (105 + t * 22 | 0) + ',' + (84 + t * 19 | 0) + ')';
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
    g.fillStyle = mode === 'stone' ? '#c4c1b8' : '#cdcac3'; g.fillRect(0, 0, 512, 512);
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      var t = Math.random();
      var base = mode === 'stone'
        ? [205 + t * 22, 201 + t * 22, 191 + t * 20]
        : [234 + t * 14, 233 + t * 14, 229 + t * 13];
      g.fillStyle = 'rgb(' + (base[0] | 0) + ',' + (base[1] | 0) + ',' + (base[2] | 0) + ')';
      g.fillRect(x * cell + 1.6, y * cell + 1.6, cell - 3.2, cell - 3.2);
      g.globalAlpha = 0.055;
      for (var k = 0; k < 8; k++) {
        g.fillStyle = Math.random() > 0.5 ? '#ffffff' : '#8a8681';
        g.fillRect(x * cell + Math.random() * cell, y * cell + Math.random() * cell, 2.2, 2.2);
      }
      g.globalAlpha = 1;
    }
    g.strokeStyle = 'rgba(196,191,182,.9)'; g.lineWidth = 2.0;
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
    var S = 512, c = document.createElement('canvas'); c.width = c.height = S;
    var g = c.getContext('2d');
    /* 窗外是白天。之前那版把楼群画得太淡，透过窗只看到一片白，
       眼睛就把它当成墙上的灯箱。真实的窗：天空亮、远景是中灰蓝的实心块，
       楼与楼之间有清楚的分界，近处还有一层树冠压住地平线。 */
    var gr = g.createLinearGradient(0, 0, 0, S);
    gr.addColorStop(0, '#8fb2d2');
    gr.addColorStop(0.26, '#aecadd');
    gr.addColorStop(0.50, '#d6e1e4');
    gr.addColorStop(0.60, '#eef0e6');
    gr.addColorStop(0.72, '#eae4d4');
    gr.addColorStop(1, '#dcd6c6');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    /* 一处柔和的高光，别做成一个圆 */
    var sg = g.createRadialGradient(150, 70, 0, 150, 70, 230);
    sg.addColorStop(0, 'rgba(255,253,246,.55)');
    sg.addColorStop(0.55, 'rgba(255,250,238,.16)');
    sg.addColorStop(1, 'rgba(255,250,238,0)');
    g.fillStyle = sg; g.fillRect(0, 0, S, S);

    function rndOf(seed) { return function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }

    /* 一层楼群：实心色块 + 一层窗户点阵，远的一层偏亮、近的一层偏沉 */
    function towers(baseY, col, winCol, maxH, seed, lit) {
      var rnd = rndOf(seed), x = -20;
      while (x < S + 20) {
        var w = 34 + rnd() * 58, h = maxH * (0.34 + rnd() * 0.66);
        var top = baseY - h;
        g.fillStyle = col;
        g.fillRect(x, top, w, h + 8);
        /* 楼顶：简单的外檐或小杆，剪影才有高低变化 */
        if (rnd() > 0.55) g.fillRect(x + w * 0.42, top - 10, 2.4, 10);
        else if (rnd() > 0.5) g.fillRect(x + 2, top - 5, w - 4, 5);
        /* 窗户：一格一格的暗点，模糊看过去就是「有人住的楼」 */
        g.fillStyle = winCol;
        var cols = Math.max(2, Math.floor(w / 13));
        var rows = Math.max(2, Math.floor(h / 15));
        for (var i = 0; i < cols; i++) {
          for (var j = 0; j < rows; j++) {
            if ((i + j + seed) % 5 === 0) continue;
            g.fillRect(x + 5 + i * (w - 10) / cols, top + 8 + j * (h - 10) / rows, 4.5, 6);
          }
        }
        if (lit) { g.globalAlpha = 0.5; g.fillStyle = '#ffffff'; g.fillRect(x, top, 1.5, h + 8); g.globalAlpha = 1; }
        x += w + 3 + rnd() * 12;
      }
    }
    towers(318, '#b3c6d6', 'rgba(120,144,166,.20)', 96, 7, false);   /* 远：雾蓝 */
    towers(330, '#93a9bd', 'rgba(96,118,142,.34)', 132, 13, true);  /* 近：沉一档 */

    /* 近处一排树冠，压住地平线 */
    var rnd2 = rndOf(29);
    g.fillStyle = '#6f8a72';
    for (var t = 0; t < 26; t++) {
      var tx = -6 + t * 21 + rnd2() * 10, ty = 330 - rnd2() * 12, tr = 13 + rnd2() * 12;
      g.beginPath(); g.arc(tx, ty, tr, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#5f7a64';
    for (var t2 = 0; t2 < 18; t2++) {
      var ux = 4 + t2 * 30 + rnd2() * 12, uy = 342 - rnd2() * 10, ur = 10 + rnd2() * 10;
      g.beginPath(); g.arc(ux, uy, ur, 0, Math.PI * 2); g.fill();
    }
    /* 地平线一层薄雾，把树和楼压到地上，但别把整块画面糊白 */
    var fg = g.createLinearGradient(0, 300, 0, S);
    fg.addColorStop(0, 'rgba(232,228,214,0)');
    fg.addColorStop(1, 'rgba(226,220,206,.55)');
    g.fillStyle = fg; g.fillRect(0, 300, S, S - 300);
    /* 照片里的窗永远是过曝的：外面亮得发白、轮廓发虚。之前窗外画得太清楚，
       隔着窗框看像贴了一张插画，房间里其他东西也跟着「画」起来了。 */
    g.fillStyle = 'rgba(249,247,242,.40)'; g.fillRect(0, 0, S, 300);
    var tex = new T.CanvasTexture(c);
    if ('sRGBEncoding' in T) tex.encoding = T.sRGBEncoding;
    tex.anisotropy = 4;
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
      var TU0 = (typeof window !== 'undefined' && window.HMJ_TUNE) || {};
      if ('toneMapping' in renderer) { renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = TU0.exp != null ? TU0.exp : 0.88; }
      /* 窗光是唯一有方向的硬光，让它投软阴影：灯体、踢脚线、窗框在地面和墙上的
         那几道影子，比任何贴图都更像一张照片。 */
      /* 实时阴影：部分移动端 GPU/软件渲染器上深度贴图会整屏变黑，
         宁可不要影子也不能给一坨黑图，所以关掉，影子用贴花模拟。 */
      /* 实时阴影：先只开窗光一层（PCFSoft、2048），软件渲染器上实测不黑屏再保留；
         灯光的阴影随开灯状态走，没开灯时不投 */
      renderer.shadowMap.enabled = true;
      if ('PCFSoftShadowMap' in T) renderer.shadowMap.type = T.PCFSoftShadowMap;
      /* 软件渲染器（没有真 GPU 的环境）不跑实时阴影，别把一帧拖到几百毫秒 */
      try {
        var glx = renderer.getContext(), dbg = glx.getExtension('WEBGL_debug_renderer_info');
        var rname = dbg ? glx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : glx.getParameter(glx.RENDERER);
        if (/swiftshader|software|llvmpipe|basic render/i.test(String(rname))) renderer.shadowMap.enabled = false;
      } catch (e) {}
      renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
      host.appendChild(renderer.domElement);
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';

      /* 胶片颗粒 + 暗角：三维渲染干净得不像照片，压一层噪点立刻就「拍出来」了 */
      var grain = document.createElement('div');
      grain.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2;' +
        'background-image:radial-gradient(ellipse at 48% 44%,rgba(0,0,0,0) 58%,rgba(18,12,6,.13) 100%),' +
        'url("data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3"/><feColorMatrix type="saturate" values="0"/></filter><rect width="120" height="120" filter="url(%23n)" opacity="0.075"/></svg>') + '");' +
        'background-size:cover,120px 120px;mix-blend-mode:normal;opacity:.5';
      host.appendChild(grain);

      var scene = new T.Scene();
      scene.background = new T.Color(0x0d0a07);
      scene.environment = envTexture(T, renderer);

      /* 50mm 左右的视角。70° 会把人眼熟悉的内景拉成鱼眼盒子，一眼假 */
      /* 小房间（卫生间、阳台、过道）必须退得更远、镜头更广，否则只能拍到一面空墙 */
      var cam = new T.PerspectiveCamera(D < 2.7 ? 58 : 52, 1, 0.05, 40);
      cam.rotation.order = 'YXZ';
      /* 相机退到前墙外面：前墙是单面材质，从外面看不见，等于把房间剖开看 */
      cam.position.set(W * 0.14, Math.min(1.45, H * 0.52), D2 + (D < 2.7 ? 1.14 : D * 0.26));
      var yaw = D < 2.7 ? 0.13 : 0.24, pitch = D < 2.7 ? 0.030 : 0.020;
      /* 儿童房床左侧那条地面（放小帐篷的位置）在默认机位下正好被床沿切掉，
         镜头往左让半步，床和小帐篷都进画面，床尾右侧的衣柜仍在取景内 */
      if ((opt.room || '') === 'bedroom' && opt.rid === 'br3') {
        /* 儿童房：机位压低、略俯视。帐底在 55° 竖直视场里正好压在画布下沿，
           还叠着左下角「按住拖动」提示条；蹲低 + 俯角让帐篷连同地垫整个进画 */
        cam.position.x -= 0.10;
        cam.position.y = 1.09;
        pitch = -0.095;
        yaw += 0.010;
      }
      function look() { cam.rotation.y = yaw; cam.rotation.x = pitch; }
      look();

      /* 房间 */
      var noise = noiseTexture(T);
      var flTex = RT.fl === 'wood' ? woodTexture(T) : tileTexture(T, RT.fl === 'stone' ? 'stone' : 'tile');
      if (RT.fl === 'tile') flTex.repeat.set(1.7, 1.7);
      var floorMat = new T.MeshStandardMaterial({ map: flTex, roughness: RT.fl === 'wood' ? 0.46 : 0.34, metalness: 0,
        bumpMap: noise, bumpScale: RT.fl === 'wood' ? 0.0025 : 0.0015,
        envMapIntensity: RT.fl === 'wood' ? 0.55 : 0.40 });
      var wallMat;
      if (RT.tw) {
        var wt = tileTexture(T, 'tile'); wt.repeat.set(1.25, 1.25);
        wallMat = new T.MeshStandardMaterial({ map: wt, color: 0xffffff, roughness: 0.36, metalness: 0,
          bumpMap: noise, bumpScale: 0.004, envMapIntensity: 0.34 });
      } else {
        wallMat = new T.MeshStandardMaterial({ map: wallTexture(T), color: 0xffffff, roughness: 0.92, metalness: 0,
          bumpMap: noise, bumpScale: 0.0016, envMapIntensity: 0.26 });
      }
      var ceilMat = new T.MeshStandardMaterial({ color: 0xefece5, roughness: 0.96, metalness: 0, bumpMap: noise, bumpScale: 0.002, envMapIntensity: 0.22 });

      /* 相机站在前墙外面往里看（前墙单面，从外面看不见，等于把房间剖开）。
         以前两侧墙、顶、地只做到前墙为止，往右一拖，镜头就绕过墙的前沿看见
         墙外的纯黑虚空（QA Y7-01）。把这几面往镜头方向多延一段，房间就变成
         一个真正包住镜头的盒子，怎么拖都是墙，而不是黑底。 */
      var EXT = 1.28;
      function stretchUV(geo, alongY, f) {
        var uv = geo.attributes.uv;
        for (var i = 0; i < uv.count; i++) {
          if (alongY) uv.setY(i, uv.getY(i) * f); else uv.setX(i, uv.getX(i) * f);
        }
        uv.needsUpdate = true;
      }
      var flGeo = new T.PlaneGeometry(W, D + EXT);
      stretchUV(flGeo, true, (D + EXT) / D);
      var floor = new T.Mesh(flGeo, floorMat);
      floor.rotation.x = -Math.PI / 2; floor.position.z = EXT / 2; floor.receiveShadow = true; scene.add(floor);
      var ceGeo = new T.PlaneGeometry(W, D + EXT);
      stretchUV(ceGeo, true, (D + EXT) / D);
      var ceil = new T.Mesh(ceGeo, ceilMat);
      ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H, EXT / 2); ceil.receiveShadow = false; scene.add(ceil);
      var back = new T.Mesh(new T.PlaneGeometry(W, H), wallMat);
      back.position.set(0, H / 2, -D2); back.receiveShadow = true; scene.add(back);
      var wlGeo = new T.PlaneGeometry(D + EXT, H);
      stretchUV(wlGeo, false, (D + EXT) / D);
      var left = new T.Mesh(wlGeo, wallMat);
      left.rotation.y = Math.PI / 2; left.position.set(-W2, H / 2, EXT / 2); left.receiveShadow = true; scene.add(left);
      var wrGeo = new T.PlaneGeometry(D + EXT, H);
      stretchUV(wrGeo, false, (D + EXT) / D);
      var right = new T.Mesh(wrGeo, wallMat);
      right.rotation.y = -Math.PI / 2; right.position.set(W2, H / 2, EXT / 2); right.receiveShadow = true; scene.add(right);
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

      /* 墙脚 AO：墙和地之间那条暗线是「这房间站得住」的关键。
         没有它，家具像贴在背景图上。 */
      (function wallAO() {
        var cv = document.createElement('canvas'); cv.width = 4; cv.height = 64;
        var cg = cv.getContext('2d');
        var cgr = cg.createLinearGradient(0, 0, 0, 64);
        cgr.addColorStop(0, 'rgba(38,30,20,.34)');
        cgr.addColorStop(0.35, 'rgba(38,30,20,.10)');
        cgr.addColorStop(1, 'rgba(38,30,20,0)');
        cg.fillStyle = cgr; cg.fillRect(0, 0, 4, 64);
        var at = new T.CanvasTexture(cv);
        function strip(len, x, z, rz) {
          var m = new T.Mesh(new T.PlaneGeometry(len, 0.26),
            new T.MeshBasicMaterial({ map: at, transparent: true, depthWrite: false }));
          m.rotation.x = -Math.PI / 2; m.rotation.z = rz;
          m.position.set(x, 0.007, z);
          scene.add(m);
        }
        strip(W, 0, -D2 + 0.13, 0);
        strip(D, -W2 + 0.13, 0, Math.PI / 2);
        strip(D, W2 - 0.13, 0, -Math.PI / 2);
      })();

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
      /* 玻璃反光：屋内不是全暗的，玻璃上总有一道斜着的反射亮带。
         缺这道光，窗看着像没有玻璃的洞口。 */
      (function glassGlare() {
        var gg = document.createElement('canvas'); gg.width = 128; gg.height = 128;
        var g3 = gg.getContext('2d');
        g3.translate(64, 64); g3.rotate(-0.62);
        var lg = g3.createLinearGradient(-70, 0, 70, 0);
        lg.addColorStop(0, 'rgba(255,255,255,0)');
        lg.addColorStop(0.45, 'rgba(255,255,255,.26)');
        lg.addColorStop(0.55, 'rgba(255,255,255,.30)');
        lg.addColorStop(1, 'rgba(255,255,255,0)');
        g3.fillStyle = lg; g3.fillRect(-90, -46, 180, 16);
        g3.globalAlpha = 0.5; g3.fillRect(-90, -22, 180, 6);
        var gt = new T.CanvasTexture(gg);
        if (T.sRGBEncoding !== undefined) gt.encoding = T.sRGBEncoding;
        var gl = new T.Mesh(new T.PlaneGeometry(winW, winH),
          new T.MeshBasicMaterial({ map: gt, transparent: true, opacity: 0.55,
            depthWrite: false, blending: T.AdditiveBlending }));
        gl.rotation.y = Math.PI / 2;
        gl.position.set(-W2 + 0.055, winY, winZ);
        scene.add(gl);
      })();

      /* 窗光外溢：贴着窗的一层亮雾，让窗「发光」而不是像一块板。
         真实相机拍室内，窗一定过曝，亮光会糊到窗框和旁边的墙上（halation），
         这层软白光就是这个晕开的光，也是「照片」和「渲染图」最直观的区别之一。 */
      (function winBloom() {
        var cv = document.createElement('canvas'); cv.width = cv.height = 256;
        var g2 = cv.getContext('2d');
        var rg = g2.createRadialGradient(128, 128, 6, 128, 128, 127);
        rg.addColorStop(0, 'rgba(255,253,247,.60)');
        rg.addColorStop(0.42, 'rgba(255,251,240,.30)');
        rg.addColorStop(0.74, 'rgba(255,250,238,.09)');
        rg.addColorStop(1, 'rgba(255,250,238,0)');
        g2.fillStyle = rg; g2.fillRect(0, 0, 256, 256);
        var bt = new T.CanvasTexture(cv);
        if (T.sRGBEncoding !== undefined) bt.encoding = T.sRGBEncoding;
        var bm = new T.Mesh(new T.PlaneGeometry(winW * 1.9, winH * 1.9),
          new T.MeshBasicMaterial({ map: bt, transparent: true, opacity: 0.9,
            depthWrite: false, blending: T.AdditiveBlending }));
        bm.rotation.y = Math.PI / 2;
        bm.position.set(-W2 + 0.075, winY, winZ);
        scene.add(bm);
      })();


      /* 窗光斑：真实照片里「窗框的影子落在地上」是太阳存在的确证。
         没有实时阴影时，用一块带窗格暗纹的暖亮斑贴在窗边的地面上，光立刻有了来处。 */
      (function sunPatch() {
        var cv = document.createElement('canvas'); cv.width = cv.height = 256;
        var g2 = cv.getContext('2d');
        g2.clearRect(0, 0, 256, 256);
        var grd = g2.createLinearGradient(0, 0, 256, 0);
        grd.addColorStop(0, 'rgba(255,238,206,.00)');
        grd.addColorStop(0.18, 'rgba(255,240,212,.55)');
        grd.addColorStop(0.62, 'rgba(255,244,222,.42)');
        grd.addColorStop(1, 'rgba(255,246,228,.00)');
        g2.fillStyle = grd; g2.fillRect(0, 0, 256, 256);
        /* 竖向渐隐，让光斑两头软下去 */
        g2.globalCompositeOperation = 'destination-in';
        var gy = g2.createLinearGradient(0, 0, 0, 256);
        gy.addColorStop(0, 'rgba(0,0,0,0)');
        gy.addColorStop(0.16, 'rgba(0,0,0,1)');
        gy.addColorStop(0.84, 'rgba(0,0,0,1)');
        gy.addColorStop(1, 'rgba(0,0,0,0)');
        g2.fillStyle = gy; g2.fillRect(0, 0, 256, 256);
        g2.globalCompositeOperation = 'source-over';
        /* 窗框影子：两条竖挺 + 一条横挺 */
        g2.fillStyle = 'rgba(96,78,52,.30)';
        g2.fillRect(118, 0, 9, 256);
        g2.fillRect(196, 0, 7, 256);
        g2.fillRect(0, 150, 256, 8);
        var st = new T.CanvasTexture(cv);
        if (T.sRGBEncoding !== undefined) st.encoding = T.sRGBEncoding;
        var sp = new T.Mesh(new T.PlaneGeometry(Math.min(2.6, D * 0.86), Math.min(2.2, W * 0.62)),
          new T.MeshBasicMaterial({ map: st, transparent: true, opacity: 0.46, depthWrite: false, blending: T.AdditiveBlending }));
        sp.rotation.x = -Math.PI / 2;
        sp.rotation.z = -0.42;
        sp.position.set(-W2 + Math.min(1.35, D * 0.46), 0.010, winZ + Math.min(1.05, D * 0.34));
        scene.add(sp);
      })();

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
        var tx = texFabric(base, weave, seed, rep);
        /* 布面没有凹凸贴图时，方向光会把它打成一整块高光塑料。
           同一张布纹拿来做 bump，织纹的细起伏就能把高光打散 */
        return new T.MeshStandardMaterial({ map: tx, bumpMap: tx, bumpScale: 0.0035,
          roughness: 0.99, metalness: 0, envMapIntensity: 0.12 });
      }
      /* 深藏青的沙发在米色房间里本身就是「游戏道具」的颜色：真实客厅的布沙发
         多是灰米、燕麦这类低彩度色。座框和坐垫只差一点点明度，缝里才不会
         出现一条黑槽 */
      F.sofa = fabMat('#94897a', '#f4f0e8', 11, 3);
      F.sofaC = fabMat('#a1968a', '#f8f4ec', 13, 2);
      F.pillow = fabMat('#e7e1d5', '#fffdf8', 17, 2);
      F.duvet = fabMat('#cfc7ba', '#fbf8f2', 23, 3);
      F.throwB = fabMat('#8b8172', '#f0ece4', 29, 2);
      F.ceramic = new T.MeshStandardMaterial({ color: 0xd8d1c3, roughness: 0.42, metalness: 0.05, envMapIntensity: 0.5 });
      F.knit = fabMat('#c3b6a2', '#f3ecdf', 37, 4);
      F.gold = new T.MeshStandardMaterial({ color: 0xb59a63, roughness: 0.42, metalness: 0.55, envMapIntensity: 0.6 });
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
        sw = sw || 2.10;
        var dep = 0.94, g = new T.Group();
        /* 上一版是「三块板子各悬一点」：座框、坐垫、扶手之间有又宽又黑的缝，
           一眼就是模型。真实布沙发是一整块软包——座框、扶手、靠背首尾相接，
           坐垫只比框高出一个软包的厚度，缝是发丝级的。
           所以这里全部改成同一材质的连续体块，块与块互相插进去一点。 */
        var legH = 0.085, seatTop = 0.42, armW = 0.22, backD = 0.24;
        var base = rbox(sw, seatTop - legH, dep, 0.042, F.sofa);
        base.position.set(0, (legH + seatTop) / 2, 0); g.add(base);
        var backH = 0.84 - legH;
        var back = rbox(sw, backH, backD, 0.045, F.sofa);
        back.position.set(0, legH + backH / 2, -dep / 2 + backD / 2); g.add(back);
        [-1, 1].forEach(function (s) {
          var armH = 0.66 - legH;
          var arm = rbox(armW, armH, dep - 0.03, 0.058, F.sofa);
          arm.position.set(s * (sw / 2 - armW / 2), legH + armH / 2, 0.012); g.add(arm);
        });
        var innerW = sw - armW * 2, cw = innerW / 3, seatD = dep - backD - 0.06;
        for (var i = 0; i < 3; i++) {
          var cxx = -innerW / 2 + cw * (i + 0.5);
          /* 坐垫：宽度几乎顶满，只留 4mm 的发丝缝；高度就是一块软包 */
          var cu = rbox(cw - 0.006, 0.185, seatD, 0.030, F.sofaC);
          cu.position.set(cxx, seatTop + 0.088, dep / 2 - seatD / 2 - 0.01);
          cu.rotation.z = (i - 1) * 0.004;
          g.add(cu);
          /* 靠垫：靠着靠背立起来，比靠背板高一点点才像软的 */
          var bk = rbox(cw - 0.006, 0.305, 0.215, 0.034, F.sofaC);
          bk.position.set(cxx, seatTop + 0.175 + 0.135, -dep / 2 + backD + 0.10);
          bk.rotation.x = -0.13;
          bk.rotation.z = (i - 1) * 0.006;
          g.add(bk);
        }
        /* 座框前沿的圆滚包边：坐垫和框的交界处真实沙发都有一条压出来的滚边 */
        var pipe = rbox(sw - armW * 2 + 0.02, 0.030, 0.030, 0.014, F.sofaC);
        pipe.position.set(0, seatTop + 0.004, dep / 2 - 0.028); g.add(pipe);
        /* 两只抱枕，一只燕麦、一只浅灰绿，都靠在扶手上 */
        var p1 = rbox(0.40, 0.36, 0.16, 0.060, F.pillow);
        p1.position.set(-sw / 2 + 0.44, seatTop + 0.175 + 0.120, -dep / 2 + 0.42);
        p1.rotation.set(-0.34, 0.22, 0.06); g.add(p1);
        var p2 = rbox(0.38, 0.34, 0.15, 0.058, F.throwB);
        p2.position.set(sw / 2 - 0.46, seatTop + 0.175 + 0.110, -dep / 2 + 0.44);
        p2.rotation.set(-0.32, -0.24, -0.05); g.add(p2);
        /* 靠右坐垫上搭一条针织毯，从坐沿垂下来一截 */
        /* 折好搭在右坐垫上的毯子：两层叠起来、边角压下去一点，比垂下来的布片可信 */
        var tk1 = rbox(0.46, 0.055, 0.42, 0.022, F.knit);
        tk1.position.set(sw / 2 - 0.38, seatTop + 0.205, 0.03); tk1.rotation.set(0.012, 0.05, 0.010); g.add(tk1);
        var tk2 = rbox(0.44, 0.040, 0.30, 0.018, F.knit);
        tk2.position.set(sw / 2 - 0.37, seatTop + 0.250, -0.01); tk2.rotation.set(0.018, -0.03, -0.012); g.add(tk2);
        /* 四只矮木脚：只露一小截，沙发才是「坐在地上」而不是架高的 */
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (p) {
          var lg = new T.Mesh(new T.CylinderGeometry(0.017, 0.024, legH, 12), F.wood);
          lg.position.set(p[0] * (sw / 2 - 0.13), legH / 2, p[1] * (dep / 2 - 0.11));
          g.add(lg);
        });
        g.position.set(x, 0, z); g.rotation.y = ry || 0;
        g.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        scene.add(g); return g;
      }
      function bed(x, z, ry) {
        var g = new T.Group();
        var fr = rbox(1.80, 0.24, 2.04, 0.03, F.wood); fr.position.y = 0.20; g.add(fr);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (p2) {
          var bl = new T.Mesh(new T.CylinderGeometry(0.028, 0.034, 0.10, 10), F.wood);
          bl.position.set(p2[0] * 0.78, 0.05, p2[1] * 0.92); g.add(bl);
        });
        var mt = rbox(1.66, 0.28, 1.94, 0.08, F.white); mt.position.y = 0.44; g.add(mt);
        /* 被子盖住脚侧 2/3，床尾压一条搭毯，被头翻一道折边 */
        var du = rbox(1.80, 0.11, 1.52, 0.06, F.duvet); du.position.set(0, 0.595, 0.36); g.add(du);
        /* 被面：一块平板无论贴什么布纹都像泡沫。用带起伏的网格做被面，
           几道斜褶 + 四边微垂，才有被子压在人身上的重量感 */
        var dvg = new T.PlaneGeometry(1.70, 1.50, 20, 18);
        var dvp = dvg.attributes.position;
        for (var di = 0; di < dvp.count; di++) {
          var dvx = dvp.getX(di), dvy = dvp.getY(di);
          var dvh = Math.sin(dvx * 7.6) * 0.011 + Math.sin(dvy * 5.6 + 1.2) * 0.013 +
            Math.sin((dvx - dvy) * 10.4) * 0.005;
          var dex = Math.min(1, (0.85 - Math.abs(dvx)) / 0.09);
          var dey = Math.min(1, (0.75 - Math.abs(dvy)) / 0.09);
          dvp.setZ(di, dvh - (1 - dex) * 0.012 - (1 - dey) * 0.012);
        }
        dvg.computeVertexNormals();
        var dvTop = new T.Mesh(dvg, F.duvet);
        dvTop.rotation.x = -Math.PI / 2; dvTop.position.set(0, 0.655, 0.36);
        dvTop.castShadow = true; dvTop.receiveShadow = true; g.add(dvTop);
        /* 两侧被边垂下去：被子只盖住床面、侧面一圈全空，就是一块悬浮的白板。
           用有厚度的垂边（不是一张纸），边角略向外翻 */
        [-1, 1].forEach(function (s) {
          var sm = rbox(0.055, 0.30, 1.50, 0.026, F.duvet);
          sm.position.set(s * 0.895, 0.505, 0.36);
          sm.rotation.z = s * 0.035;
          g.add(sm);
        });
        var fd = rbox(1.70, 0.10, 0.24, 0.05, F.duvet); fd.position.set(0, 0.645, -0.34); fd.rotation.x = 0.06; g.add(fd);
        var th = rbox(1.75, 0.06, 0.34, 0.03, F.knit); th.position.set(0, 0.682, 0.84); g.add(th);
        var th2 = rbox(1.74, 0.22, 0.03, 0.02, F.knit); th2.position.set(0, 0.57, 1.016); g.add(th2);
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
      /* 挂着的布：衣服、毛巾都用它。平板一块永远像悬空的贴纸，
         加两道竖向褶皱、顶上收窄，再让底边略高一点，才像挂上去的。 */
      function cloth(x, yTop, z, w, h, mat, ry) {
        var geo = new T.PlaneGeometry(w, h, 10, 3);
        var pos = geo.attributes.position;
        for (var i = 0; i < pos.count; i++) {
          var px = pos.getX(i), py = pos.getY(i);
          var v = (py / h) + 0.5;                       /* 0 = 底边, 1 = 肩部 */
          pos.setZ(i, Math.sin(px * 26) * 0.016 * (0.4 + v * 0.9));
          /* 肩部收窄：越靠上越往里收 */
          pos.setX(i, px * (0.62 + v * 0.38));
        }
        geo.computeVertexNormals();
        var m = new T.Mesh(geo, mat);
        m.position.set(x, yTop - h / 2, z); m.rotation.y = ry || 0;
        m.castShadow = true; m.receiveShadow = true;
        scene.add(m); return m;
      }
      /* 窗帘：一块带竖向褶皱的软布，挂在窗两侧 */
      F.curtain = fabMat('#a6b0a6', '#eef2ea', 31, 2);
      function curtain(z, hgt, yTop) {
        var g2 = new T.PlaneGeometry(0.46, hgt, 18, 1);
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
      /* 挂画：画框 + 一幅柔焦的暖色抽象（自绘，不是任何现成素材）。
         两个硬边半圆太像剪贴画，改成低对比、边界虚化的色块 + 纸面颗粒，
         远看才像画册里翻出来的一张版画。 */
      function artTexture() {
        var cv = document.createElement('canvas'); cv.width = 260; cv.height = 180;
        var g2 = cv.getContext('2d');
        /* 一张灰调的风景版画：远山、地平线、天空的渐变。真实的挂画靠明暗层次
           撑住画面，纯白加两团雾会读成一块没印上东西的纸 */
        var sky = g2.createLinearGradient(0, 0, 0, 118);
        sky.addColorStop(0, '#cfcabd'); sky.addColorStop(1, '#e6dfd2');
        g2.fillStyle = sky; g2.fillRect(0, 0, 260, 118);
        var gnd = g2.createLinearGradient(0, 118, 0, 180);
        gnd.addColorStop(0, '#a49a87'); gnd.addColorStop(1, '#8a8071');
        g2.fillStyle = gnd; g2.fillRect(0, 118, 260, 62);
        g2.filter = 'blur(3px)';
        g2.fillStyle = 'rgba(126,120,106,.85)';
        g2.beginPath();
        g2.moveTo(-10, 122); g2.quadraticCurveTo(58, 74, 116, 118);
        g2.quadraticCurveTo(168, 92, 276, 124); g2.lineTo(276, 150); g2.lineTo(-10, 150);
        g2.closePath(); g2.fill();
        g2.fillStyle = 'rgba(160,153,138,.7)';
        g2.beginPath();
        g2.moveTo(-10, 128); g2.quadraticCurveTo(96, 108, 196, 126);
        g2.quadraticCurveTo(238, 116, 276, 128); g2.lineTo(276, 160); g2.lineTo(-10, 160);
        g2.closePath(); g2.fill();
        g2.fillStyle = 'rgba(240,236,224,.55)';
        g2.beginPath(); g2.arc(198, 52, 21, 0, Math.PI * 2); g2.fill();
        g2.filter = 'none';
        /* 纸/画布的细颗粒：没有这层，色块平得像 UI */
        var id = g2.getImageData(0, 0, 260, 180), dd = id.data;
        for (var p = 0; p < dd.length; p += 4) {
          var n = (Math.random() - 0.5) * 14;
          dd[p] += n; dd[p + 1] += n; dd[p + 2] += n;
        }
        g2.putImageData(id, 0, 0);
        var t = new T.CanvasTexture(cv);
        if (T.sRGBEncoding !== undefined) t.encoding = T.sRGBEncoding;
        return t;
      }
      var artMat = new T.MeshStandardMaterial({ map: artTexture(), roughness: 0.9, metalness: 0, envMapIntensity: 0.2 });
      var artFrame = new T.MeshStandardMaterial({ color: 0x6e6559, roughness: 0.55, metalness: 0.04, envMapIntensity: 0.3 });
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
        /* 灯罩单独一份亚麻布材质：以前借的是床品材质，纯白一块，远看像自己会发光。
           上下再加两道深色边圈，罩子才有「布罩套在铁架上」的样子 */
        if (!F.shade) F.shade = new T.MeshStandardMaterial({ color: 0xe6dcc9, roughness: 0.99,
          metalness: 0, side: T.DoubleSide, envMapIntensity: 0.12 });
        var sh = new T.Mesh(new T.CylinderGeometry(0.075, 0.105, 0.15, 20, 1, true), F.shade);
        sh.position.set(x, y + 0.30, z);
        sh.castShadow = true; sh.receiveShadow = true;
        scene.add(sh);
        [0.074, 0.106].forEach(function (rr, ri) {
          var rim = new T.Mesh(new T.TorusGeometry(rr, 0.0035, 5, 18), F.dark);
          rim.rotation.x = Math.PI / 2;
          rim.position.set(x, y + (ri ? 0.228 : 0.373), z);
          scene.add(rim);
        });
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
      /* 绿植：一坨球永远像塑料。真绿植的读法 = 花盆（带盆沿和托盘）+ 几根枝干
         + 高低错落的叶团，叶团再压扁、往光的方向偏，才会有「长出来」的样子。 */
      /* 叶片：以前是一片纯色七边形，边缘硬、正反一个色，所以像剪纸。
         这里给叶片一张自绘叶脉贴图，外形做成带尖的叶形，并沿中脉微微弯一下 */
      function leafTexture() {
        var S = 96, cv = document.createElement('canvas'); cv.width = cv.height = S;
        var g2 = cv.getContext('2d');
        var grd = g2.createLinearGradient(0, 0, S, S);
        grd.addColorStop(0, '#54855c'); grd.addColorStop(0.5, '#3d6b46'); grd.addColorStop(1, '#2c5034');
        g2.fillStyle = grd; g2.fillRect(0, 0, S, S);
        g2.strokeStyle = 'rgba(226,240,205,.40)'; g2.lineWidth = 2.2;
        g2.beginPath(); g2.moveTo(S * 0.5, 3); g2.lineTo(S * 0.5, S - 4); g2.stroke();
        g2.lineWidth = 1; g2.strokeStyle = 'rgba(215,235,195,.20)';
        for (var i = 1; i < 6; i++) {
          var yy = S * i / 6.5;
          g2.beginPath(); g2.moveTo(S * 0.5, yy); g2.lineTo(S * 0.10, yy + 11); g2.stroke();
          g2.beginPath(); g2.moveTo(S * 0.5, yy); g2.lineTo(S * 0.90, yy + 11); g2.stroke();
        }
        var t = new T.CanvasTexture(cv);
        if (T.sRGBEncoding !== undefined) t.encoding = T.sRGBEncoding;
        return t;
      }
      function leafGeometry() {
        var sh = new T.Shape();
        sh.moveTo(0, -1);
        sh.bezierCurveTo(0.52, -0.52, 0.60, 0.24, 0, 1);
        sh.bezierCurveTo(-0.60, 0.24, -0.52, -0.52, 0, -1);
        var geo = new T.ShapeGeometry(sh, 8);
        var pos = geo.attributes.position, uv = geo.attributes.uv;
        for (var i = 0; i < pos.count; i++) {
          var lx = pos.getX(i), ly = pos.getY(i);
          pos.setZ(i, (lx * lx) * 0.28 - ly * ly * 0.06);   /* 沿中脉起一道弧，叶子不是硬纸片 */
          uv.setXY(i, (lx + 0.62) / 1.24, (ly + 1) / 2);
        }
        pos.needsUpdate = true; uv.needsUpdate = true;
        geo.computeVertexNormals();
        return geo;
      }
      function plant(x, z, sc, seed) {
        sc = sc || 1;
        var rnd = (function (q) { return function () { q = (q * 1664525 + 1013904223) % 4294967296; return q / 4294967296; }; })(seed || ((x * 97 + z * 31 + 7) | 0));
        /* 花盆：盆身 + 盆沿 + 托盘 + 土 */
        cy(0.150 * sc, 0.115 * sc, 0.24 * sc, x, 0.12 * sc, z, F.pot, 20);
        cy(0.158 * sc, 0.152 * sc, 0.028 * sc, x, 0.245 * sc, z, F.pot, 20);
        cy(0.150 * sc, 0.150 * sc, 0.012 * sc, x, 0.006 * sc, z, F.pot, 18);
        var soil = new T.Mesh(new T.CircleGeometry(0.135 * sc, 18),
          new T.MeshStandardMaterial({ color: 0x3b2f24, roughness: 1 }));
        soil.rotation.x = -Math.PI / 2; soil.position.set(x, 0.252 * sc, z); scene.add(soil);
        /* 叶：一片扁圆的薄片贴着枝往外长，比一坨球像叶子得多 */
        if (!F.leaf) {
          var lt = leafTexture();
          F.leaf = new T.MeshStandardMaterial({ map: lt, roughness: 0.74, metalness: 0,
            side: T.DoubleSide, envMapIntensity: 0.28 });
          F.leaf2 = new T.MeshStandardMaterial({ map: lt, color: 0x9dbb9d, roughness: 0.78, metalness: 0,
            side: T.DoubleSide, envMapIntensity: 0.24 });
          F.leafGeo = leafGeometry();
        }
        var leafM = F.leaf, leafM2 = F.leaf2, leafGeo = F.leafGeo;
        var nBr = 5 + Math.round(rnd() * 2);
        for (var bI = 0; bI < nBr; bI++) {
          var hA = (bI / nBr) * Math.PI * 2 + rnd() * 0.7;
          var reach = (0.10 + rnd() * 0.15) * sc;
          var hMax = (0.62 + rnd() * 0.34) * sc;
          /* 一枝三段，弯着长出去 */
          for (var seg = 0; seg < 3; seg++) {
            var t0 = seg / 3, t1 = (seg + 1) / 3;
            var r0 = reach * t0 * 1.1, r1 = reach * t1 * 1.15;
            var y0 = (0.26 + (hMax - 0.26) * t0), y1 = (0.26 + (hMax - 0.26) * t1);
            var sx = x + Math.cos(hA) * r0, sz = z + Math.sin(hA) * r0;
            var ex = x + Math.cos(hA) * r1, ez = z + Math.sin(hA) * r1;
            var len = Math.sqrt((ex - sx) * (ex - sx) + (ez - sz) * (ez - sz) + (y1 - y0) * (y1 - y0));
            var st = cy(0.008 * sc, 0.011 * sc, len, (sx + ex) / 2, (y0 + y1) / 2, (sz + ez) / 2, F.green, 6);
            /* 把圆柱掰到两点之间 */
            st.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0),
              new T.Vector3(ex - sx, y1 - y0, ez - sz).normalize());
          }
          /* 沿这一枝长 5~7 片叶子 */
          var nL = 5 + Math.round(rnd() * 2);
          for (var li = 0; li < nL; li++) {
            var tt = 0.18 + (li / nL) * 0.82;
            var rr = reach * tt * 1.12;
            var yy = 0.26 + (hMax - 0.26) * tt;
            var side = (li % 2) ? 1 : -1;
            var lf = new T.Mesh(leafGeo, li % 3 === 0 ? leafM2 : leafM);
            var s2 = (0.075 + rnd() * 0.035) * sc;
            lf.scale.set(s2 * 0.62, s2, 1);
            lf.position.set(x + Math.cos(hA) * rr, yy, z + Math.sin(hA) * rr);
            /* 叶片朝外、略微上翘 */
            lf.rotation.set(-0.55 + rnd() * 0.3, hA + side * (0.5 + rnd() * 0.5), side * 0.25);
            scene.add(lf);
          }
        }
        /* 盆口一圈小草叶，把盆和土之间的缝收掉 */
        for (var k2 = 0; k2 < 7; k2++) {
          var ka = rnd() * 6.283, kr = (0.05 + rnd() * 0.09) * sc;
          var cl = new T.Mesh(leafGeo, leafM2);
          var s3 = (0.05 + rnd() * 0.03) * sc;
          cl.scale.set(s3 * 0.6, s3 * 1.3, 1);
          cl.position.set(x + Math.cos(ka) * kr, 0.27 * sc, z + Math.sin(ka) * kr);
          cl.rotation.set(-0.9, ka, 0);
          scene.add(cl);
        }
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
      var SHADOWS = [];
      function shadow(w, d, x, z, op) {
        SHADOWS.push({ w: w, d: d, x: x + w * 0.045, z: z - d * 0.030 });
        var m = new T.Mesh(new T.PlaneGeometry(w, d),
          new T.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false, opacity: op || 0.9 }));
        m.rotation.x = -Math.PI / 2;
        /* 光从左窗进来，影子统一往右后方偏一点：方向一致，房间才不是一屋子贴纸 */
        m.position.set(x + w * 0.045, 0.014, z - d * 0.030); scene.add(m);
      }
      /* 地毯：米灰底 + 一圈深色包边 + 织纹，纯色平面在地上像贴纸 */
      var rugCv = document.createElement('canvas'); rugCv.width = rugCv.height = 128;
      var rg = rugCv.getContext('2d');
      rg.fillStyle = '#8e8271'; rg.fillRect(0, 0, 128, 128);
      rg.globalAlpha = 0.07; rg.strokeStyle = '#6f6555'; rg.lineWidth = 1;
      for (var ry2 = 0; ry2 < 128; ry2 += 2) { rg.beginPath(); rg.moveTo(0, ry2); rg.lineTo(128, ry2); rg.stroke(); }
      rg.globalAlpha = 1;
      rg.strokeStyle = '#6a6051'; rg.lineWidth = 6; rg.strokeRect(6, 6, 116, 116);
      rg.strokeStyle = '#b3a894'; rg.lineWidth = 1.5; rg.strokeRect(12, 12, 104, 104);
      var rugTex = new T.CanvasTexture(rugCv);
      if (T.sRGBEncoding !== undefined) rugTex.encoding = T.sRGBEncoding;
      F.rug = new T.MeshStandardMaterial({ map: rugTex, roughness: 0.96, metalness: 0 });
      function rug(w, d, x, z) {
        var m = new T.Mesh(new T.PlaneGeometry(w, d), F.rug);
        m.rotation.x = -Math.PI / 2; m.position.set(x, 0.004, z);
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

      /* ================= 现实感细节 =================
         真实房间里最能「证明这是真房间」的不是家具，而是这些固定件：
         顶角石膏线、门与门套、窗洞侧壁、插座开关面板、挡水条、毛巾杆。
         缺了它们，家具摆得再好也像一个样板盒。 */
      var trimMat = new T.MeshStandardMaterial({ color: 0xf1ece3, roughness: 0.52, metalness: 0, envMapIntensity: 0.32 });
      var metalMat = new T.MeshStandardMaterial({ color: 0xb9b4ad, roughness: 0.28, metalness: 0.85, envMapIntensity: 0.9 });
      var darkMetal = new T.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.35, metalness: 0.7, envMapIntensity: 0.7 });

      /* 石膏线：两级线脚贴着顶沿走一圈（后墙 + 左右墙），转折处用同材质盖住接缝 */
      function molding(len, x, z, ry) {
        var g = new T.Group();
        var s1 = new T.Mesh(new T.BoxGeometry(len, 0.075, 0.045), trimMat); s1.position.set(0, H - 0.038, 0);
        var s2 = new T.Mesh(new T.BoxGeometry(len, 0.026, 0.085), trimMat); s2.position.set(0, H - 0.014, 0.022);
        var s3 = new T.Mesh(new T.BoxGeometry(len, 0.012, 0.105), trimMat); s3.position.set(0, H - 0.006, 0.032);
        g.add(s1); g.add(s2); g.add(s3);
        g.position.set(x, 0, z); g.rotation.y = ry || 0;
        g.traverse(function (o) { if (o.isMesh) { o.receiveShadow = true; } });
        scene.add(g); return g;
      }

      /* 内门：门套 + 门扇 + 两道凹槽 + 金属把手。
         局部坐标里门朝 +z 开（往房间里），再按墙面摆：后墙 ry=0，右墙 ry=-π/2，左墙 ry=π/2 */
      function doorAt(x, z, ry) {
        var dw = 0.82, dh = 2.00;
        var g = new T.Group();
        var pm = function (w, h, d, px, py, pz, mat) {
          var m = new T.Mesh(new T.BoxGeometry(w, h, d), mat || trimMat);
          m.position.set(px, py, pz); m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
        };
        pm(dw + 0.18, 0.075, 0.06, 0, dh + 0.038, 0.01);            /* 上门套 */
        pm(0.075, dh, 0.06, -dw / 2 - 0.052, dh / 2, 0.01);          /* 左门套 */
        pm(0.075, dh, 0.06, dw / 2 + 0.052, dh / 2, 0.01);           /* 右门套 */
        pm(dw - 0.02, dh - 0.03, 0.042, 0, dh / 2 - 0.005, -0.012, F.white); /* 门扇 */
        /* 门板凹槽：四条浅槽勾出两块「板」 */
        [-0.21, 0.21].forEach(function (o) {
          pm(0.020, 0.66, 0.012, o, 1.42, 0.012, trimMat);
          pm(0.34, 0.020, 0.012, o, 1.75, 0.012, trimMat);
          pm(0.34, 0.020, 0.012, o, 1.09, 0.012, trimMat);
          pm(0.020, 0.90, 0.012, o, 0.60, 0.012, trimMat);
          pm(0.34, 0.020, 0.012, o, 1.05, 0.012, trimMat);
          pm(0.34, 0.020, 0.012, o, 0.15, 0.012, trimMat);
        });
        /* 把手：一根横杆 + 一个圆座 */
        var hb = new T.Mesh(new T.CylinderGeometry(0.011, 0.011, 0.11, 10), metalMat);
        hb.rotation.x = Math.PI / 2; hb.position.set(-dw / 2 + 0.13, 1.02, 0.045); g.add(hb);
        var hl = new T.Mesh(new T.CylinderGeometry(0.020, 0.020, 0.032, 12), metalMat);
        hl.rotation.x = Math.PI / 2; hl.position.set(-dw / 2 + 0.13, 1.02, 0.012); g.add(hl);
        g.position.set(x, 0, z); g.rotation.y = ry || 0; scene.add(g);
        return g;
      }

      /* 开关面板 / 插座：墙上两块 86 盒，尺寸小，但一眼就知道「有人住」 */
      function socket(x, y, z, ry) {
        var g = new T.Group();
        var p = new T.Mesh(new T.BoxGeometry(0.086, 0.086, 0.012), trimMat); g.add(p);
        var k = new T.Mesh(new T.BoxGeometry(0.030, 0.034, 0.006), new T.MeshStandardMaterial({ color: 0xe4ded4, roughness: 0.6 }));
        k.position.z = 0.008; g.add(k);
        var k2 = k.clone(); k2.position.y = 0.028; k2.position.x = 0.012; g.add(k2);
        g.position.set(x, y, z); g.rotation.y = ry || 0; scene.add(g); return g;
      }

      /* 镜子：金属材质在没有实时反射时会渲成一块灰板。
         用一张「像倒影」的浅渐变 + 一道斜高光当镜面，眼睛就认了。 */
      function mirrorPanel(x, y, z, w, h, ry) {
        /* 镜面要「反出对面的房间」，否则一块均匀的浅色板在画面里就是一块空白板子。
           画法：上段反出来的顶角线、中段反出来的对面墙、下段反出来的地面，
           再压一道斜向的亮反光，一眼就能认出是镜子 */
        var mc = document.createElement('canvas'); mc.width = 160; mc.height = 184;
        var mg = mc.getContext('2d');
        var mgr = mg.createLinearGradient(0, 0, 30, 184);
        mgr.addColorStop(0, '#f2f1ec'); mgr.addColorStop(0.09, '#ded8cb');
        mgr.addColorStop(0.16, '#c3bbac'); mgr.addColorStop(0.52, '#aba293');
        mgr.addColorStop(0.60, '#8f8779'); mgr.addColorStop(0.62, '#7f786d');
        mgr.addColorStop(1, '#635d54');
        mg.fillStyle = mgr; mg.fillRect(0, 0, 160, 184);
        /* 反出来的地面往远处收：一条深浅分界 + 几道地砖缝 */
        mg.globalAlpha = 0.16; mg.strokeStyle = '#8d857a'; mg.lineWidth = 1.2;
        [0.72, 0.82, 0.93].forEach(function (fy) {
          mg.beginPath(); mg.moveTo(0, 184 * fy); mg.lineTo(160, 184 * fy); mg.stroke();
        });
        /* 反出来的入户门：镜子里有一扇深色的门，才不像是块磨砂板 */
        mg.globalAlpha = 0.42; mg.fillStyle = '#4e4941';
        mg.fillRect(6, 44, 44, 116);
        mg.globalAlpha = 0.30; mg.fillStyle = '#ffffff';
        mg.fillRect(50, 44, 3, 116);
        /* 反出来的对面墙一扇亮窗 */
        mg.globalAlpha = 0.50; mg.fillStyle = '#fdfefc';
        mg.fillRect(84, 34, 46, 44);
        mg.globalAlpha = 0.28; mg.fillStyle = '#ffffff';
        mg.fillRect(84, 34, 46, 44);
        mg.globalAlpha = 0.35; mg.strokeStyle = '#b9b2a6'; mg.lineWidth = 1;
        mg.beginPath(); mg.moveTo(107, 34); mg.lineTo(107, 78); mg.stroke();
        mg.beginPath(); mg.moveTo(84, 56); mg.lineTo(130, 56); mg.stroke();
        /* 斜向高光 */
        mg.globalAlpha = 0.30;
        var ggr = mg.createLinearGradient(0, 184, 160, 0);
        ggr.addColorStop(0, 'rgba(255,255,255,0)');
        ggr.addColorStop(0.48, 'rgba(255,255,255,0.75)');
        ggr.addColorStop(0.56, 'rgba(255,255,255,0)');
        mg.fillStyle = ggr; mg.fillRect(0, 0, 160, 184);
        mg.globalAlpha = 1;
        var mt2 = new T.CanvasTexture(mc);
        if (T.sRGBEncoding !== undefined) mt2.encoding = T.sRGBEncoding;
        var grp = new T.Group();
        var mm = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: mt2 }));
        mm.position.z = 0.014; grp.add(mm);
        var mf = new T.Mesh(new T.BoxGeometry(w + 0.05, h + 0.05, 0.018),
          new T.MeshStandardMaterial({ color: 0xdcd8cf, roughness: 0.42, metalness: 0.35, envMapIntensity: 0.5 }));
        grp.add(mf);
        grp.position.set(x, y, z); grp.rotation.y = ry || 0;
        scene.add(grp); return grp;
      }
      /* 挂钟：一圈细框 + 一块浅色盘 + 两根指针，放在餐厅/厨房那种「会看时间」的房间 */
      function wallClock(x, y, z, ry) {
        var g = new T.Group();
        var ring = new T.Mesh(new T.CylinderGeometry(0.155, 0.155, 0.03, 28), darkMetal);
        ring.rotation.x = Math.PI / 2; g.add(ring);
        var face = new T.Mesh(new T.CircleGeometry(0.138, 28),
          new T.MeshStandardMaterial({ color: 0xf3efe6, roughness: 0.45 }));
        face.position.z = 0.017; g.add(face);
        var h1 = new T.Mesh(new T.BoxGeometry(0.012, 0.072, 0.004), darkMetal);
        h1.position.set(0, 0.030, 0.021); h1.rotation.z = 0.5; g.add(h1);
        var h2 = new T.Mesh(new T.BoxGeometry(0.010, 0.104, 0.004), darkMetal);
        h2.position.set(0, 0.040, 0.021); h2.rotation.z = -0.9; g.add(h2);
        g.position.set(x, y, z); g.rotation.y = ry || 0; scene.add(g); return g;
      }


      function windowReveal() {
        bx(0.14, 0.03, winW + 0.10, -W2 + 0.07, winY + winH / 2 + 0.015, winZ, frMat);
        bx(0.14, 0.03, winW + 0.10, -W2 + 0.07, winY - winH / 2 - 0.015, winZ, frMat);
        bx(0.14, winH + 0.06, 0.03, -W2 + 0.07, winY, winZ - winW / 2 - 0.015, frMat);
        bx(0.14, winH + 0.06, 0.03, -W2 + 0.07, winY, winZ + winW / 2 + 0.015, frMat);
        var gl = new T.Mesh(new T.PlaneGeometry(winW, winH), new T.MeshStandardMaterial({
          color: 0xcfe0ea, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.10, envMapIntensity: 1.2
        }));
        gl.rotation.y = Math.PI / 2; gl.position.set(-W2 + 0.055, winY, winZ); scene.add(gl);
      }

      /* 餐具：一只浅盘 / 一只碗 / 一只玻璃杯，摆上桌面才有「在用」的感觉 */
      function plate(x, y, z, r) {
        var d = cy(r || 0.10, (r || 0.10) * 0.92, 0.012, x, y + 0.006, z, F.white, 22);
        var inner = cy((r || 0.10) * 0.7, (r || 0.10) * 0.66, 0.008, x, y + 0.014, z, new T.MeshStandardMaterial({ color: 0xe9e5dd, roughness: 0.42 }), 20);
        return d;
      }
      function bowl(x, y, z, r) {
        var m = new T.Mesh(new T.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), F.white);
        m.rotation.x = Math.PI; m.position.set(x, y + r * 0.55, z); scene.add(m); return m;
      }
      function glassCup(x, y, z) {
        var m = new T.Mesh(new T.CylinderGeometry(0.032, 0.026, 0.10, 14, 1, true),
          new T.MeshStandardMaterial({ color: 0xdfeaf0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, side: T.DoubleSide, envMapIntensity: 1.1 }));
        m.position.set(x, y + 0.05, z); scene.add(m); return m;
      }
      /* 毛巾 / 布巾：一块带褶皱的薄板挂在杆上 */
      function towel(x, y, z, w, h, ry, mat) {
        var cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
        var g2 = cv.getContext('2d');
        g2.fillStyle = '#8d9c9f'; g2.fillRect(0, 0, 64, 64);
        for (var i = 0; i < 8; i++) {
          g2.fillStyle = i % 2 ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.07)';
          g2.fillRect(0, i * 8, 64, 3);
        }
        var t2 = new T.CanvasTexture(cv); if ('sRGBEncoding' in T) t2.encoding = T.sRGBEncoding;
        var m = new T.Mesh(new T.PlaneGeometry(w, h),
          mat || new T.MeshStandardMaterial({ map: t2, roughness: 0.95, side: T.DoubleSide }));
        m.position.set(x, y, z); m.rotation.y = ry || 0; scene.add(m); return m;
      }
      /* 衣帽钩 + 挂着的外套：过道/玄关的识别度最高的两样东西 */
      function coatHook(x, y, z, ry, len, colr) {
        var bar = bx(0.03, 0.03, len, x, y, z, darkMetal); bar.rotation.y = ry || 0;
        var coat = rbox(0.10, 0.62, len * 0.34, 0.05, new T.MeshStandardMaterial({ color: colr || 0x4b5359, roughness: 0.94 }));
        coat.position.set(x + (ry ? 0 : 0.10), y - 0.36, z + (ry ? 0.0 : 0)); coat.rotation.y = ry || 0;
        scene.add(coat);
        return coat;
      }
      /* 书：三五本当道具，横竖混着堆 */
      function bookRow(x, y, z, ry) {
        var cols = [0x8d5f52, 0x3f5a63, 0xc9b48b, 0x54514b];
        for (var i = 0; i < 4; i++) {
          var b = bx(0.035, 0.20 + (i % 2) * 0.03, 0.14, x + i * 0.042, y + 0.10, z, new T.MeshStandardMaterial({ color: cols[i], roughness: 0.8 }), ry);
        }
      }
      /* 拖鞋：门口/床边一双 */
      function slippers(x, z, ry) {
        [-0.07, 0.07].forEach(function (o, i) {
          var s2 = rbox(0.10, 0.035, 0.24, 0.02, new T.MeshStandardMaterial({ color: i ? 0x7d8791 : 0x67717b, roughness: 0.9 }));
          s2.position.set(x + o, 0.02, z); s2.rotation.y = ry || 0; scene.add(s2);
        });
      }

      /* 固定件：顶角石膏线走一圈、窗洞做出进深、墙上补开关面板。
         这三样在每间房都有，构图的「建筑底子」先立住。 */
      molding(W, 0, -D2 + 0.024, 0);
      molding(D, -W2 + 0.024, 0, Math.PI / 2);
      molding(D, W2 - 0.024, 0, Math.PI / 2);
      windowReveal();

      var RY = opt.room || '';
      if (RY === 'living') {
        rug(2.6, 1.9, -0.15, 0.55);
        /* 沙发靠后墙正对镜头，茶几在中间，电视上右墙 */
        sofa(-0.15, -D2 + 0.62, 0);
        /* 茶几：台面倒个小圆角、腿改细（真实茶几的腿是细铁/细木，粗黑方柱最像游戏道具） */
        var ctTop = rbox(0.88, 0.042, 0.46, 0.012, F.lwood);
        ctTop.position.set(-0.15, 0.40, 0.10); scene.add(ctTop);
        cy(0.014, 0.016, 0.382, -0.53, 0.191, -0.10, metalMat, 10);
        cy(0.014, 0.016, 0.382, 0.23, 0.191, -0.10, metalMat, 10);
        cy(0.014, 0.016, 0.382, -0.53, 0.191, 0.30, metalMat, 10);
        cy(0.014, 0.016, 0.382, 0.23, 0.191, 0.30, metalMat, 10);
        /* 茶几上的两本书 + 一只陶碗，让台面不像一块光板 */
        bx(0.26, 0.028, 0.19, -0.42, 0.437, 0.06, F.pillow, 0.16);
        bx(0.23, 0.026, 0.17, -0.41, 0.464, 0.045, F.throwB, -0.10);
        cy(0.075, 0.05, 0.055, 0.16, 0.451, 0.12, F.ceramic, 20);
        /* 电视柜 + 电视（右墙） */
        bx(0.36, 0.38, 1.90, W2 - 0.22, 0.28, -0.30, F.lwood);
        bx(0.05, 0.72, 1.22, W2 - 0.05, 1.14, -0.30, F.dark);
        plant(-W2 + 0.40, -D2 + 0.42, 1.0);
        art(0.92, 0.62, -0.15, 1.84, -D2 + 0.03);
        curtains();
        doorAt(1.60, -D2 + 0.03, 0);                       /* 客厅通阳台的门 */
        socket(-W2 + 0.008, 1.02, 0.72, Math.PI / 2);
        /* 电视柜两扇门的把手 + 电视下面的条形音响 */
        cy(0.008, 0.008, 0.14, W2 - 0.042, 0.30, -0.70, metalMat, 8);
        cy(0.008, 0.008, 0.14, W2 - 0.042, 0.30, 0.06, metalMat, 8);
        bx(0.075, 0.055, 0.84, W2 - 0.095, 0.79, -0.30, F.dark);
        /* 地毯上一本摊开的杂志，让地面不是死的 */
        var mag = rbox(0.24, 0.010, 0.32, 0.004, F.pillow);
        mag.position.set(0.62, 0.020, 0.92); mag.rotation.y = 0.42; scene.add(mag);
        var mag2 = rbox(0.22, 0.010, 0.30, 0.004, F.throwB);
        mag2.position.set(0.58, 0.028, 0.90); mag2.rotation.y = 0.34; scene.add(mag2);

        shadow(2.6, 1.35, -0.15, -D2 + 0.62, 0.95);
        shadow(1.35, 0.85, -0.15, 0.10, 0.8);
        shadow(0.75, 2.2, W2 - 0.22, -0.30, 0.7);
      } else if (RY === 'bedroom') {
        bed(-0.10, -D2 + 1.06, 0);
        bx(0.46, 0.44, 0.42, -1.30, 0.22, -D2 + 0.28, F.wood);
        bx(0.46, 0.44, 0.42, 1.06, 0.22, -D2 + 0.28, F.wood);
        bx(0.58, 2.05, 1.30, W2 - 0.30, 1.03, 0.55, F.lwood);
        /* 衣柜：顶部封板 + 中缝 + 两扇门的内凹缝 + 踢脚，柜体才不会看成贴墙的板 */
        bx(0.62, 0.05, 1.34, W2 - 0.30, 2.07, 0.55, F.wood);
        bx(0.02, 2.00, 0.014, W2 - 0.605, 1.03, 0.55, F.wood);
        bx(0.02, 1.86, 0.010, W2 - 0.606, 1.06, 0.55, new T.MeshStandardMaterial({ color: 0x5c4630, roughness: 0.8 }));
        bx(0.62, 0.10, 1.30, W2 - 0.30, 0.06, 0.55, F.dark);
        tableLamp(-1.30, 0.44, -D2 + 0.28);
        tableLamp(1.06, 0.44, -D2 + 0.28);
        art(1.00, 0.62, -0.10, 1.90, -D2 + 0.03);
        curtains();
        doorAt(-W2 + 0.03, 1.02, Math.PI / 2);              /* 卧室门开在左墙前段 */
        /* 衣柜两扇门的细长把手 */
        cy(0.008, 0.008, 0.22, W2 - 0.617, 1.12, 0.44, metalMat, 8);
        cy(0.008, 0.008, 0.22, W2 - 0.617, 1.12, 0.66, metalMat, 8);
        /* 床头柜上各一小摞书、一只水杯 */
        bx(0.16, 0.030, 0.12, -1.34, 0.455, -D2 + 0.30, F.throwB, 0.15);
        bx(0.15, 0.028, 0.11, -1.33, 0.484, -D2 + 0.30, F.pillow, -0.10);
        bx(0.16, 0.030, 0.12, 1.02, 0.455, -D2 + 0.30, F.pillow, -0.18);
        /* 儿童房和成人房原本一模一样，像把主卧缩小了。补一组童趣道具：
           糖果色小地毯、积木塔、小帐篷、抱枕熊，再在墙上贴几颗星 */
        if (opt.rid === 'br3') {
          /* 儿童房和成人房原本一模一样，像把主卧缩小了。
             地毯和积木挪到床尾前方的空地，默认视角就能看见（别再被床尾板挡住） */
          /* 镜头是站在床尾往里看的，床尾前方的地面整个在画面下沿以外。
             所以童趣道具放在床侧靠窗那条地面（画面里看得见），不再塞床尾 */
          /* 地垫用布纹材质并稍微转个角度：纯色平面在窗光下是一块发白的纸板（R10） */
          var kidRug = new T.Mesh(new T.PlaneGeometry(0.92, 0.86, 6, 6), fabMat('#a8c0d6', '#d9e6f1', 23, 2));
          kidRug.rotation.x = -Math.PI / 2; kidRug.rotation.z = 0.10;
          kidRug.position.set(-1.30, 0.0045, 0.04);
          kidRug.receiveShadow = true; scene.add(kidRug);
          /* 糖果色是「游戏道具」最直接的信号：积木改成低彩度的木色/灰蓝，仍然看得出是积木 */
          var blkCols = [0xbfa48d, 0xc2b08d, 0xa2ae9c, 0x9aa6b2];
          /* 积木塔：退回床尾前方的空地（镜头左移后原来的位置被床挡住、又被画布右沿切掉），
             两块垫底、两块错开叠上去，塔身比单块积木更容易一眼认出来 */
          for (var bk2 = 0; bk2 < 4; bk2++) {
            var bkx = -0.90 + (bk2 % 2) * 0.100 + (bk2 > 1 ? 0.018 : 0);
            var bky = bk2 > 1 ? 0.150 : 0.051;
            bx(0.098, 0.098, 0.098, bkx, bky, 0.575 + (bk2 > 1 ? 0.006 : 0),
              new T.MeshStandardMaterial({ color: blkCols[bk2 % 4], roughness: 0.7 }),
              bk2 > 1 ? 0.24 : 0.06);
          }
          /* 小帐篷：五边锥在默认视角里只剩一个窄三角，还是像纸片。
             换成「方形帐身 + 四棱锥屋顶 + 正对镜头的门洞和两片掀起的门帘」，
             这是儿童游戏帐篷最常见的形，正面朝镜头，门一眼看得见 */
          var tentM = new T.MeshStandardMaterial({
            map: texFabric('#a98d72', '#d6c8b4', 41, 2), color: 0xffffff,
            roughness: 0.97, metalness: 0, envMapIntensity: 0.2 });
          var tX = -1.36, tZ = -0.12, tW = 0.68, tD = 0.62, tHt = 0.92, tRoof = 0.32;
          /* R13：门洞要真的凹进去，帐身就不能再是一个实心箱。正面布墙单独做成
             一整幅挖了拱门洞的板，左右后三面用薄板，中间塞一层反面渲染的内衬
             当帐篷里壁——洞口后面是真实受光的内壁，不再是贴上去的渐变黑板 */
          var tzF = tZ + tD / 2;
          bx(0.022, tHt, tD, tX - tW / 2 + 0.011, tHt / 2, tZ, tentM);
          bx(0.022, tHt, tD, tX + tW / 2 - 0.011, tHt / 2, tZ, tentM);
          bx(tW, tHt, 0.022, tX, tHt / 2, tZ - tD / 2 + 0.011, tentM);
          var tfS = new T.Shape();
          tfS.moveTo(-tW / 2, 0); tfS.lineTo(tW / 2, 0);
          tfS.lineTo(tW / 2, tHt); tfS.lineTo(-tW / 2, tHt); tfS.lineTo(-tW / 2, 0);
          var tfH = new T.Path();
          tfH.moveTo(-0.170, 0); tfH.lineTo(-0.170, 0.66);
          tfH.absarc(0, 0.66, 0.170, Math.PI, 0, true);
          tfH.lineTo(0.170, 0); tfH.lineTo(-0.170, 0);
          tfS.holes.push(tfH);
          var tfG = new T.ShapeGeometry(tfS, 18);
          var tfUV = tfG.attributes.uv, tfP = tfG.attributes.position;
          for (var tfi = 0; tfi < tfUV.count; tfi++) {
            tfUV.setXY(tfi, (tfP.getX(tfi) + tW / 2) / tW, tfP.getY(tfi) / tHt);
          }
          /* 正面法线朝镜头、吃不到主光，只靠环境光，布面会比屋顶和侧墙暗一大截，
             看起来像一块发黑的板。给正面单独一份材质，环境光给足 */
          var tfM = tentM.clone(); tfM.envMapIntensity = 0.6;
          var tface = new T.Mesh(tfG, tfM);
          tface.position.set(tX, 0, tzF - 0.002);
          /* 单层平面投影会把自己整块命中（阴影贴图里写的就是这一层背面），
             正面布墙不投影，只接影子 */
          tface.castShadow = false; tface.receiveShadow = true;
          scene.add(tface);
          var roof = new T.Mesh(new T.ConeGeometry(tW * 0.755, tRoof, 4, 1, false), tentM);
          roof.position.set(tX, tHt + tRoof / 2 - 0.012, tZ);
          roof.rotation.y = Math.PI / 4;
          roof.castShadow = true; roof.receiveShadow = true; scene.add(roof);
          /* 屋顶压边：一圈深一点的布，让屋顶和帐身分得开 */
          bx(tW + 0.045, 0.032, tD + 0.045, tX, tHt - 0.005, tZ,
            new T.MeshStandardMaterial({ color: 0xe3cdae, roughness: 0.95, envMapIntensity: 0.2 }));
          /* 四角包边：布帐的骨架比整块方箱好认，正面两块正对镜头 */
          [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(function (c) {
            bx(0.026, tHt, 0.026, tX + c[0] * (tW / 2 - 0.001), tHt / 2, tZ + c[1] * (tD / 2 - 0.001),
              new T.MeshStandardMaterial({ color: 0x9a6640, roughness: 0.95, envMapIntensity: 0.22 }));
          });
          /* 帐篷里壁（R14）：洞里这些面以前全靠吸顶灯照亮，一关灯就退回纯黑洞。
             现在内壁本身带一张画好的明暗（上暗、下暖、两侧压暗），用不吃光的材质，
             开灯关灯洞里都看得见墙面、地垫和暖光，也不再一边纯黑一边过曝 */
          var tInC = document.createElement('canvas'); tInC.width = 192; tInC.height = 256;
          var tInG = tInC.getContext('2d');
          var tInLin = tInG.createLinearGradient(0, 0, 0, 256);
          tInLin.addColorStop(0, '#5e4832');
          tInLin.addColorStop(0.55, '#5c4730');
          tInLin.addColorStop(0.88, '#6e553a');
          tInLin.addColorStop(1, '#654e34');
          tInG.fillStyle = tInLin; tInG.fillRect(0, 0, 192, 256);
          var tInL = tInG.createLinearGradient(0, 0, 34, 0);
          tInL.addColorStop(0, 'rgba(12,7,3,0.22)');
          tInL.addColorStop(1, 'rgba(12,7,3,0)');
          tInG.fillStyle = tInL; tInG.fillRect(0, 0, 34, 256);
          var tInR = tInG.createLinearGradient(192, 0, 158, 0);
          tInR.addColorStop(0, 'rgba(12,7,3,0.22)');
          tInR.addColorStop(1, 'rgba(12,7,3,0)');
          tInG.fillStyle = tInR; tInG.fillRect(158, 0, 34, 256);
          var tInRad = tInG.createRadialGradient(96, 236, 8, 96, 236, 110);
          tInRad.addColorStop(0, 'rgba(172,133,88,0.6)');
          tInRad.addColorStop(1, 'rgba(172,133,88,0)');
          tInG.fillStyle = tInRad; tInG.fillRect(0, 0, 192, 256);
          for (var tInI = 0; tInI < 900; tInI++) {
            var tInA = 0.035 + Math.random() * 0.05;
            tInG.fillStyle = 'rgba(' + (Math.random() < 0.5 ? '0,0,0' : '255,238,214') + ',' + tInA.toFixed(3) + ')';
            tInG.fillRect(Math.random() * 192, Math.random() * 256, 2, 2);
          }
          var tInTex = new T.CanvasTexture(tInC);
          if (T.sRGBEncoding !== undefined) tInTex.encoding = T.sRGBEncoding;
          var tIn = new T.Mesh(new T.BoxGeometry(tW - 0.05, tHt - 0.03, tD - 0.05),
            new T.MeshBasicMaterial({ map: tInTex, side: T.BackSide, toneMapped: false }));
          tIn.position.set(tX, (tHt - 0.03) / 2 + 0.004, tZ);
          scene.add(tIn);
          /* 地垫铺到门槛前、靠后墙放一个抱枕：洞口里有个看得见的东西，
             一眼就知道门后是间屋子；地垫铺满到底，下沿不留黑缝 */
          var tMatM = new T.MeshBasicMaterial({ color: 0x6a5236, toneMapped: false });
          bx(tW - 0.14, 0.012, tD - 0.02, tX, 0.010, tZ + 0.004, tMatM);
          var tPil = bx(0.20, 0.075, 0.13, tX + 0.03, 0.045, tZ - tD / 2 + 0.17,
            new T.MeshBasicMaterial({ color: 0x8a6f4e, toneMapped: false }));
          tPil.rotation.y = 0.18;
          /* 门槛：一条木头压边，室内外的地面才分开 */
          bx(0.352, 0.018, 0.055, tX, 0.009, tzF - 0.006, new T.MeshStandardMaterial({ color: 0x9a6640, roughness: 0.95, envMapIntensity: 0.22 }));
          /* 门框压边：两根门柱 + 半圆拱，凸出布面 2cm，洞口才有进深 */
          var dFrameM = new T.MeshStandardMaterial({ color: 0x9a6640, roughness: 0.95, envMapIntensity: 0.22 });
          bx(0.018, 0.62, 0.026, tX - 0.179, 0.35, tZ + tD / 2 + 0.008, dFrameM);
          bx(0.018, 0.62, 0.026, tX + 0.179, 0.35, tZ + tD / 2 + 0.008, dFrameM);
          var dArch = new T.Mesh(new T.TorusGeometry(0.179, 0.010, 6, 20, Math.PI), dFrameM);
          dArch.position.set(tX, 0.66, tZ + tD / 2 + 0.008);
          scene.add(dArch);
          /* 两片门帘：窄幅布帘贴在门框外侧、只转 34°，帘子贴着门框立着，
             不往门洞里伸（R12：以前 0.13 宽只转 24°，右片斜跨半个门洞，
             1440 近景读成一块斜靠的木板）。帘面留几道褶和收窄的下摆 */
          var flapM = new T.MeshStandardMaterial({ map: texFabric('#c9a878', '#ecd8b6', 43, 2), color: 0xffffff,
            roughness: 0.97, side: T.DoubleSide, envMapIntensity: 0.2 });
          [-1, 1].forEach(function (ps) {
            var fg = new T.PlaneGeometry(0.07, 0.62, 6, 6);
            var fpos = fg.attributes.position;
            for (var vi = 0; vi < fpos.count; vi++) {
              var vx = fpos.getX(vi), vy = fpos.getY(vi);
              var v01 = (vy + 0.31) / 0.62;                  /* 0 底 → 1 顶 */
              fpos.setX(vi, vx * (0.66 + 0.34 * v01));       /* 下摆收窄 */
              fpos.setZ(vi, Math.sin((vx / 0.07 + 0.5) * Math.PI * 3.0) * 0.008 * (0.4 + 0.6 * (1 - v01)));
            }
            fg.computeVertexNormals();
            var flap = new T.Mesh(fg, flapM);
            flap.position.set(tX + ps * 0.205, 0.320, tZ + tD / 2 + 0.014);
            flap.rotation.set(0.02, ps * 0.60, ps * 0.05);
            scene.add(flap);
          });
          /* 正面门洞左边开一扇圆窗，帐篷里透光才像有人住。
             补一圈木质窗框 + 十字窗棂（R10）；R11 窗口收小一圈、往帐角挪，
             和门帘之间留出空当，两样东西才分得开 */
          var winX = tX - tW / 2 + 0.075;
          var win = new T.Mesh(new T.CircleGeometry(0.050, 18),
            new T.MeshBasicMaterial({ color: 0x2a333a, toneMapped: false }));
          win.position.set(winX, 0.615, tZ + tD / 2 + 0.004);
          scene.add(win);
          var winFrameM = new T.MeshStandardMaterial({ color: 0x9a6640, roughness: 0.95, envMapIntensity: 0.22 });
          var winF = new T.Mesh(new T.RingGeometry(0.050, 0.062, 20), winFrameM);
          winF.position.set(winX, 0.615, tZ + tD / 2 + 0.006);
          scene.add(winF);
          bx(0.008, 0.100, 0.006, winX, 0.615, tZ + tD / 2 + 0.008, winFrameM);
          bx(0.100, 0.008, 0.006, winX, 0.615, tZ + tD / 2 + 0.008, winFrameM);
          /* 屋脊小旗：先立一截旗杆再从杆顶挂旗，旗面别埋进屋顶（R10） */
          cy(0.006, 0.006, 0.21, tX + 0.004, tHt + tRoof + 0.085, tZ, metalMat, 6);
          var psh = new T.Shape();
          psh.moveTo(0, 0.075); psh.lineTo(0.17, 0.038); psh.lineTo(0, -0.06); psh.lineTo(0, 0.075);
          var pennant = new T.Mesh(new T.ShapeGeometry(psh),
            new T.MeshStandardMaterial({ color: 0xd8756a, roughness: 0.9, side: T.DoubleSide, envMapIntensity: 0.25 }));
          pennant.position.set(tX + 0.008, tHt + tRoof + 0.105, tZ); scene.add(pennant);
          /* 抱枕熊：身子 + 头 + 两只耳朵 */
          var bearM = new T.MeshStandardMaterial({ color: 0xa87850, roughness: 0.94 });
          /* 抱枕熊坐在床上靠枕头那边，比放地上更显眼也更像孩子的房间 */
          var bd = new T.Mesh(new T.SphereGeometry(0.125, 18, 14), bearM); bd.scale.y = 1.15;
          bd.position.set(0.62, 0.86, -0.40); scene.add(bd);
          var bh = new T.Mesh(new T.SphereGeometry(0.092, 18, 14), bearM);
          bh.position.set(0.62, 1.04, -0.40); scene.add(bh);
          [-1, 1].forEach(function (es) {
            var er = new T.Mesh(new T.SphereGeometry(0.034, 12, 10), bearM);
            er.position.set(0.62 + es * 0.066, 1.11, -0.40); scene.add(er);
            var eye = new T.Mesh(new T.SphereGeometry(0.012, 10, 8),
              new T.MeshBasicMaterial({ color: 0x201a16 }));
            eye.position.set(0.62 + es * 0.034, 1.055, -0.335); scene.add(eye);
          });
          /* 后墙一串三角彩旗：不管镜头怎么摆，第一眼就看得出是儿童房 */
          var bnCols = [0xb98a7a, 0xc0a374, 0x8fa889, 0x8b9db0, 0xb9a06e];
          var bsh = new T.Shape();
          bsh.moveTo(-0.085, 0); bsh.lineTo(0.085, 0); bsh.lineTo(0, -0.17); bsh.lineTo(-0.085, 0);
          var bgeo = new T.ShapeGeometry(bsh);
          for (var bi = 0; bi < 7; bi++) {
            var bt = bi / 6, bxx = -1.55 + bi * 0.52;
            var byy = 2.14 - Math.sin(bt * Math.PI) * 0.13;
            /* 自发光材质在灯光下永远是满饱和的纯色，像贴上去的贴纸；
               换成受光材质，旗子才会跟着房间的明暗一起变 */
            var bf = new T.Mesh(bgeo,
              new T.MeshStandardMaterial({ color: bnCols[bi % 5], roughness: 0.92, metalness: 0,
                side: T.DoubleSide, envMapIntensity: 0.2 }));
            bf.position.set(bxx, byy, -D2 + 0.015);   /* 三角旗尖朝下垂 */
            scene.add(bf);
          }
          /* 贯穿的绳：七面旗各贴各的，看着就是七片贴纸 */
          for (var bs = 0; bs < 6; bs++) {
            var t0 = bs / 6, t1 = (bs + 1) / 6;
            var x0 = -1.55 + bs * 0.52, x1 = x0 + 0.52;
            var y0 = 2.14 - Math.sin(t0 * Math.PI) * 0.13;
            var y1 = 2.14 - Math.sin(t1 * Math.PI) * 0.13;
            var rlen = Math.sqrt(0.52 * 0.52 + (y1 - y0) * (y1 - y0))
              + 0.006;
            var rp = new T.Mesh(new T.CylinderGeometry(0.0045, 0.0045, rlen, 5), F.dark);
            rp.position.set((x0 + x1) / 2, (y0 + y1) / 2, -D2 + 0.019);
            rp.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0),
              new T.Vector3(0.52, y1 - y0, 0).normalize());
            scene.add(rp);
          }
          /* 墙上的星星：金色 + 蓝，贴在后墙看得见的高度 */
          [0, 1, 2, 3].forEach(function (si) {
            var star = new T.Mesh(new T.CircleGeometry(0.072, 5),
              new T.MeshStandardMaterial({ color: si % 2 ? 0xb59a63 : 0x8b9db0, roughness: 0.85,
                metalness: 0, envMapIntensity: 0.2 }));
            star.position.set(-0.95 + si * 0.52, 1.46 + (si % 2) * 0.22, -D2 + 0.008);
            scene.add(star);
          });
        }
      } else if (RY === 'dining') {
        bx(1.35, 0.06, 0.92, 0, 0.74, -0.72, F.lwood);
        [[-0.55, -1.10], [0.55, -1.10], [-0.55, -0.34], [0.55, -0.34]].forEach(function (p) {
          bx(0.07, 0.72, 0.07, p[0], 0.36, p[1], F.wood);
        });
        /* 椅背要朝外：之前四面椅子的靠背全对着桌子，人像是倒着坐 */
        chair(-1.02, -0.72, Math.PI / 2);
        chair(1.02, -0.72, -Math.PI / 2);
        chair(0, -1.36, 0);
        chair(0, -0.08, Math.PI);
        var sbW = Math.min(1.5, W - 1.1), sbX = -W2 + 0.60, sbZ = -D2 + 0.22;
        bx(sbW, 0.78, 0.36, sbX, 0.43, sbZ, F.lwood);
        bx(sbW + 0.04, 0.035, 0.39, sbX, 0.837, sbZ, F.wood);       /* 台面 */
        bx(sbW, 0.10, 0.30, sbX, 0.05, sbZ + 0.02, F.dark);        /* 踢脚 */
        bx(0.009, 0.74, 0.014, sbX, 0.43, sbZ + 0.182, F.dark);    /* 中缝 */
        bx(0.14, 0.012, 0.018, sbX - sbW * 0.26, 0.66, sbZ + 0.188, metalMat);
        bx(0.14, 0.012, 0.018, sbX + sbW * 0.26, 0.66, sbZ + 0.188, metalMat);
        plant(W2 - 0.36, -D2 + 0.44, 0.95);
        /* 餐椅全部拉出来一点，桌面摆四副餐具——「有人在吃」比空桌真实得多 */
        plate(-0.42, 0.77, -0.72, 0.105); plate(0.42, 0.77, -0.72, 0.105);
        plate(0, 0.77, -1.12, 0.105); plate(0, 0.77, -0.32, 0.105);
        bowl(-0.42, 0.775, -0.60, 0.055); bowl(0.42, 0.775, -0.84, 0.055);
        glassCup(-0.30, 0.77, -0.92); glassCup(0.30, 0.77, -0.50);
        glassCup(0.12, 0.77, -1.12);
        /* 桌心：一只陶瓶插两根干枝 */
        cy(0.055, 0.040, 0.20, 0.02, 0.87, -0.72, F.ceramic, 18);
        var tw = cy(0.006, 0.004, 0.30, -0.01, 1.10, -0.73, F.throwB, 6); tw.rotation.z = 0.14;
        var tw2 = cy(0.005, 0.003, 0.24, 0.06, 1.07, -0.70, F.ceramic, 6); tw2.rotation.z = -0.18;
        /* 边柜上：两本书 + 一只果盘 */
        bx(0.20, 0.030, 0.15, -W2 + 0.52, 0.835, -D2 + 0.20, F.throwB, 0.1);
        cy(0.09, 0.07, 0.05, -W2 + 0.84, 0.845, -D2 + 0.22, F.ceramic, 20);
        wallClock(0.86, 2.02, -D2 + 0.03, 0);
        doorAt(W2 - 0.03, 0.98, -Math.PI / 2);              /* 餐厅通厨房的门 */

        shadow(1.8, 1.5, 0, -0.72, 0.95);
        shadow(0.55, 0.55, -1.02, -0.72, 0.5);
        shadow(0.55, 0.55, 1.02, -0.72, 0.5);
        shadow(0.55, 0.55, 0, -1.36, 0.5);
        shadow(0.55, 0.55, 0, -0.08, 0.5);
      } else if (RY === 'kitchen') {
        var cw = Math.max(1.4, W - 1.45), cx0 = -W2 + cw / 2 + 0.12;
        /* 白柜 + 白瓷砖墙 + 白地砖，三样白叠在一起就成了一块石膏。
           地柜改浅橡木、台面改浅石英，厨房立刻有了「材质」。 */
        var cabMat = new T.MeshStandardMaterial({ color: 0xc9b392, roughness: 0.52, metalness: 0.02, envMapIntensity: 0.42 });
        /* 柜门缝不是一条黑洞：真柜子的缝里还有侧板的反射，纯黑会一眼读出「模型」 */
        var gapMat = new T.MeshStandardMaterial({ color: 0x6d6357, roughness: 0.85, metalness: 0 });
        var topMat = new T.MeshStandardMaterial({ color: 0xeceae3, roughness: 0.24, metalness: 0.03, envMapIntensity: 0.6 });
        /* 台面和水槽的位置先算出来：台面要开孔、地柜要给盆体让出空腔 */
        var ctY = 0.882, ctT = 0.9045;
        var ctX0 = cx0 - (cw + 0.05) / 2, ctX1 = cx0 + (cw + 0.05) / 2;
        var ctZ0 = -D2 - 0.01, ctZ1 = -D2 + 0.62;
        var skX = -W2 + cw * 0.34, skZ = -D2 + 0.32;
        var hw = 0.21, hd = 0.155;                      /* 盆孔半宽、半深 */
        var hx0 = skX - hw, hx1 = skX + hw, hz0 = skZ - hd, hz1 = skZ + hd;
        var hwid = hx1 - hx0;
        /* 地柜分三段：水槽正下方留出盆体的空腔，前面补一块假抽屉面板——
           正面看是连续的一排柜门，盆底却不会顶在柜体上 */
        var cbZ = -D2 + 0.31;
        bx(hx0 - ctX0, 0.80, 0.58, (ctX0 + hx0) / 2, 0.46, cbZ, cabMat);
        bx(ctX1 - hx1, 0.80, 0.58, (hx1 + ctX1) / 2, 0.46, cbZ, cabMat);
        bx(hwid, 0.64, 0.58, skX, 0.38, cbZ, cabMat);
        bx(hwid, 0.165, 0.07, skX, 0.7775, -D2 + 0.565, cabMat);
        /* 踢脚：黑色金属材质（F.dark）在浅色地砖上会反光成一条噪点带，
           换成哑光深灰并抬离地面 6mm，和地面、阴影贴片彻底分开 */
        if (!F.toe) F.toe = new T.MeshStandardMaterial({ color: 0x5c534a, roughness: 0.95, metalness: 0.02, envMapIntensity: 0.2 });
        bx(cw, 0.088, 0.50, cx0, 0.067, -D2 + 0.35, F.toe);              /* 踢脚（底面 0.023，高过阴影贴片） */
        /* 台面：不整块铺，按水槽的位置切成四块，中间留出真正的盆孔（R9-03） */
        bx(hx0 - ctX0, 0.045, ctZ1 - ctZ0, (ctX0 + hx0) / 2, ctY, (ctZ0 + ctZ1) / 2, topMat);
        bx(ctX1 - hx1, 0.045, ctZ1 - ctZ0, (hx1 + ctX1) / 2, ctY, (ctZ0 + ctZ1) / 2, topMat);
        bx(hwid, 0.045, hz0 - ctZ0, skX, ctY, (ctZ0 + hz0) / 2, topMat);
        bx(hwid, 0.045, ctZ1 - hz1, skX, ctY, (hz1 + ctZ1) / 2, topMat);
        bx(cw, 0.68, 0.34, cx0, 1.86, -D2 + 0.18, cabMat);              /* 上柜 */
        /* 地柜门缝 + 拉手：一排柜门就是一条条竖线，没有它就是一整块板 */
        for (var ci = 1; ci < 4; ci++) {
          bx(0.005, 0.72, 0.010, cx0 - cw / 2 + cw * ci / 4, 0.46, -D2 + 0.604, gapMat);
          bx(0.16, 0.014, 0.020, cx0 - cw / 2 + cw * (ci - 0.5) / 4, 0.72, -D2 + 0.610, metalMat);
        }
        /* 冰箱：不锈钢、上下两扇门、竖把手，和旁边的木色橱柜分开 */
        var steel = new T.MeshStandardMaterial({ color: 0xd7dade, roughness: 0.26, metalness: 0.5, envMapIntensity: 0.75 });
        bx(0.66, 1.82, 0.70, W2 - 0.40, 0.93, 0.30, steel);
        bx(0.005, 1.80, 0.010, W2 - 0.732, 1.34, 0.30, gapMat);
        bx(0.012, 0.58, 0.020, W2 - 0.738, 1.63, 0.26, metalMat);
        bx(0.012, 0.58, 0.020, W2 - 0.738, 0.92, 0.26, metalMat);
        /* 挡水墙砖：台面与上柜之间那一条，是厨房照片里最典型的细节 */
        var bsp = new T.Mesh(new T.BoxGeometry(cw, 0.56, 0.018), new T.MeshStandardMaterial({
          color: 0xece9e2, roughness: 0.24, metalness: 0.02, envMapIntensity: 0.55 }));
        bsp.position.set(cx0, 1.18, -D2 + 0.012); scene.add(bsp);
        bx(cw, 0.012, 0.02, cx0, 0.915, -D2 + 0.02, metalMat);   /* 挡水边 */
        /* 上柜三扇门：门缝 + 竖把手，一块整板看着像吊着的封边板 */
        for (var ui = 1; ui < 3; ui++) {
          bx(0.005, 0.66, 0.010, cx0 - cw / 2 + cw * ui / 3, 1.86, -D2 + 0.354, gapMat);
        }
        [-W2 + cw * 0.17, -W2 + cw * 0.50, -W2 + cw * 0.83].forEach(function (hx) {
          cy(0.007, 0.007, 0.13, hx, 1.58, -D2 + 0.362, metalMat, 8);
        });
        /* 水槽：以前是台面上一块平贴片，远看台面根本没开盆（R9-03）。
           台面已经在这块开好孔，这里补 17cm 深的盆壁、渐变盆底、下水口和压边 */
        var skSteel = new T.MeshStandardMaterial({ color: 0x9aa1a7, roughness: 0.28, metalness: 0.8, envMapIntensity: 0.55 });
        var skBed = 0.175;
        /* 盆内壁比盆沿暗一档：平视时只看得见远侧内壁，够暗才读得出「凹下去了」 */
        var skInner = new T.MeshStandardMaterial({ color: 0x5a6167, roughness: 0.42, metalness: 0.6, envMapIntensity: 0.35 });
        bx(0.014, skBed, hd * 2, hx0 + 0.007, ctT - skBed / 2, skZ, skInner);
        bx(0.014, skBed, hd * 2, hx1 - 0.007, ctT - skBed / 2, skZ, skInner);
        bx(hwid, skBed, 0.014, skX, ctT - skBed / 2, hz0 + 0.007, skInner);
        bx(hwid, skBed, 0.014, skX, ctT - skBed / 2, hz1 - 0.007, skInner);
        var skc = document.createElement('canvas'); skc.width = 64; skc.height = 64;
        var skg = skc.getContext('2d');
        var skl = skg.createLinearGradient(0, 0, 0, 64);
        skl.addColorStop(0, '#2c3135'); skl.addColorStop(0.42, '#545b61');
        skl.addColorStop(0.78, '#878e94'); skl.addColorStop(1, '#b3b9be');
        skg.fillStyle = skl; skg.fillRect(0, 0, 64, 64);
        skg.globalAlpha = 0.30; skg.strokeStyle = '#31363b'; skg.lineWidth = 2;
        skg.beginPath(); skg.arc(32, 32, 8, 0, Math.PI * 2); skg.stroke();
        var skTex = new T.CanvasTexture(skc);
        if (T.sRGBEncoding !== undefined) skTex.encoding = T.sRGBEncoding;
        var skFloor = new T.Mesh(new T.PlaneGeometry(hwid - 0.02, hd * 2 - 0.02), new T.MeshBasicMaterial({ map: skTex }));
        skFloor.rotation.x = -Math.PI / 2;
        skFloor.position.set(skX, ctT - skBed + 0.004, skZ);
        scene.add(skFloor);
        cy(0.026, 0.026, 0.006, skX, ctT - skBed + 0.006, skZ, F.dark, 14);   /* 下水口 */
        /* 远侧内壁顶上一道暗线：平视时靠它读得出盆凹下去了 */
        bx(hwid - 0.02, 0.022, 0.014, skX, ctT - 0.014, hz0 + 0.018,
          new T.MeshBasicMaterial({ color: 0x3b4045 }));
        /* 盆沿：一圈不锈钢压边，正好压在台面的切缝上 */
        bx(hwid + 0.08, 0.014, 0.042, skX, ctT + 0.006, hz0 - 0.018, skSteel);
        bx(hwid + 0.08, 0.014, 0.042, skX, ctT + 0.006, hz1 + 0.018, skSteel);
        bx(0.042, 0.014, hd * 2 + 0.036, hx0 - 0.018, ctT + 0.006, skZ, skSteel);
        bx(0.042, 0.014, hd * 2 + 0.036, hx1 + 0.018, ctT + 0.006, skZ, skSteel);
        /* 洗碗海绵丢在盆里、洗洁精立在盆后：一块灰板才像「在用的水槽」 */
        bx(0.075, 0.030, 0.052, skX + 0.12, ctT - skBed + 0.030, skZ + 0.04,
          new T.MeshStandardMaterial({ color: 0xd8c86a, roughness: 0.95 }));
        cy(0.022, 0.024, 0.11, hx1 + 0.03, ctT + 0.062, hz0 - 0.055, F.ceramic, 12);
        /* 高弯龙头：立在盆后方的台面上，出水嘴甩到盆心上方 */
        cy(0.017, 0.020, 0.30, skX, ctT + 0.15, hz0 - 0.075, metalMat, 10);
        var spout = cy(0.012, 0.012, 0.115, skX, ctT + 0.296, hz0 - 0.018, metalMat, 8);
        spout.rotation.x = Math.PI / 2;
        cy(0.010, 0.010, 0.075, skX, ctT + 0.245, hz0 - 0.075, metalMat, 8);
        /* 砧板、烧水壶、一罐调料：台面有东西才像在用 */
        bx(0.22, 0.020, 0.17, -W2 + cw * 0.99, 0.915, -D2 + 0.44, F.lwood, 0.18);
        /* 烧水壶：壶身 + 壶嘴 + 提梁 + 壶盖钮。以前只有一只光面圆柱，
           看不出是壶（R10） */
        var kx = -W2 + cw * 0.95, kz = -D2 + 0.20;
        /* 壶身：下宽上略收的壶形（R12：上一版收腰又放肩，渲染成沙漏/花瓶）；
           壶盖直径收到比壶颈小一号，不再像搁在口沿上的碟子。
           R13：肩头补几段收口过渡，直筒截断的硬肩改成圆肩，不再像一只桶 */
        var kPr = [[0.070, 0.000], [0.070, 0.006], [0.068, 0.020], [0.064, 0.055],
                   [0.061, 0.095], [0.059, 0.125], [0.058, 0.140], [0.056, 0.149],
                   [0.052, 0.156], [0.044, 0.160], [0.033, 0.161]].map(function (p) {
          return new T.Vector2(p[0], p[1]);
        });
        var kBody = new T.Mesh(new T.LatheGeometry(kPr, 18), metalMat);
        kBody.position.set(kx, 0.904, kz);
        kBody.castShadow = true; kBody.receiveShadow = true; scene.add(kBody);
        cy(0.035, 0.034, 0.011, kx, 1.063, kz, metalMat, 16);                      /* 壶盖 */
        var knob = new T.Mesh(new T.SphereGeometry(0.012, 10, 8), F.dark);
        knob.position.set(kx, 1.0735, kz); scene.add(knob);
        /* 壶嘴：两段折上去、末端收成细尖，尖端留一个暗口（R11：以前是一根直筒平口） */
        var sp1 = cy(0.016, 0.021, 0.068, kx + 0.071, 1.030, kz, metalMat, 8);
        sp1.rotation.z = -0.85;
        var sp2 = cy(0.0055, 0.016, 0.060, kx + 0.106, 1.080, kz, metalMat, 8);
        sp2.rotation.z = -0.34;
        var spTip = new T.Mesh(new T.SphereGeometry(0.006, 8, 6),
          new T.MeshBasicMaterial({ color: 0x0d0b09, toneMapped: false }));
        spTip.position.set(kx + 0.116, 1.108, kz); scene.add(spTip);
        /* 提梁：一根从壶壁上沿跨过去的弯管，两端压进壶身
           （R11：以前半圆环两脚悬在壶口上方 1cm，像浮着） */
        /* 提梁绕壶轴转 32°：两端错开壶嘴那一侧，免得梁脚和壶嘴连成一根（R12） */
        var hp = [[0.050, 1.038], [0.080, 1.066], [0.072, 1.096], [0.000, 1.106],
                  [-0.072, 1.096], [-0.080, 1.066], [-0.050, 1.038]].map(function (p) {
          return new T.Vector3(kx + p[0] * Math.cos(0.56), p[1], kz - p[0] * Math.sin(0.56));
        });
        var kh = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(hp), 24, 0.014, 6, false), metalMat);
        kh.castShadow = true; scene.add(kh);

        /* 灶台：黑色玻璃面板 + 四圈灶眼，比一块纯黑贴片好认 */
        bx(0.62, 0.014, 0.50, -W2 + cw * 0.70, 0.9115, -D2 + 0.30,
          new T.MeshStandardMaterial({ color: 0x101113, roughness: 0.12, metalness: 0.3, envMapIntensity: 0.5 }));
        var ckC = document.createElement('canvas'); ckC.width = 128; ckC.height = 104;
        var ckg = ckC.getContext('2d');
        ckg.fillStyle = '#1b1c1f'; ckg.fillRect(0, 0, 128, 104);
        [[34, 30, 15], [94, 30, 12], [34, 74, 12], [94, 74, 15]].forEach(function (r) {
          ckg.strokeStyle = 'rgba(198,203,208,0.55)'; ckg.lineWidth = 3;
          ckg.beginPath(); ckg.arc(r[0], r[1], r[2], 0, Math.PI * 2); ckg.stroke();
          ckg.strokeStyle = 'rgba(160,166,172,0.28)'; ckg.lineWidth = 1.5;
          ckg.beginPath(); ckg.arc(r[0], r[1], r[2] * 0.52, 0, Math.PI * 2); ckg.stroke();
        });
        var ckTex = new T.CanvasTexture(ckC);
        if (T.sRGBEncoding !== undefined) ckTex.encoding = T.sRGBEncoding;
        var ckTop = new T.Mesh(new T.PlaneGeometry(0.60, 0.48), new T.MeshBasicMaterial({ map: ckTex }));
        ckTop.rotation.x = -Math.PI / 2;
        ckTop.position.set(-W2 + cw * 0.70, 0.9192, -D2 + 0.30);
        scene.add(ckTop);
        /* 灶眼：平面贴图在默认的平视机位下几乎看不见（R10）。
           补四圈立起来的铸铁灶圈 + 中心火盖，侧平视也能读出台面有灶 */
        var brnX = -W2 + cw * 0.70, brnZ = -D2 + 0.30;
        var brnM = new T.MeshStandardMaterial({ color: 0x565b60, roughness: 0.38, metalness: 0.72, envMapIntensity: 0.55 });
        var capM = new T.MeshStandardMaterial({ color: 0x24262a, roughness: 0.55, metalness: 0.5 });
        [[-0.145, -0.115, 0.072], [-0.145, 0.115, 0.058], [0.145, -0.115, 0.058], [0.145, 0.115, 0.072]].forEach(function (b) {
          var ring = new T.Mesh(new T.TorusGeometry(b[2], 0.0045, 6, 20), brnM);
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(brnX + b[0], 0.9215, brnZ + b[1]);
          scene.add(ring);
          cy(0.016, 0.016, 0.012, brnX + b[0], 0.9255, brnZ + b[1], capM, 10);
        });
        /* 灶台上方的抽油烟机：上柜下方一块深色不锈钢罩 + 底面进风板 */
        var hdM = new T.MeshStandardMaterial({ color: 0x8d949c, roughness: 0.34, metalness: 0.62, envMapIntensity: 0.5 });
        bx(0.72, 0.13, 0.44, -W2 + cw * 0.70, 1.455, -D2 + 0.235, hdM);
        bx(0.62, 0.018, 0.34, -W2 + cw * 0.70, 1.384, -D2 + 0.22,
          new T.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.7, metalness: 0.2 }));
        bx(0.14, 0.03, 0.06, -W2 + cw * 0.70 - 0.26, 1.40, -D2 + 0.42,
          new T.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.5, metalness: 0.3 }));
        wallClock(0.95, 2.02, -D2 + 0.03, 0);
        doorAt(0.98, -D2 + 0.03, 0);

        shadow(cw + 0.5, 1.0, -W2 + cw / 2 + 0.12, -D2 + 0.31, 0.6);
        shadow(0.85, 0.9, W2 - 0.38, 0.30, 0.6);
      } else if (RY === 'bath') {
        /* 浴室柜：柜体抬起来坐在一条内缩的深色踢脚上，柜底留出 5cm 暗缝，
           再让自动接触阴影压在地面上——否则就是一只贴地悬空的棕色箱子（QA Y7-02） */
        if (!F.toe) F.toe = new T.MeshStandardMaterial({ color: 0x5c534a, roughness: 0.95, metalness: 0.02, envMapIntensity: 0.2 });
        bx(0.84, 0.085, 0.40, -0.42, 0.0425, -D2 + 0.235, F.toe);
        bx(0.92, 0.72, 0.48, -0.42, 0.47, -D2 + 0.24, F.lwood);
        /* 两扇柜门 + 门缝 + 两只拉手，正面一整块平板最出戏 */
        bx(0.88, 0.66, 0.014, -0.42, 0.47, -D2 + 0.483, F.lwood);
        bx(0.008, 0.64, 0.016, -0.42, 0.47, -D2 + 0.487, F.dark);
        bx(0.10, 0.012, 0.018, -0.64, 0.60, -D2 + 0.492, metalMat);
        bx(0.10, 0.012, 0.018, -0.20, 0.60, -D2 + 0.492, metalMat);
        bx(0.95, 0.10, 0.50, -0.42, 0.88, -D2 + 0.24, F.white);
        cy(0.17, 0.14, 0.10, -0.42, 0.95, -D2 + 0.24, F.white, 24);
        mirrorPanel(-0.42, 1.42, -D2 + 0.02, 0.80, 0.74, 0);
        /* 镜柜：中间一道门缝 + 两只小拉手，一块灰板才像镜柜门 */
        bx(0.006, 0.70, 0.02, -0.42, 1.42, -D2 + 0.038, F.dark);
        [-0.10, 0.10].forEach(function (hx2) {
          cy(0.006, 0.006, 0.055, -0.42 + hx2, 1.24, -D2 + 0.045, metalMat, 6);
        });
        /* 马桶：底座收腰 + 椭圆圈 + 水箱 + 按钮，方盒子太出戏 */
        var wcX = W2 - 0.38, wcZ = -D2 + 0.52;
        bx(0.34, 0.16, 0.30, wcX, 0.09, wcZ, F.white);
        var bowlM = cy(0.19, 0.15, 0.22, wcX, 0.26, wcZ + 0.02, F.white, 22);
        bowlM.scale.set(1.0, 1.0, 1.25);
        var seatM = cy(0.20, 0.20, 0.045, wcX, 0.385, wcZ + 0.02, F.white, 22);
        seatM.scale.set(1.0, 1.0, 1.22);
        bx(0.36, 0.30, 0.15, wcX, 0.60, wcZ - 0.22, F.white);
        /* 水箱盖略出檐 + 盖板 + 座圈：不然马桶就是方墩 + 圆柱 */
        bx(0.39, 0.028, 0.175, wcX, 0.764, wcZ - 0.22, F.white);
        var lidM = cy(0.185, 0.200, 0.030, wcX, 0.407, wcZ + 0.02, F.white, 22);
        lidM.scale.set(1.0, 1.0, 1.20);
        bx(0.16, 0.02, 0.05, wcX, 0.79, wcZ - 0.20, metalMat);
        /* 淋浴区：一条挡水石 + 墙上的花洒，不做玻璃隔断（挡在镜头前会把画面割两半） */
        bx(0.90, 0.05, 0.90, -W2 + 0.52, 0.025, 0.62, new T.MeshStandardMaterial({ color: 0xe6e3db, roughness: 0.35 }));
        cy(0.06, 0.06, 0.012, -W2 + 0.20, 0.012, 0.62, metalMat, 14);
        var spipe = cy(0.010, 0.010, 0.34, -W2 + 0.24, 2.02, 0.52, metalMat, 8);
        var sarm = cy(0.008, 0.008, 0.26, -W2 + 0.36, 2.19, 0.52, metalMat, 8); sarm.rotation.z = Math.PI / 2;
        var shead = cy(0.105, 0.105, 0.022, -W2 + 0.50, 2.185, 0.52, metalMat, 22);
        bx(0.34, 0.018, 0.16, -0.10, 1.30, -D2 + 0.10, metalMat);   /* 侧边小置物板，别挡镜面 */
        /* 淋浴玻璃：一扇固定扇 + 顶部贴墙横杆，透明材质不割画面，但一眼看出这里是淋浴区 */
        var gMat = new T.MeshStandardMaterial({ color: 0xdfeaf2, roughness: 0.05, metalness: 0.0,
          transparent: true, opacity: 0.15, envMapIntensity: 1.3, side: T.DoubleSide, depthWrite: false });
        var gpl = new T.Mesh(new T.PlaneGeometry(0.86, 1.92), gMat);
        gpl.rotation.y = Math.PI / 2;
        gpl.position.set(-W2 + 0.92, 1.01, 0.62);
        scene.add(gpl);
        var gt = cy(0.009, 0.009, 0.88, -W2 + 0.92, 1.99, 0.62, metalMat, 8); gt.rotation.x = Math.PI / 2;
        /* 毛巾杆 + 挂着的毛巾、台面上的龙头和漱口杯 */
        var tb = cy(0.010, 0.010, 0.44, W2 - 0.05, 1.30, 0.02, metalMat, 8);
        tb.rotation.x = Math.PI / 2;
        towel(W2 - 0.078, 1.13, 0.02, 0.40, 0.34, -Math.PI / 2);
        cy(0.011, 0.011, 0.17, -0.42, 1.02, -D2 + 0.15, metalMat, 8);
        cy(0.028, 0.026, 0.09, -0.18, 1.00, -D2 + 0.22, F.ceramic, 12);
        /* 淋浴区的地垫 + 两瓶洗浴露 */
        bx(0.62, 0.012, 0.40, -0.62, 0.008, 0.46, F.pillow);
        cy(0.024, 0.024, 0.16, -W2 + 0.22, 0.08, 0.86, F.ceramic, 10);
        cy(0.021, 0.021, 0.13, -W2 + 0.30, 0.065, 0.92, F.white, 10);
        doorAt(W2 - 0.03, 0.62, -Math.PI / 2);

        shadow(0.6, 0.75, W2 - 0.36, -D2 + 0.55, 0.55);   /* 马桶 / 浴室柜的柜脚阴影交给 autoContact */
      } else if (RY === 'balcony') {
        bx(0.62, 0.86, 0.60, -W2 + 0.42, 0.43, -D2 + 0.34, F.white);
        /* 洗衣机门：一块纯黑圆片一眼就是模型。做凹进去的门板 + 不锈钢压圈 +
           黑胶圈 + 深色玻璃 + 高光，再加控制面板和底脚，远看才像台机器 */
        var wcx = -W2 + 0.42, wcz = -D2 + 0.645;
        var panelM = new T.MeshStandardMaterial({ color: 0xd3d7db, roughness: 0.42, metalness: 0.12, envMapIntensity: 0.5 });
        var recess = new T.Mesh(new T.CircleGeometry(0.245, 34), panelM);
        recess.position.set(wcx, 0.50, wcz + 0.001); scene.add(recess);
        var ringM = new T.MeshStandardMaterial({ color: 0xa8aeb5, roughness: 0.24, metalness: 0.78, envMapIntensity: 1.0 });
        var ring = new T.Mesh(new T.RingGeometry(0.198, 0.232, 34), ringM);
        ring.position.set(wcx, 0.50, wcz + 0.004); scene.add(ring);
        var gaskM = new T.MeshStandardMaterial({ color: 0x1c1e20, roughness: 0.85, metalness: 0.02 });
        var gask = new T.Mesh(new T.RingGeometry(0.180, 0.198, 30), gaskM);
        gask.position.set(wcx, 0.50, wcz + 0.006); scene.add(gask);
        var glassM = new T.MeshStandardMaterial({ color: 0x151a1f, roughness: 0.09, metalness: 0.45, envMapIntensity: 1.25 });
        var drum = new T.Mesh(new T.CircleGeometry(0.180, 34), glassM);
        drum.position.set(wcx, 0.50, wcz + 0.005); scene.add(drum);
        var glint = new T.Mesh(new T.RingGeometry(0.085, 0.122, 26, 1, 0.5, 1.15),
          new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.20, depthWrite: false }));
        glint.position.set(wcx, 0.50, wcz + 0.007); scene.add(glint);
        /* 控制面板：一条深灰条 + 白色旋钮 + 两颗指示灯 */
        var ctrlM = new T.MeshStandardMaterial({ color: 0x2e343a, roughness: 0.38, metalness: 0.25, envMapIntensity: 0.5 });
        bx(0.52, 0.115, 0.014, wcx, 0.775, wcz + 0.004, ctrlM);
        var knobM = new T.MeshStandardMaterial({ color: 0xe7e9ea, roughness: 0.3, metalness: 0.15, envMapIntensity: 0.7 });
        var knob = cy(0.032, 0.032, 0.026, wcx + 0.135, 0.775, wcz + 0.018, knobM, 20);
        knob.rotation.x = Math.PI / 2;
        cy(0.007, 0.007, 0.008, wcx - 0.10, 0.775, wcz + 0.012, new T.MeshBasicMaterial({ color: 0x9ad0a2 }), 10).rotation.x = Math.PI / 2;
        [0.06, 0.30].forEach(function (fz) {
          cy(0.022, 0.026, 0.045, wcx + fz - 0.18, 0.022, -D2 + 0.10, gaskM, 10);
        });
        plant(W2 - 0.45, -D2 + 0.40, 1.15);
        plant(0.40, D2 - 0.40, 0.85);
        /* 小桌：以前是一块桌面加一块立着的背板，远看就是一块莫名其妙的大棕板。
           改成四条腿 + 底层搁板的边几 */
        bx(0.44, 0.045, 0.38, 0.55, 0.455, -0.10, F.lwood);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) {
          bx(0.035, 0.44, 0.035, 0.55 + q[0] * 0.185, 0.22, -0.10 + q[1] * 0.155, F.wood);
        });
        bx(0.42, 0.022, 0.36, 0.55, 0.16, -0.10, F.lwood);
        /* 角落清洁角：一把拖把 + 一只水桶（阳台常见摆法）。
           这里不再挂晾晒衣物——挂一排浅色布在缩略图里会被看成三头吊灯（QA R4-02） */
        var mop = cy(0.010, 0.010, 1.30, -W2 + 0.98, 0.68, -D2 + 0.22, F.lwood, 8);
        mop.rotation.z = 0.10;
        /* 杆子底下接一块拖布头，孤零零一根杆看着像悬在半空 */
        bx(0.20, 0.055, 0.13, -W2 + 1.045, 0.032, -D2 + 0.22,
          new T.MeshStandardMaterial({ color: 0x8d8d8d, roughness: 1 }));
        bx(0.22, 0.07, 0.12, -W2 + 0.92, 0.05, -D2 + 0.22, F.dark);
        cy(0.13, 0.10, 0.26, -W2 + 1.20, 0.13, -D2 + 0.30,
          new T.MeshStandardMaterial({ color: 0x9fb6c6, roughness: 0.8, metalness: 0 }), 14);
        /* 小桌上叠两条毛巾：一眼是布料，不是灯罩 */
        bx(0.26, 0.05, 0.20, 0.55, 0.503, -0.10, new T.MeshStandardMaterial({ color: 0xc9b49a, roughness: 0.98, metalness: 0 }));
        bx(0.24, 0.04, 0.18, 0.55, 0.548, -0.10, new T.MeshStandardMaterial({ color: 0xa9bccd, roughness: 0.98, metalness: 0 }));
        /* 角落两盆小绿植 + 一只小凳 */
        plant(0.95, -D2 + 0.20, 0.52);
        plant(-0.20, D2 - 0.35, 0.45);
        cy(0.16, 0.15, 0.34, -0.55, 0.17, 0.62, F.lwood, 14);
        doorAt(W2 - 0.03, 0.35, -Math.PI / 2);

        shadow(1.0, 1.0, -W2 + 0.42, -D2 + 0.50, 0.7);
        shadow(0.6, 0.6, 0.55, -0.10, 0.5);
      } else if (RY === 'hall') {
        /* 鞋柜：柜体 + 台面 + 两扇门缝 + 拉手，一块光板在玄关等于一扇封死的门 */
        bx(1.04, 0.96, 0.36, -0.38, 0.50, -D2 + 0.20, F.lwood);
        bx(1.08, 0.04, 0.40, -0.38, 1.00, -D2 + 0.21, F.white);
        if (!F.toe) F.toe = new T.MeshStandardMaterial({ color: 0x5c534a, roughness: 0.95, metalness: 0.02, envMapIntensity: 0.2 });
        bx(1.04, 0.068, 0.30, -0.38, 0.062, -D2 + 0.23, F.toe);
        bx(0.010, 0.90, 0.014, -0.38, 0.50, -D2 + 0.384, F.dark);
        bx(0.16, 0.012, 0.018, -0.60, 0.72, -D2 + 0.390, metalMat);
        bx(0.16, 0.012, 0.018, -0.16, 0.72, -D2 + 0.390, metalMat);
        mirrorPanel(0.62, 1.50, -D2 + 0.02, 0.66, 1.10, 0);
        bx(0.34, 0.09, 0.90, W2 - 0.32, 0.44, 0.55, F.wood);
        bx(0.30, 0.42, 0.06, W2 - 0.32, 0.21, 0.16, F.dark);
        bx(0.30, 0.42, 0.06, W2 - 0.32, 0.21, 0.94, F.dark);
        /* 右墙原本一大片空白。一根挂衣杆 + 两件外套 + 一只布袋，
           玄关才有「进门脱外套」的样子（第九轮 R9-01）。
           杆离墙 14cm、肩线压到杆下 10cm，衣服挂上去也压不住杆。
           R11：外套改成旋转体——肩最宽、腰微收、下摆再放开，加立领、
           前襟那道缝和袖口。以前是上窄下宽的八棱柱，近看就是一只布筒 */
        var rodY = 1.70, rodX = W2 - 0.16;
        var rod = cy(0.014, 0.014, 1.00, rodX, rodY, 0.55, metalMat, 12);
        rod.rotation.x = Math.PI / 2;
        [0.08, 1.02].forEach(function (bz) {
          bx(0.145, 0.026, 0.026, W2 - 0.078, rodY, bz, metalMat);   /* 托杆 */
          bx(0.028, 0.10, 0.028, W2 - 0.014, rodY - 0.02, bz, metalMat);
        });
        var shY = rodY - 0.10;
        var coatMesh = function (z, w, h, colHex) {
          var cc = new T.Color(colHex);
          var cm = new T.MeshStandardMaterial({ color: cc.clone(), roughness: 0.95, metalness: 0,
            envMapIntensity: 0.06 });
          var cmDk = new T.MeshStandardMaterial({ color: cc.clone().multiplyScalar(0.55),
            roughness: 0.96, metalness: 0, envMapIntensity: 0.05 });
          var cd = w * 0.44;                                   /* 衣服前后的厚度 */
          var cx = W2 - 0.04 - cd / 2;
          /* 身形：下摆 → 微收的腰 → 最宽的肩 → 斜下到领口，一圈转出来 */
          var prof = [[0.470, 0.000], [0.468, 0.018], [0.452, 0.070], [0.440, 0.164],
                      [0.434, 0.351], [0.438, 0.491], [0.458, 0.608], [0.492, 0.749],
                      [0.510, 0.842], [0.505, 0.871], [0.420, 0.930], [0.230, 0.971],
                      [0.120, 0.988], [0.105, 1.000]].map(function (p) {
            return new T.Vector2(p[0] * w, p[1] * h);
          });
          var body = new T.Mesh(new T.LatheGeometry(prof, 14), cm);
          body.scale.x = cd / w;
          body.position.set(cx, shY - h, z);
          body.castShadow = true; body.receiveShadow = true; scene.add(body);
          /* 下摆：底边压一道深色边，下摆才有重量、不「一刀切」 */
          var hem = new T.Mesh(new T.CylinderGeometry(w * 0.472, w * 0.474, 0.05, 14, 1, true), cmDk);
          hem.scale.x = cd / w;
          hem.position.set(cx, shY - h + 0.022, z); scene.add(hem);
          /* 立领：领口往上翻开一圈 */
          var col = new T.Mesh(new T.CylinderGeometry(w * 0.128, w * 0.098, 0.06, 12, 1, true), cmDk);
          col.scale.x = cd / w;
          col.position.set(cx, shY - 0.010, z); scene.add(col);
          /* 前襟：正面一道深色缝，衣服才有正反 */
          bx(0.006, h * 0.58, 0.014, cx - cd * 0.5 - 0.002, shY - h * 0.34, z, cmDk);
          /* 两只袖子挂在肩外，袖口压一道深边，和衣身分得开 */
          [-1, 1].forEach(function (s) {
            var sl = new T.Mesh(new T.CylinderGeometry(w * 0.085, w * 0.105, h * 0.62, 8, 1, false), cm);
            sl.scale.x = 0.72;
            sl.position.set(cx - cd * 0.06, shY - 0.10 - h * 0.31, z + s * (w * 0.505));
            sl.rotation.x = s * 0.04;
            sl.castShadow = true; scene.add(sl);
            var cuff = new T.Mesh(new T.CylinderGeometry(w * 0.109, w * 0.109, h * 0.045, 8, 1, false), cmDk);
            cuff.scale.x = 0.72;
            cuff.position.set(cx - cd * 0.06, shY - 0.10 - h * 0.605, z + s * (w * 0.515));
            scene.add(cuff);
          });
          /* 衣架：钩住杆的细铁丝 + 一条细金属横肩（R11：以前是一块深色大板，
             盖在肩上像块隔板） */
          cy(0.005, 0.005, 0.115, rodX, rodY - 0.055, z, metalMat, 6);
          bx(cd * 0.16, 0.014, w * 0.50, cx, shY + 0.006, z, metalMat);
        };
        coatMesh(0.26, 0.46, 0.74, 0x2f353b);
        coatMesh(0.74, 0.42, 0.66, 0x4a3a28);
        /* 布袋：以前塞在右墙长凳底下，三个机位都看不见（R10）。
           挪到鞋柜右侧靠墙的地上，进门顺手放下的包，默认视角一眼能看到 */
        var bag = rbox(0.11, 0.28, 0.20, 0.02,
          new T.MeshStandardMaterial({ map: texFabric('#7b6a57', '#b3a28d', 29, 2), roughness: 0.97, envMapIntensity: 0.14 }));
        bag.position.set(0.28, 0.145, -D2 + 0.46); bag.rotation.y = 0.42; bag.rotation.z = 0.05;
        scene.add(bag);
        /* 提手：半圈细弧从袋口跨过去。圆心比袋口低 1.7cm，
           弧脚埋进袋身里，不再露在袋口上方（R11） */
        var bh2 = new T.Mesh(new T.TorusGeometry(0.048, 0.005, 6, 12, Math.PI), F.dark);
        bh2.position.set(0.283, 0.268, -D2 + 0.455); bh2.rotation.y = 0.42; bh2.rotation.z = 0.05; scene.add(bh2);
        rug(0.90, 1.7, -0.10, 0.60);
        plant(W2 - 0.32, D2 - 0.42, 0.8);
        /* 入户门 + 凳子下的一双鞋 */
        doorAt(-W2 + 0.03, 1.02, Math.PI / 2);
        slippers(W2 - 0.34, D2 - 0.70, Math.PI / 2);
        /* 雨伞桶 */
        cy(0.058, 0.064, 0.32, -W2 + 0.34, 0.16, -D2 + 0.62, F.pot, 14);
        var um = cy(0.012, 0.020, 0.62, -W2 + 0.34, 0.44, -D2 + 0.62, F.dark, 8); um.rotation.z = 0.10;
        rug(0.80, 0.46, -0.10, D2 - 0.42);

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
        /* 书架：做开放格。一整块厚木板立在墙边，看着像一扇封死的门。 */
        var bkx = 0.88, bkz = -D2 + 0.19, bkW = 0.92, bkD = 0.34, bkT = 1.94;
        bx(0.035, bkT, bkD, bkx - bkW / 2 + 0.018, bkT / 2, bkz, F.wood);
        bx(0.035, bkT, bkD, bkx + bkW / 2 - 0.018, bkT / 2, bkz, F.wood);
        bx(bkW, 0.035, bkD, bkx, bkT, bkz, F.wood);
        bx(bkW, 0.035, bkD, bkx, 0.018, bkz, F.wood);
        bx(bkW - 0.07, bkT - 0.07, 0.02, bkx, bkT / 2, bkz - bkD / 2 + 0.012, F.lwood);
        [0.42, 0.86, 1.30, 1.72].forEach(function (yy) {
          bx(bkW - 0.07, 0.024, bkD - 0.03, bkx, yy, bkz, F.lwood);
        });
        /* 每层一排书，高矮、厚薄、颜色都错开 */
        var bkCols2 = [0x6a3a2c, 0x27373d, 0x9a7a3e, 0x2f3440, 0x7a4a30, 0x3f5236];
        [0.036, 0.432, 0.872, 1.312, 1.732].forEach(function (base, ri) {
          var nn = 5 + (ri % 2) * 2;
          for (var bi2 = 0; bi2 < nn; bi2++) {
            var hh = 0.17 + ((bi2 * 3 + ri * 2) % 5) * 0.016;
            var bwd = 0.026 + (bi2 % 3) * 0.009;
            var bxx2 = bkx - bkW / 2 + 0.105 + bi2 * 0.062;
            bx(bwd, hh, 0.155, bxx2, base + hh / 2, bkz + 0.055,
              new T.MeshStandardMaterial({ color: bkCols2[(bi2 + ri) % 6], roughness: 0.84, envMapIntensity: 0.18 }));
            /* 书脊上下两道烫金细条：一排纯色方块才像积木 */
            [base + hh - 0.022, base + 0.022].forEach(function (sy) {
              bx(bwd + 0.001, 0.006, 0.012, bxx2, sy, bkz + 0.055 + 0.076, F.gold);
            });
          }
        });
        /* 一层横放的一摞书，再加一本斜倚着的：整齐一排竖书像建材样品 */
        for (var pz2 = 0; pz2 < 4; pz2++) {
          bx(0.24, 0.028, 0.17, bkx + 0.22, 0.472 + pz2 * 0.030, bkz + 0.04,
            new T.MeshStandardMaterial({ color: bkCols2[pz2 % 6], roughness: 0.86, envMapIntensity: 0.18 }), 0.04 * pz2);
        }
        var lean = bx(0.036, 0.20, 0.15, bkx - 0.05, 0.532, bkz + 0.05,
          new T.MeshStandardMaterial({ color: 0x8a6a52, roughness: 0.84, envMapIntensity: 0.18 }));
        lean.rotation.z = -0.26;
        rug(1.3, 1.0, -0.45, 0.55);
        /* 书桌原本空着。摆一台笔记本、一只杯、一摞纸和笔筒，桌子才有人用过 */
        var dskY = 0.765;
        bx(0.20, 0.008, 0.30, -0.30, dskY + 0.004, -D2 + 0.40, new T.MeshStandardMaterial({ color: 0x8f9498, roughness: 0.4, metalness: 0.5 }));
        var scrn = new T.Mesh(new T.PlaneGeometry(0.20, 0.26),
          new T.MeshStandardMaterial({ color: 0x2b3037, roughness: 0.25, metalness: 0.3, side: T.DoubleSide }));
        scrn.position.set(-0.30, dskY + 0.14, -D2 + 0.55); scrn.rotation.x = -0.20; scene.add(scrn);
        cy(0.036, 0.030, 0.095, 0.02, dskY + 0.048, -D2 + 0.30, F.ceramic, 16);
        bx(0.21, 0.026, 0.29, 0.28, dskY + 0.013, -D2 + 0.40, F.white, 0.12);
        bx(0.20, 0.020, 0.28, 0.29, dskY + 0.036, -D2 + 0.42, new T.MeshStandardMaterial({ color: 0xf2eee5, roughness: 0.9 }), -0.08);
        cy(0.030, 0.026, 0.115, 0.44, dskY + 0.058, -D2 + 0.30, F.pot, 14);
        var pen = cy(0.005, 0.005, 0.15, 0.44, dskY + 0.095, -D2 + 0.30, F.dark, 6);
        pen.rotation.z = 0.22;
        plant(-W2 + 0.42, D2 - 0.42, 0.85);
        /* 书桌台灯、书架上立着的几本书、脚边一只纸篓 */
        tableLamp(-0.98, 0.765, -D2 + 0.30);
        cy(0.09, 0.07, 0.24, -1.20, 0.12, -D2 + 0.86, F.dark, 14);
        doorAt(-W2 + 0.03, 0.95, Math.PI / 2);

        shadow(1.7, 1.0, -0.30, -D2 + 0.44, 0.65);
        shadow(1.1, 0.65, 0.95, -D2 + 0.17, 0.6);
      }

      /* 灯光 */
      /* 冷灰的环境光会把米色布艺染成灰褐：室内反弹光其实是暖的 */
      var amb = new T.AmbientLight(0xc2b6a4, 0.024); scene.add(amb);
      var hemi = new T.HemisphereLight(0xeaf0ff, 0xc9bca8, 0.20); scene.add(hemi);
      /* 窗光：从左窗斜射进房间，给出方向感和明暗过渡，并投软阴影 */
      /* 环境贴图是整间房的「隐形大灯」：它比任何一盏灯都亮，把所有明暗都抹平。
         压到 0.34 之后，窗光和吊灯才真的在决定画面。 */
      scene.traverse(function (o) {
        if (!o.isMesh) return;
        var mmE = o.material;
        if (!mmE || !mmE.isMeshStandardMaterial || mmE.envMapIntensity == null) return;
        mmE.envMapIntensity = Math.min(mmE.envMapIntensity, 0.34);
      });
      /* 小物件（书本、积木、摆件）默认吃满环境贴图会被洗成糖果色；
         只给小件压 envMapIntensity，墙地家具这些大面保持原样 */
      scene.traverse(function (o) {
        if (!o.isMesh || !o.geometry) return;
        var mm0 = o.material;
        if (!mm0 || !mm0.isMeshStandardMaterial || mm0.envMapIntensity !== 1) return;
        o.geometry.computeBoundingBox();
        var bb0 = o.geometry.boundingBox;
        var mx0 = Math.max(bb0.max.x - bb0.min.x, bb0.max.y - bb0.min.y, bb0.max.z - bb0.min.z);
        if (mx0 > 0.9) return;
        mm0.envMapIntensity = 0.3;
      });

      /* ---- 自动接触阴影 ----
         照片里每件站地的家具，底边和地面之间都压着一条暗边。手工只压了大件，
         洗衣机、水桶、花盆这些就浮在浅色地砖上。这里给所有「挨地 + 自己投影」
         的实体补一层柔和暗影；已被手工 shadow() 压住的不重复叠，免得发黑。 */
      try { (function autoContact() {
        var aoMat = new T.MeshBasicMaterial({ map: radialTexture(T, false), transparent: true,
          depthWrite: false, color: 0x000000, opacity: 0.34 });
        var box = new T.Box3(), cen = new T.Vector3(), list = [];
        scene.traverse(function (o) {
          if (!o.isMesh || !o.castShadow) return;
          var m = o.material;
          if (!m || m.transparent) return;
          box.setFromObject(o);
          var sx = box.max.x - box.min.x, sz = box.max.z - box.min.z;
          if (box.min.y > 0.145 || box.max.y < 0.12) return;
          if (sx < 0.16 || sz < 0.16) return;
          cen.copy(box.min).add(box.max).multiplyScalar(0.5);
          for (var i = 0; i < SHADOWS.length; i++) {
            var sm = SHADOWS[i];
            if (Math.abs(cen.x - sm.x) < sm.w * 0.45 && Math.abs(cen.z - sm.z) < sm.d * 0.45) return;
          }
          for (var j = 0; j < list.length; j++) {
            if (Math.abs(cen.x - list[j][0]) < 0.14 && Math.abs(cen.z - list[j][1]) < 0.14) {
              if (sx * sz > list[j][2] * list[j][3]) list[j] = [cen.x, cen.z, sx, sz];
              return;
            }
          }
          list.push([cen.x, cen.z, sx, sz]);
        });
        list.forEach(function (a) {
          var pl = new T.Mesh(new T.PlaneGeometry(a[2] * 1.06, a[3] * 1.06), aoMat);
          pl.rotation.x = -Math.PI / 2;
          pl.position.set(a[0] + 0.012, 0.0075, a[1] - 0.010);
          pl.renderOrder = 1;
          scene.add(pl);
        });
      })(); } catch (eAO) {}

      var winLight = new T.DirectionalLight(0xffe9c9, 1.05);
      winLight.position.set(-W2 - 1.6, winY + 1.1, winZ + 0.7);
      winLight.target.position.set(1.0, 0.1, 0.35);
      winLight.castShadow = true;
      winLight.shadow.mapSize.width = winLight.shadow.mapSize.height = 2048;
      var sc = winLight.shadow.camera;
      sc.left = -3.2; sc.right = 3.2; sc.top = 3.0; sc.bottom = -2.4; sc.near = 0.5; sc.far = 12;
      sc.updateProjectionMatrix();
      winLight.shadow.bias = -0.0006;
      winLight.shadow.normalBias = 0.02;
      winLight.shadow.radius = 3;
      scene.add(winLight.target); scene.add(winLight);

      /* 补光：照片里被家具挡住的暗部不会是死黑——墙和地板会把窗光弹回来。
         一盏不投影的大面光从上方偏前打进来，把暗部抬到能看见细节，
         又不参与阴影，窗光投下的那道明确投影还在。 */
      var fill = new T.DirectionalLight(0xfff3e2, 0.0);
      fill.position.set(0.6, 7.0, D2 + 1.4);
      fill.target.position.set(0, 0, -D2 * 0.45);
      scene.add(fill.target); scene.add(fill);

      var lampLight = new T.PointLight(TEMPS[1], 0, 7.0, 2);
      /* 点光源阴影要渲六面深度图，手机上太贵；灯下暗部用贴花就够了，只留窗光一层实时阴影 */
      lampLight.castShadow = false;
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
        if (fill > 0.86) return null;
        /* 主体质量门禁。三种一眼假的抠图都在这里挡掉，挡掉就回退几何体灯：
           ①包围盒填满 = 整张实景照被当成灯体（餐吊灯带杯子和绿植就属这类）
           ②孤岛太多 = 照片里的道具跟着一起抠出来
           ③亮度标准差太小 = 白底白灯被抠成一张灰纸片（16641C 那个「M」） */
        var seenL = new Uint8Array(n), stk = new Int32Array(n), topArea = 0;
        for (i = 0; i < n; i++) {
          if (seenL[i] || bg[i]) continue;
          var sp2 = 0; stk[sp2++] = i; seenL[i] = 1; var ar2 = 0;
          while (sp2 > 0) {
            var kk = stk[--sp2]; ar2++;
            var kx = kk % w, ky = (kk - kx) / w;
            if (kx > 0 && !seenL[kk - 1] && !bg[kk - 1]) { seenL[kk - 1] = 1; stk[sp2++] = kk - 1; }
            if (kx < w - 1 && !seenL[kk + 1] && !bg[kk + 1]) { seenL[kk + 1] = 1; stk[sp2++] = kk + 1; }
            if (ky > 0 && !seenL[kk - w] && !bg[kk - w]) { seenL[kk - w] = 1; stk[sp2++] = kk - w; }
            if (ky < h - 1 && !seenL[kk + w] && !bg[kk + w]) { seenL[kk + w] = 1; stk[sp2++] = kk + w; }
          }
          if (ar2 > topArea) topArea = ar2;
        }
        if ((kept - topArea) / kept > 0.10) return null;
        var Lsum = 0, Lsq = 0;
        for (i = 0; i < n; i++) {
          if (bg[i]) continue;
          o = i * 4;
          var lu0 = 0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2];
          Lsum += lu0; Lsq += lu0 * lu0;
        }
        var Lmean = Lsum / kept, Lsd = Math.sqrt(Math.max(0, Lsq / kept - Lmean * Lmean));
        if (Lsd < 14) return null;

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
        /* 尺寸尽量按规格来（1000×… 就是 1 米宽），再按房宽和层高收一收 */
        var w = (opt.w && opt.w > 0.15) ? Math.min(opt.w, W * 0.58) : (BOX[pos] || 0.45);
        var h = w * (cut.h / cut.w);
        if (pos === 'ceiling' && h > 0.52) { w *= 0.52 / h; h = 0.52; }
        if (h > 1.6) { w *= 1.6 / h; h = 1.6; }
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
          var top = H;
          /* 灯底离地不低于 2.02 m：层高矮的卫生间/厨房不会垂到镜柜或台面上 */
          var maxH = Math.max(0.22, Math.min(1.05, H - 2.10));
          if (h > maxH) { var kp = maxH / h; w *= kp; h = maxH; mesh.scale.set(kp, kp, 1); }
          cy = Math.min(2.02 + h / 2, H - h / 2 - 0.02);
          var drop = Math.max(0.06, H - cy);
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
      var INTS = { ceiling: 5.2, pendant: 4.8, spot: 3.4, wall: 3.6, floor: 4.6, table: 4.0 };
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
          if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; }
        });
        lampRoot.traverse(function (o) {
          if (o.isMesh && o.material && o.material.isMeshStandardMaterial && o.material.roughness >= 0.6) {
            o.material.emissive.setHex(c);
            o.material.emissiveIntensity = on ? 0.55 : 0;
          }
        });
        for (var i = 0; i < emissives.length; i++) emissives[i].color.setHex(c);
        var TU = (typeof window !== 'undefined' && window.HMJ_TUNE) || {};
        amb.intensity = TU.amb != null ? TU.amb : (on ? 0.012 : 0.03);
        hemi.intensity = TU.hemi != null ? TU.hemi : (on ? 0.08 : 0.26);
        /* 窗光是房间里唯一有方向的灯：压低环境光之后它必须顶上来，否则只剩一片灰 */
        winLight.intensity = TU.win != null ? TU.win : (on ? 1.35 : 1.58);
        /* 关灯时天光靠半球光把天花板托住（只有它照得亮朝下的面），补光让暗部不发死 */
        fill.intensity = TU.fill != null ? TU.fill : (on ? 0.78 : 0.55);
        /* 效果页是一整间有墙有地的房：无全局光照的点光源会把天花板和远墙洗成一片白，
           压到 0.52 之后，墙面、天花的明暗层次和家具的固有色才回得来。
           详情页是一盏灯的空房间，本来就压得住，保持原值不动。 */
        var RS = TU.rs != null ? TU.rs : (opt.room ? 0.48 : 1);
        wantInt = on ? (INTS[pos] || 1.55) * LSC * RS : 0;
        wantPool = on ? (opt.room ? 0.20 : 0.30) : 0;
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
        /* 限位按房宽收：小房间（卫生间、玄关）转多了会转出剖切墙，露出纯黑虚空 */
        var yl = D < 2.9 ? 0.30 : (W < 3.6 ? 0.44 : 0.70);
        yaw = Math.max(-yl, Math.min(yl, drag.yaw - (e.clientX - drag.x) * 0.0032));
        pitch = Math.max(-0.16, Math.min(0.26, drag.pitch + (e.clientY - drag.y) * 0.0024));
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
        var WS = opt.room ? 0.55 : 1;
        pool.material.opacity = curPool;
        glow.material.opacity = curPool * 0.34 * WS;
        wallWash.material.opacity = curPool * 0.36;
        ceilWash.material.opacity = curPool * 0.42 * WS;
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
