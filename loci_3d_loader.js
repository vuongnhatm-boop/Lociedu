import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from './libs/meshopt/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export function detectMobileDevice() {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return true;
  const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  const vw = window.innerWidth || 9999;
  const vh = window.innerHeight || 9999;
  return isTouch && Math.min(vw, vh) <= 540 && Math.max(vw, vh) <= 960;
}

export const LOCI_3D_CDN_BASE = '';

export function isValidGltfBuffer(buf, url = '') {
  if (!buf || buf.byteLength < 12) return false;
  const cleanUrl = String(url || '').split('?')[0].trim().toLowerCase();
  const bytes = new Uint8Array(buf);
  if (cleanUrl.endsWith('.gltf')) {
    for (let i = 0; i < Math.min(bytes.length, 64); i++) {
      const ch = bytes[i];
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13) continue;
      return ch === 0x7B;
    }
    return false;
  }
  return new DataView(buf).getUint32(0, true) === 0x46546C67;
}

export function resolveAssetUrlCandidates(relPath, preferSameDir = false) {
  if (!relPath) return [];
  const raw = String(relPath).trim();
  if (/^(https?:|blob:|data:|file:)/i.test(raw)) return [raw];

  const clean = raw.replace(/^(\.\.\/|\.\/|\/)+/, '');
  const cdnClean = clean.replace(/^app\//, '');
  const pName = (typeof window !== 'undefined' && window.location) ? (window.location.pathname || '') : '';
  const isHttp = typeof window !== 'undefined' && window.location && /^https?:/i.test(window.location.protocol || '');
  const isInApp = pName.indexOf('/app/') !== -1;

  const list = [];
  if (preferSameDir) {
    list.push('./' + clean);
    if (isInApp) list.push('../' + clean);
    else list.push('./app/' + clean);
    if (isHttp) list.push('/' + cdnClean);
    list.push('/' + clean);
    list.push(clean);
  } else {
    if (isHttp) {
      // Same-origin Edge CDN first when not preferring same-dir
      list.push('/' + cdnClean);
    }
    if (isInApp) {
      list.push('../' + clean);
      list.push('./' + clean);
    } else {
      list.push('./' + clean);
      list.push('./app/' + clean);
    }
    list.push('/' + clean);
    list.push(clean);
  }
  if (isHttp && LOCI_3D_CDN_BASE) {
    // Emergency backup CDN failover last
    list.push(LOCI_3D_CDN_BASE + '/' + cdnClean);
  }

  const seen = new Set();
  const out = [];
  for (const item of list) {
    const encoded = encodeURI(item);
    if (!seen.has(encoded)) {
      seen.add(encoded);
      out.push(encoded);
    }
  }
  return out;
}

export function cloneGltfSceneSafe(sceneObj) {
  if (!sceneObj) return sceneObj;
  let hasSkinned = false;
  sceneObj.traverse((c) => {
    if (c.isSkinnedMesh) hasSkinned = true;
  });
  return hasSkinned ? SkeletonUtils.clone(sceneObj) : sceneObj.clone(true);
}

export function optimizeModelForDevice(rootObj, isMobile) {
  if (!rootObj || !rootObj.traverse) return rootObj;
  const lowPower = !!(isMobile || (typeof window !== 'undefined' && window.LociGraphics && typeof window.LociGraphics.getActiveTier === 'function' && window.LociGraphics.getActiveTier() === 'low'));
  rootObj.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = false;
      child.receiveShadow = false;
      child.frustumCulled = true;
      if (!child.isSkinnedMesh && child !== rootObj) {
        child.matrixAutoUpdate = false;
        child.updateMatrix();
      }
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        let replaced = false;
        const newMats = mats.map((mat) => {
          if (!mat) return mat;
          const texKeys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];
          for (const k of texKeys) {
            const tex = mat[k];
            if (tex && tex.isTexture) {
              tex.anisotropy = isMobile ? 1 : 2;
              if (lowPower && tex.generateMipmaps !== false && tex.image && Math.max(tex.image.width || 0, tex.image.height || 0) > 512) {
                tex.minFilter = THREE.LinearFilter;
                tex.generateMipmaps = false;
                tex.needsUpdate = true;
              }
            }
          }
          if (lowPower && !mat._lociOptimized && (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) && !child.isInstancedMesh) {
            const lambert = new THREE.MeshLambertMaterial({
              name: mat.name || '',
              color: mat.color ? mat.color.clone() : new THREE.Color(0xffffff),
              map: mat.map || null,
              emissive: mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000),
              emissiveMap: mat.emissiveMap || null,
              emissiveIntensity: mat.emissiveIntensity !== undefined ? mat.emissiveIntensity : 1,
              transparent: !!mat.transparent,
              opacity: mat.opacity !== undefined ? mat.opacity : 1,
              alphaTest: mat.alphaTest || 0,
              depthWrite: mat.depthWrite !== undefined ? mat.depthWrite : true,
              side: mat.side !== undefined ? mat.side : THREE.FrontSide,
              vertexColors: !!mat.vertexColors,
              flatShading: !!mat.flatShading
            });
            lambert._lociOptimized = true;
            try { mat.dispose(); } catch (_) {}
            replaced = true;
            return lambert;
          }
          if (!lowPower && mat.isMeshPhysicalMaterial) {
            mat.clearcoat = 0;
            mat.sheen = 0;
            mat.transmission = 0;
          }
          mat._lociOptimized = true;
          return mat;
        });
        if (replaced) {
          child.material = Array.isArray(child.material) ? newMats : newMats[0];
        }
      }
    }
  });
  return rootObj;
}

