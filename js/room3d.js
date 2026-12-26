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
    gr.addColorStop(0.00, '#e1dbd0');
    gr.addColorStop(0.16, '#e5dfd5');
    gr.addColorStop(0.55, '#e8e3d9');
    gr.addColorStop(1.00, '#dcd6ca');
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
      var W = 3.6, H = 2.65, D = 3.3, W2 = W / 2, D2 = D / 2;

      var renderer = new T.WebGLRenderer({ antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(host.clientWidth || 360, host.clientHeight || 270, false);
      if ('outputEncoding' in renderer) renderer.outputEncoding = T.sRGBEncoding;
      if ('toneMapping' in renderer) { renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; }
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
        'url("data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3"/><feColorMatrix type="saturate" values="0"/></filter><rect width="120" height="120" filter="url(%23n)" opacity="0.16"/></svg>') + '");' +
        'background-size:cover,120px 120px;mix-blend-mode:normal;opacity:.85';
      host.appendChild(grain);

      var scene = new T.Scene();
      scene.background = new T.Color(0x0d0a07);
      scene.environment = envTexture(T, renderer);

      /* 50mm 左右的视角。70° 会把人眼熟悉的内景拉成鱼眼盒子，一眼假 */
      var cam = new T.PerspectiveCamera(55, 1, 0.05, 40);
      cam.rotation.order = 'YXZ';
      cam.position.set(0.95, 1.42, 1.48);
      var yaw = 0.30, pitch = 0.075;
      function look() { cam.rotation.y = yaw; cam.rotation.x = pitch; }
      look();

      /* 房间 */
      var noise = noiseTexture(T);
      var floorMat = new T.MeshStandardMaterial({ map: woodTexture(T), roughness: 0.55, metalness: 0, envMapIntensity: 0.30 });
      var wallMat = new T.MeshStandardMaterial({ map: wallTexture(T), color: 0xffffff, roughness: 0.92, metalness: 0, bumpMap: noise, bumpScale: 0.008, envMapIntensity: 0.26 });
      var ceilMat = new T.MeshStandardMaterial({ color: 0xe7e2d8, roughness: 0.95, metalness: 0, bumpMap: noise, bumpScale: 0.006, envMapIntensity: 0.22 });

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
      var winW = 1.52, winH = 1.30, winY = 1.72, winZ = -0.55;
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
      wallWash.position.set(0, 1.7, -D2 + 0.012); wallWash.scale.set(3.6, 2.4, 1); scene.add(wallWash);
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
      } else {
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
        winLight.intensity = on ? 0.26 : 0.62;
        wantInt = on ? (INTS[pos] || 1.55) : 0;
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
