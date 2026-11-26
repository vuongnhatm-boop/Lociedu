import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from './libs/meshopt/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export function detectMobileDevice() {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '') ||
    (('ontouchstart' in window || navigator.maxTouchPoints > 0) && Math.min(window.innerWidth || 9999, window.innerHeight || 9999) <= 920);
}

export function resolveAssetUrlCandidates(relPath, preferSameDir = false) {
  if (!relPath) return [];
  const raw = String(relPath).trim();
  if (/^(https?:|blob:|data:|file:)/i.test(raw)) return [raw];

  const clean = raw.replace(/^(\.\.\/|\.\/|\/)+/, '');
  const pName = (typeof window !== 'undefined' && window.location) ? (window.location.pathname || '') : '';
  const isInApp = pName.indexOf('/app/') !== -1;

  const list = [];
  if (preferSameDir) {
    list.push('./' + clean);
    if (!isInApp) list.push('./app/' + clean);
    if (isInApp) list.push('../' + clean);
    list.push('/' + clean);
    list.push(clean);
  } else {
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
  rootObj.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = false;
      child.receiveShadow = false;
      child.frustumCulled = true;
      if (isMobile && child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          if (!mat) continue;
          const texKeys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];
          for (const k of texKeys) {
            if (mat[k] && mat[k].isTexture) {
              mat[k].anisotropy = 1;
            }
          }
        }
      }
    }
  });
  return rootObj;
}

export function createLociGltfLoaders() {
  const isMobile = detectMobileDevice();
  const workerLimit = isMobile ? 1 : 2;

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

  // Prefer bundled same-origin Draco decoder first (never blocked by CDN/AdBlock/mobile network),
  // fallback to JS decoder (zero WASM heap allocation for low-RAM phones / iOS Lockdown), then CDN.
  const localWasmLoader = makeLoader('./libs/draco/', null);
  const localJsLoader = makeLoader('./libs/draco/', 'js');
  const cdnWasmLoader = makeLoader('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/gltf/', null);
  const gstaticJsLoader = makeLoader('https://www.gstatic.com/draco/versioned/decoders/1.5.6/', 'js');

  const loaders = [localWasmLoader, localJsLoader, cdnWasmLoader, gstaticJsLoader];
  const sceneCache = new Map();
  const inflightMap = new Map();

  function loadWithSingleLoader(loader, url, onProgress) {
    return new Promise((resolve, reject) => {
      loader.load(url, resolve, onProgress, reject);
    });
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

    const runFetch = (async () => {
      let lastErr = null;
      for (const candidateUrl of candidates) {
        // First try fast local WASM loader
        try {
          const gltf = await loadWithSingleLoader(loaders[0], candidateUrl, onProgress);
          optimizeModelForDevice(gltf.scene, isMobile);
          return gltf;
        } catch (err0) {
          lastErr = err0;
          // If it's a 404/HTTP missing error, skip directly to next candidate URL instead of retrying other decoders on same missing URL
          const msg = String(err0 && (err0.message || err0.status || err0) || '');
          const isHttpMiss = /\b404\b|\b403\b|Failed to fetch|NetworkError/i.test(msg);
          if (!isHttpMiss) {
            for (let li = 1; li < loaders.length; li++) {
              try {
                const gltfAlt = await loadWithSingleLoader(loaders[li], candidateUrl, onProgress);
                optimizeModelForDevice(gltfAlt.scene, isMobile);
                return gltfAlt;
              } catch (errAlt) {
                lastErr = errAlt;
              }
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
        sceneCache.set(cacheKey, gltf.scene);
        const cloned = cloneGltfSceneSafe(gltf.scene);
        optimizeModelForDevice(cloned, isMobile);
        return { ...gltf, scene: cloned };
      }
      return gltf;
    } finally {
      if (cacheScene) {
        inflightMap.delete(cacheKey);
      }
    }
  }

  // Serialized queue so mobile devices never decode dozens of GLBs concurrently
  const queue = [];
  let activeCount = 0;

  function drainQueue() {
    const maxConcurrent = isMobile ? 1 : 2;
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
          setTimeout(drainQueue, isMobile ? 90 : 30);
        });
    }
  }

  function enqueueGLB(relUrl, options = {}) {
    return new Promise((resolve, reject) => {
      queue.push({ url: relUrl, options, resolve, reject });
      drainQueue();
    });
  }

  return {
    isMobile,
    gltfLoader: localWasmLoader,
    loaders,
    loadGLBRobust,
    enqueueGLB,
    resolveAssetUrlCandidates,
    optimizeModelForDevice,
    clearCache: () => sceneCache.clear()
  };
}