// Fast batched GPU mount scheduler (1/frame mobile, 2/frame desktop) so decoding bursts never cause frame-drop stutter
const _frameMountQueue = [];
let _frameMountScheduled = false;
function _drainFrameMounts() {
  _frameMountScheduled = false;
  const perFrame = detectMobileDevice() ? 1 : 2;
  for (let i = 0; i < perFrame; i++) {
    const fn = _frameMountQueue.shift();
    if (!fn) break;
    try { fn(); } catch (e) { console.warn('[Loci3DLoader] mount callback error:', e); }
  }
  if (_frameMountQueue.length > 0 && !_frameMountScheduled) {
    _frameMountScheduled = true;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(_drainFrameMounts);
    } else {
      setTimeout(_drainFrameMounts, 16);
    }
  }
}

export function scheduleFrameMount(fn) {
  if (typeof fn !== 'function') return;
  _frameMountQueue.push(fn);
  if (!_frameMountScheduled) {
    _frameMountScheduled = true;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(_drainFrameMounts);
    } else {
      setTimeout(_drainFrameMounts, 16);
    }
  }
}

export function createLociGltfLoaders() {
  const isMobile = detectMobileDevice();
  const workerLimit = isMobile ? 2 : 4;
  try { if (MeshoptDecoder && MeshoptDecoder.ready) MeshoptDecoder.ready.catch(() => {}); } catch (_) {}

  function glbUsesDraco(buf) {
    if (!buf || buf.byteLength < 20) return false;
    try {
      const view = new DataView(buf);
      if (view.getUint32(0, true) !== 0x46546C67) return false;
      const jLen = Math.min(view.getUint32(12, true), Math.max(0, buf.byteLength - 20));
      const headBytes = new Uint8Array(buf, 20, Math.min(jLen, 65536));
      const str = new TextDecoder('utf-8').decode(headBytes);
      return str.indexOf('KHR_draco_mesh_compression') !== -1;
    } catch (_) {
      return true;
    }
  }

  function makeLoader(decoderPath, decoderType) {
    const loader = new GLTFLoader();
    try {
      loader.setCrossOrigin('anonymous');
    } catch (_) {}
    try {
      const draco = new DRACOLoader();
      draco.setDecoderPath(decoderPath);
      if (decoderType) {
        draco.setDecoderConfig({ type: decoderType });
      }
      draco.setWorkerLimit(workerLimit);
      loader.setDRACOLoader(draco);
      loader._lociDraco = draco;
    } catch (e) {
      console.warn('[Loci3DLoader] DRACOLoader init warning:', decoderPath, e);
    }
    try {
      if (MeshoptDecoder) {
        loader.setMeshoptDecoder(MeshoptDecoder);
      }
    } catch (e) {
      console.warn('[Loci3DLoader] MeshoptDecoder init warning:', e);
    }
    return loader;
  }

  // Always resolve Draco assets against full HTTPS/module URL so Blob Web Workers work reliably on iOS Safari & Android WebViews
  const isHttp = typeof window !== 'undefined' && window.location && /^https?:/i.test(window.location.protocol || '');
  let localDracoBase = './libs/draco/';
  try {
    if (typeof import.meta !== 'undefined' && import.meta.url) {
      localDracoBase = new URL('./libs/draco/', import.meta.url).href;
    } else if (isHttp && window.location.origin) {
      localDracoBase = window.location.origin + '/libs/draco/';
    }
  } catch (_) {
    if (isHttp && window.location && window.location.origin) {
      localDracoBase = window.location.origin + '/libs/draco/';
    }
  }
  const localWasmLoader = makeLoader(localDracoBase, null);
  try {
    if (isHttp && !isMobile && localWasmLoader._lociDraco && typeof localWasmLoader._lociDraco.preload === 'function') {
      localWasmLoader._lociDraco.preload();
    }
  } catch (_) {}
  let _localJsLoader = null;
  let _cdnWasmLoader = null;
  let _gstaticJsLoader = null;
  const getLocalJsLoader = () => (_localJsLoader || (_localJsLoader = makeLoader(localDracoBase, 'js')));
  const getCdnWasmLoader = () => (_cdnWasmLoader || (_cdnWasmLoader = makeLoader('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/gltf/', null)));
  const getGstaticJsLoader = () => (_gstaticJsLoader || (_gstaticJsLoader = makeLoader('https://www.gstatic.com/draco/versioned/decoders/1.5.6/', 'js')));

  const loaderGetters = [() => localWasmLoader, getLocalJsLoader, getCdnWasmLoader, getGstaticJsLoader];
  let preferJsDraco = false;
  const sceneCache = new Map();
  const inflightMap = new Map();
  const bufferInflightMap = new Map();
  const GLB_CACHE_NAME = 'loci-glb-bin-v9';

  // Purge legacy GLB caches so returning users immediately receive validated models
  if (typeof window !== 'undefined' && window.caches && typeof window.caches.delete === 'function') {
    ['loci-glb-bin-v3', 'loci-glb-bin-v4', 'loci-glb-bin-v5', 'loci-glb-bin-v6', 'loci-glb-bin-v7', 'loci-glb-bin-v8'].forEach((oldCache) => {
      window.caches.delete(oldCache).catch(() => {});
    });
  }

  function loadWithSingleLoader(loader, url, onProgress) {
    return new Promise((resolve, reject) => {
      loader.load(url, resolve, onProgress, reject);
    });
  }

  async function parseBufferWithLoader(loader, arrayBuffer, resourceBaseUrl) {
    try {
      if (MeshoptDecoder && MeshoptDecoder.ready) {
        await Promise.race([
          MeshoptDecoder.ready,
          new Promise((res) => setTimeout(res, 4000))
        ]);
      }
    } catch (_) {}
    const needsDraco = glbUsesDraco(arrayBuffer);
    const parseMs = isMobile ? 10000 : 15000;
    return await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('GLB decode timeout after ' + parseMs + 'ms'));
        }
      }, parseMs);
      try {
        // Only clone ArrayBuffer when Draco worker needs to transfer/detach chunks; Meshopt decodes without detaching
        const inputBuf = needsDraco ? arrayBuffer.slice(0) : arrayBuffer;
        loader.parse(
          inputBuf,
          resourceBaseUrl,
          (res) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(res);
          },
          (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(err);
          }
        );
      } catch (err) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
  }

  async function fetchArrayBufferWithCache(url, onProgress) {
    if (bufferInflightMap.has(url)) {
      return bufferInflightMap.get(url);
    }

    const fetchPromise = (async () => {
      let cache = null;
      // Avoid double Cache API lookup/write when Service Worker is already serving Cache-First for same-origin GLBs
      const swHandlesSameOrigin = !!(typeof navigator !== 'undefined' && navigator.serviceWorker && navigator.serviceWorker.controller && typeof url === 'string' && url.startsWith('/'));
      const canUseCacheApi = !swHandlesSameOrigin && typeof window !== 'undefined' && window.caches && typeof window.caches.open === 'function' && /^https?:/i.test(window.location.protocol || '');
      if (canUseCacheApi) {
        try {
          cache = await window.caches.open(GLB_CACHE_NAME);
          const cachedResp = await cache.match(url);
          if (cachedResp && cachedResp.ok) {
            const cType = (cachedResp.headers && cachedResp.headers.get('content-type')) || '';
            const buf = await cachedResp.arrayBuffer();
            if (!/text\/html/i.test(cType) && isValidGltfBuffer(buf, url)) {
              if (onProgress) {
                try { onProgress({ lengthComputable: true, loaded: buf.byteLength, total: buf.byteLength }); } catch (_) {}
              }
              return buf;
            }
            cache.delete(url).catch(() => {});
          }
        } catch (_) {
          cache = null;
        }
      }

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timeoutId = null;
      let stallTimeoutId = null;
      const clearTimers = () => {
        if (timeoutId) { clearTimeout(timeoutId); timeoutId = null; }
        if (stallTimeoutId) { clearTimeout(stallTimeoutId); stallTimeoutId = null; }
      };
      const resetStallTimer = () => {
        if (stallTimeoutId) clearTimeout(stallTimeoutId);
        if (controller) {
          stallTimeoutId = setTimeout(() => controller.abort(new Error('Stream stall timeout: ' + url)), 30000);
        }
      };

      let finalBuf;
      try {
        if (controller) {
          timeoutId = setTimeout(() => controller.abort(new Error('Response timeout: ' + url)), 45000);
        }
        const fetchOpts = { mode: 'cors', credentials: 'same-origin' };
        if (controller) fetchOpts.signal = controller.signal;
        const resp = await fetch(url, fetchOpts);
        if (timeoutId) { clearTimeout(timeoutId); timeoutId = null; }
        if (!resp.ok) {
          throw new Error('HTTP ' + resp.status + ' loading ' + url);
        }
        const contentType = (resp.headers && resp.headers.get('content-type')) || '';
        if (/text\/html/i.test(contentType)) {
          throw new Error('HTML response instead of GLB: ' + url);
        }

        const contentLenHeader = resp.headers ? resp.headers.get('content-length') : null;
        const total = contentLenHeader ? parseInt(contentLenHeader, 10) : 0;

        resetStallTimer();
        if (!isMobile && onProgress && resp.body && typeof resp.body.getReader === 'function' && total > 0) {
          try {
            const reader = resp.body.getReader();
            const chunks = [];
            let loaded = 0;
            let lastReport = 0;
            while (true) {
              const { done, value } = await reader.read();
              resetStallTimer();
              if (done) break;
              if (value && value.byteLength) {
                chunks.push(value);
                loaded += value.byteLength;
                const now = Date.now();
                if (now - lastReport > 70 || loaded >= total) {
                  lastReport = now;
                  try { onProgress({ lengthComputable: true, loaded, total }); } catch (_) {}
                }
              }
            }
            const merged = new Uint8Array(loaded);
            let offset = 0;
            for (const chunk of chunks) {
              merged.set(chunk, offset);
              offset += chunk.byteLength;
            }
            finalBuf = merged.buffer;
          } catch (_) {
            finalBuf = await resp.arrayBuffer();
          }
        } else {
          finalBuf = await resp.arrayBuffer();
          if (onProgress) {
            try { onProgress({ lengthComputable: true, loaded: finalBuf.byteLength, total: finalBuf.byteLength }); } catch (_) {}
          }
        }
      } finally {
        clearTimers();
      }

      if (!isValidGltfBuffer(finalBuf, url)) {
        // Poisoned SW or CDN proxy response: retry once bypassing HTTP cache
        try {
          const freshResp = await fetch(url, { cache: 'reload', mode: 'cors', credentials: 'same-origin' });
          if (freshResp.ok && !/text\/html/i.test((freshResp.headers && freshResp.headers.get('content-type')) || '')) {
            finalBuf = await freshResp.arrayBuffer();
          }
        } catch (_) {}
      }

      if (!isValidGltfBuffer(finalBuf, url)) {
        throw new Error('Invalid GLB binary header: ' + url);
      }

      if (cache && finalBuf && finalBuf.byteLength > 64) {
        try {
          const storeResp = new Response(finalBuf.slice(0), {
            status: 200,
            headers: {
              'Content-Type': 'model/gltf-binary',
              'Cache-Control': 'public, max-age=31536000'
            }
          });
          cache.put(url, storeResp).catch(() => {});
        } catch (_) {}
      }

      return finalBuf;
    })();

    bufferInflightMap.set(url, fetchPromise);
    try {
      return await fetchPromise;
    } finally {
      bufferInflightMap.delete(url);
    }
  }

  function hasCachedScene(relUrl) {
    const cacheKey = String(relUrl || '').split('?')[0].replace(/^(\.\.\/|\.\/|\/)+/, '');
    return sceneCache.has(cacheKey);
  }

  async function loadGLBRobust(relUrl, options = {}) {
    const preferSameDir = !!options.preferSameDir;
    const onProgress = options.onProgress;
    const cacheScene = options.cacheScene !== false;
    const cacheKey = String(relUrl || '').split('?')[0].replace(/^(\.\.\/|\.\/|\/)+/, '');

    if (cacheScene && sceneCache.has(cacheKey)) {
      const cached = sceneCache.get(cacheKey);
      const cloned = cloneGltfSceneSafe(cached);
      optimizeModelForDevice(cloned, isMobile);
      return { scene: cloned, fromCache: true };
    }

    if (cacheScene && inflightMap.has(cacheKey)) {
      const gltf = await inflightMap.get(cacheKey);
      const cloned = cloneGltfSceneSafe(gltf.scene);
      optimizeModelForDevice(cloned, isMobile);
      return { ...gltf, scene: cloned, fromCache: true };
    }

    const candidates = Array.isArray(options.candidates) && options.candidates.length > 0
      ? options.candidates
      : resolveAssetUrlCandidates(relUrl, preferSameDir);

    const isFileProto = typeof window !== 'undefined' && window.location && window.location.protocol === 'file:';

    const runFetch = (async () => {
      let lastErr = null;
      for (const candidateUrl of candidates) {
        if (isFileProto) {
          try {
            const gltf = await loadWithSingleLoader(localWasmLoader, candidateUrl, onProgress);
            optimizeModelForDevice(gltf.scene, isMobile);
            return gltf;
          } catch (err0) {
            lastErr = err0;
            continue;
          }
        }

        let buf = null;
        try {
          buf = await fetchArrayBufferWithCache(candidateUrl, onProgress);
        } catch (netErr) {
          lastErr = netErr;
          continue; // 404 or network miss: jump straight to next candidate path
        }

        const qIdx = candidateUrl.indexOf('?');
        const cleanUrl = qIdx !== -1 ? candidateUrl.slice(0, qIdx) : candidateUrl;
        const slashIdx = cleanUrl.lastIndexOf('/');
        const resourceBase = slashIdx !== -1 ? cleanUrl.slice(0, slashIdx + 1) : './';

        const getterOrder = (isMobile && preferJsDraco)
          ? [getLocalJsLoader, () => localWasmLoader, getGstaticJsLoader, getCdnWasmLoader]
          : loaderGetters;

        for (let li = 0; li < getterOrder.length; li++) {
          const activeLoader = getterOrder[li]();
          try {
            const gltf = await parseBufferWithLoader(activeLoader, buf, resourceBase);
            optimizeModelForDevice(gltf.scene, isMobile);
            return gltf;
          } catch (decodeErr) {
            lastErr = decodeErr;
            if (isMobile && activeLoader === localWasmLoader) {
              preferJsDraco = true;
            }
          }
        }
      }
      throw lastErr || new Error('Could not load GLB: ' + relUrl);
    })();

    if (cacheScene) {
      inflightMap.set(cacheKey, runFetch);
    }

    try {
      const gltf = await runFetch;
      if (cacheScene && gltf && gltf.scene) {
        if (isMobile && sceneCache.size >= 18) {
          const oldestKey = sceneCache.keys().next().value;
          if (oldestKey) sceneCache.delete(oldestKey);
        }
        sceneCache.set(cacheKey, gltf.scene);
        const cloned = cloneGltfSceneSafe(gltf.scene);
        return { ...gltf, scene: cloned };
      }
      return gltf;
    } finally {
      if (cacheScene) {
        inflightMap.delete(cacheKey);
      }
    }
  }

  // Parallel-safe HTTP/2 + multi-worker queue so mobile phones saturate bandwidth quickly without UI lockups
  const queue = [];
  let activeCount = 0;

  function drainQueue() {
    const maxConcurrent = isMobile ? 4 : 8;
    while (activeCount < maxConcurrent && queue.length > 0) {
      const task = queue.shift();
      activeCount++;
      loadGLBRobust(task.url, task.options)
        .then((gltf) => {
          try { if (task.resolve) task.resolve(gltf); } catch (_) {}
        })
        .catch((err) => {
          try { if (task.reject) task.reject(err); } catch (_) {}
        })
        .finally(() => {
          activeCount--;
          if (queue.length > 0) setTimeout(drainQueue, 0);
        });
    }
  }

  function enqueueGLB(relUrl, options = {}) {
    if (options.cacheScene !== false && hasCachedScene(relUrl)) {
      return loadGLBRobust(relUrl, options);
    }
    return new Promise((resolve, reject) => {
      queue.push({ url: relUrl, options, resolve, reject });
      drainQueue();
    });
  }

  return {
    isMobile,
    gltfLoader: localWasmLoader,
    get loaders() { return loaderGetters.map(g => g()); },
    hasCachedScene,
    loadGLBRobust,
    enqueueGLB,
    scheduleFrameMount,
    resolveAssetUrlCandidates,
    optimizeModelForDevice,
    clearCache: () => sceneCache.clear()
  };
}
