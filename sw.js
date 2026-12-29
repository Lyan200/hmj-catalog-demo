/* 花木匠·新派照明 现货图册 —— 离线缓存（第二次以后扫码几乎秒开）
 * 规则：
 *   - 页面(HTML)：先走网络，2.5 秒还没下来就用上次存的那份，绝不干等
 *   - js/css/图片/数据：先用本地存的那份（秒开），同时后台悄悄下新的存进去
 *   - 发新版时改 V，旧缓存自动清掉，不会出现新旧混着用
 */
var V = 'hmj-v89';

self.addEventListener('install', function () { self.skipWaiting(); });

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) {
      return k.indexOf('hmj-') === 0 && k !== V;
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function save(req, res) {
  if (!res || !res.ok || res.type === 'opaque') return;
  var c = res.clone();
  caches.open(V).then(function (x) { x.put(req, c); }).catch(function () {});
}

function later(ms) {
  return new Promise(function (res) { setTimeout(function () { res(null); }, ms); });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var u;
  try { u = new URL(req.url); } catch (err) { return; }
  if (u.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    var net = fetch(req).then(function (r) { save(req, r); return r; });
    e.respondWith(Promise.race([net, later(2500)]).then(function (r) {
      if (r) return r;
      return caches.match(req).then(function (m) {
        return m || caches.match('index.html') || net;
      });
    }));
    return;
  }

  e.respondWith(caches.match(req).then(function (hit) {
    var net = fetch(req).then(function (r) { save(req, r); return r; });
    return hit || net.catch(function () { return hit; });
  }));
});
