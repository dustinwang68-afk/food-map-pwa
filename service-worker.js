// service-worker.js
// 离线缓存策略：
// 1) App Shell（index.html / manifest.json / 图标等同源静态资源）：Cache First，安装时预缓存
// 2) 高德地图 JS SDK / 瓦片 / POI 接口等第三方网络请求：Network First，不强行离线（地图本身需要联网），
//    但对 JS SDK 脚本做了"网络优先、失败兜底缓存"的策略，弱网下体验更好
// 3) 其余同源 GET 请求：Stale-While-Revalidate

const CACHE_VERSION = "food-map-v1";
const APP_SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const APP_SHELL_FILES = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png"
];

// ---------- install：预缓存核心外壳 ----------
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP_SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL_FILES))
      .then(() => self.skipWaiting())
  );
});

// ---------- activate：清理旧版本缓存 ----------
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("food-map-") && key !== APP_SHELL_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

function isMapProviderRequest(url) {
  // 高德地图 / 百度地图 相关域名，交给网络优先策略，不做长久离线缓存
  return (
    url.hostname.includes("amap.com") ||
    url.hostname.includes("autonavi.com") ||
    url.hostname.includes("bdimg.com") ||
    url.hostname.includes("baidu.com") ||
    url.hostname.includes("bdstatic.com") ||
    url.hostname.includes("map.baidu.com")
  );
}

// ---------- fetch：按请求类型分流 ----------
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // 地图相关请求：网络优先，联网失败时尝试走运行时缓存兜底（不保证可用，地图服务本身要求联网）
  if (isMapProviderRequest(url)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // 同源 App Shell：缓存优先
  if (isSameOrigin(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.status === 200) {
              const copy = response.clone();
              caches.open(APP_SHELL_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
    return;
  }

  // 其他第三方资源：网络优先，失败回退缓存
  event.respondWith(
    fetch(request)
      .then((response) => {
        const copy = response.clone();
        caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        return response;
      })
      .catch(() => caches.match(request))
  );
});
