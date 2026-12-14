/**
 * Renderer-agnostic performance & GPU memory probe for Phase 0 baseline and future phases.
 *
 * Works against any Three.js WebGLRenderer + render callback without coupling to
 * PostProcessing, SkyAndLighting, or TerrainBuilder internals:
 * - Captures draw calls & triangles across EVERY render pass (shadow maps + scene +
 *   every EffectComposer pass) by disabling renderer.info.autoReset across one frame.
 * - Discovers bound WebGLRenderTargets dynamically via a temporary setRenderTarget hook.
 * - Estimates VRAM from scene BufferGeometries, Textures, bound WebGLRenderTargets, and
 *   the default framebuffer (explicitly labeled as an estimate; WebGL cannot query real VRAM).
 * - Measures both rAF frame timing and uncapped gl.finish() frame timing so vsync caps
 *   are detected and reported transparently.
 */
import * as THREE from 'three';

export interface RenderPassStat {
  passIndex: number;
  calls: number;
  triangles: number;
  points: number;
  lines: number;
}

export interface VramEstimate {
  isEstimate: true;
  note: string;
  geometriesCount: number;
  texturesCount: number;
  renderTargetsCount: number;
  geometriesMB: number;
  texturesMB: number;
  renderTargetsMB: number;
  framebufferMB: number;
  totalEstimatedMB: number;
}

export interface GpuInfo {
  vendor: string;
  renderer: string;
  version: string;
  shadingLanguageVersion: string;
  isSoftwareRenderer: boolean;
  maxTextureSize: number;
  drawingBufferWidth: number;
  drawingBufferHeight: number;
  devicePixelRatio: number;
  viewportWidth: number;
  viewportHeight: number;
}

export type GpuTimerMethod = 'EXT_disjoint_timer_query_webgl2' | 'readPixels_1x1_sync';

export interface FramePerfReport {
  gpu: GpuInfo;
  renderPasses: RenderPassStat[];
  totalCalls: number;
  totalTriangles: number;
  totalPoints: number;
  totalLines: number;
  scenePassCalls: number;
  scenePassTriangles: number;
  postPassCalls: number;
  postPassTriangles: number;
  vram: VramEstimate;
  timing: {
    sampleFrames: number;
    rafAvgMs: number;
    rafP95Ms: number;
    rafMinMs: number;
    rafMaxMs: number;
    rafFps: number;
    cpuAvgMs: number;
    cpuP95Ms: number;
    cpuMinMs: number;
    cpuMaxMs: number;
    gpuTimerMethod: GpuTimerMethod;
    timerQueryExtensionAvailable: boolean;
    gpuSampleRuns: number;
    gpuSampleFramesPerRun: number;
    gpuRunMeansMs: number[];
    gpuAvgMs: number;
    gpuP95Ms: number;
    gpuMinMs: number;
    gpuMaxMs: number;
    gpuStdDevAcrossRunsMs: number;
    gpuCvAcrossRunsPct: number;
    uncappedEstimatedFps: number;
    vsyncLikelyCapped: boolean;
  };
}

function bytesPerTexel(type: THREE.TextureDataType, format: THREE.AnyPixelFormat): number {
  let channels = 4;
  if (format === THREE.RedFormat || format === THREE.RedIntegerFormat || format === THREE.AlphaFormat) channels = 1;
  else if (format === THREE.RGFormat || format === THREE.RGIntegerFormat) channels = 2;
  else if (format === THREE.RGBFormat || format === THREE.RGBIntegerFormat) channels = 3;
  else if (format === THREE.DepthFormat) return 4;
  else if (format === THREE.DepthStencilFormat) return 4;

  switch (type) {
    case THREE.FloatType:
      return channels * 4;
    case THREE.HalfFloatType:
      return channels * 2;
    case THREE.UnsignedShortType:
    case THREE.ShortType:
    case THREE.UnsignedShort4444Type:
    case THREE.UnsignedShort5551Type:
      return 2;
    case THREE.UnsignedIntType:
    case THREE.IntType:
    case THREE.UnsignedInt248Type:
      return 4;
    default:
      return channels; // UnsignedByteType
  }
}

function estimateTextureBytes(tex: THREE.Texture): number {
  const img = tex.image as
    | { width?: number; height?: number; videoWidth?: number; videoHeight?: number; data?: ArrayBufferView }
    | Array<{ width?: number; height?: number }>
    | undefined;
  if (!img) return 0;

  // Cube texture
  if (Array.isArray(img)) {
    let sum = 0;
    for (const face of img) {
      const w = face?.width ?? 0;
      const h = face?.height ?? 0;
      sum += w * h * bytesPerTexel(tex.type, tex.format);
    }
    return tex.generateMipmaps ? sum * 1.3333 : sum;
  }

  const w = img.width ?? img.videoWidth ?? 0;
  const h = img.height ?? img.videoHeight ?? 0;
  if (w <= 0 || h <= 0) return 0;

  const base = w * h * bytesPerTexel(tex.type, tex.format);
  return tex.generateMipmaps ? base * 1.3333 : base;
}

function estimateGeometryBytes(geo: THREE.BufferGeometry): number {
  let bytes = 0;
  for (const attr of Object.values(geo.attributes)) {
    if (attr && 'array' in attr && attr.array && 'byteLength' in attr.array) {
      bytes += attr.array.byteLength;
    }
  }
  if (geo.index?.array) {
    bytes += geo.index.array.byteLength;
  }
  return bytes;
}

function estimateRenderTargetBytes(rt: THREE.WebGLRenderTarget<THREE.Texture | THREE.Texture[]>): number {
  const samples = Math.max(1, rt.samples || 1);
  const w = rt.width;
  const h = rt.height;
  let bytes = 0;
  const texField = rt.texture;
  const textures: THREE.Texture[] = Array.isArray(texField) ? texField : [texField];
  for (const t of textures) {
    const bpp = bytesPerTexel(t.type, t.format);
    const mip = t.generateMipmaps ? 1.3333 : 1;
    bytes += w * h * bpp * mip * samples;
  }
  if (rt.depthBuffer) {
    bytes += w * h * 4 * samples; // D24S8 / D32F
  }
  if (rt.depthTexture) {
    bytes += w * h * 4;
  }
  return bytes;
}

function collectMaterialTextures(mat: THREE.Material, out: Map<string, THREE.Texture>): void {
  const rec = mat as unknown as Record<string, unknown>;
  for (const val of Object.values(rec)) {
    if (val instanceof THREE.Texture) {
      out.set(val.uuid, val);
    }
  }
  const uniforms = (mat as THREE.ShaderMaterial).uniforms;
  if (uniforms) {
    for (const u of Object.values(uniforms)) {
      if (u?.value instanceof THREE.Texture) {
        out.set(u.value.uuid, u.value);
      }
    }
  }
}

export function getGpuInfo(renderer: THREE.WebGLRenderer): GpuInfo {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const vendor = ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) : String(gl.getParameter(gl.VENDOR));
  const gpuRenderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  const version = String(gl.getParameter(gl.VERSION));
  const shadingLanguageVersion = String(gl.getParameter(gl.SHADING_LANGUAGE_VERSION));
  const isSoftwareRenderer = /swiftshader|llvmpipe|softpipe|microsoft basic render|software/i.test(gpuRenderer);
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  return {
    vendor,
    renderer: gpuRenderer,
    version,
    shadingLanguageVersion,
    isSoftwareRenderer,
    maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
    drawingBufferWidth: Math.round(size.x),
    drawingBufferHeight: Math.round(size.y),
    devicePixelRatio: renderer.getPixelRatio(),
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
  return sorted[idx];
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

interface DisjointTimerQueryExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

async function measureGpuFrameRun(
  gl: WebGL2RenderingContext,
  timerExt: DisjointTimerQueryExt | null,
  renderOneFrame: () => void,
  sampleFrames: number,
): Promise<{ method: GpuTimerMethod; samplesMs: number[] }> {
  if (timerExt) {
    const samplesMs: number[] = [];
    // Clear any prior disjoint flag
    gl.getParameter(timerExt.GPU_DISJOINT_EXT);
    for (let i = 0; i < sampleFrames; i++) {
      const query = gl.createQuery();
      if (!query) break;
      gl.beginQuery(timerExt.TIME_ELAPSED_EXT, query);
      renderOneFrame();
      gl.endQuery(timerExt.TIME_ELAPSED_EXT);

      // Wait on rAF ticks until GPU reports query result available
      const ms = await new Promise<number | null>((resolve) => {
        let polls = 0;
        const poll = () => {
          const available = gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE);
          const disjoint = gl.getParameter(timerExt.GPU_DISJOINT_EXT);
          if (available) {
            const ns = Number(gl.getQueryParameter(query, gl.QUERY_RESULT));
            gl.deleteQuery(query);
            resolve(disjoint ? null : ns / 1e6);
          } else if (++polls > 120) {
            gl.deleteQuery(query);
            resolve(null);
          } else {
            requestAnimationFrame(poll);
          }
        };
        requestAnimationFrame(poll);
      });
      if (ms !== null && ms > 0) samplesMs.push(ms);
    }
    if (samplesMs.length >= Math.max(3, Math.floor(sampleFrames * 0.5))) {
      return { method: 'EXT_disjoint_timer_query_webgl2', samplesMs };
    }
  }

  // Fallback: force real pipeline synchronization using 1x1 readPixels (reliable in Chrome/ANGLE)
  const px = new Uint8Array(4);
  renderOneFrame();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // drain prior queued GPU work
  const samplesMs: number[] = [];
  for (let i = 0; i < sampleFrames; i++) {
    const t0 = performance.now();
    renderOneFrame();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    samplesMs.push(performance.now() - t0);
  }
  return { method: 'readPixels_1x1_sync', samplesMs };
}

export async function measureFramePerformance(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  renderOneFrame: () => void,
  options?: {
    rafSampleFrames?: number;
    gpuSampleRuns?: number;
    gpuSampleFramesPerRun?: number;
    warmupFrames?: number;
  },
): Promise<FramePerfReport> {
  const rafSampleFrames = options?.rafSampleFrames ?? 45;
  const gpuSampleRuns = options?.gpuSampleRuns ?? 3;
  const gpuSampleFramesPerRun = options?.gpuSampleFramesPerRun ?? 16;
  const warmupFrames = options?.warmupFrames ?? 8;

  // 1. Warmup frames so shaders/VAO/shadow maps are compiled and resident
  for (let i = 0; i < warmupFrames; i++) {
    renderOneFrame();
  }

  // 2. Single-frame pass & render-target capture (zero coupling to PostProcessing internals)
  const passes: RenderPassStat[] = [];
  const boundTargets = new Set<THREE.WebGLRenderTarget<THREE.Texture | THREE.Texture[]>>();

  const prevAutoReset = renderer.info.autoReset;
  const origRender = renderer.render.bind(renderer);
  const origSetRT = renderer.setRenderTarget.bind(renderer);

  renderer.info.autoReset = false;
  renderer.info.reset();

  let prevCalls = 0;
  let prevTris = 0;
  let prevPoints = 0;
  let prevLines = 0;

  (renderer as unknown as { render: typeof renderer.render }).render = (s, c) => {
    origRender(s, c);
    const curCalls = renderer.info.render.calls;
    const curTris = renderer.info.render.triangles;
    const curPoints = renderer.info.render.points;
    const curLines = renderer.info.render.lines;
    passes.push({
      passIndex: passes.length,
      calls: curCalls - prevCalls,
      triangles: curTris - prevTris,
      points: curPoints - prevPoints,
      lines: curLines - prevLines,
    });
    prevCalls = curCalls;
    prevTris = curTris;
    prevPoints = curPoints;
    prevLines = curLines;
  };

  (renderer as unknown as { setRenderTarget: typeof renderer.setRenderTarget }).setRenderTarget = (
    target,
    activeCubeFace,
    activeMipmapLevel,
  ) => {
    if (target) boundTargets.add(target);
    origSetRT(target, activeCubeFace, activeMipmapLevel);
  };

  try {
    renderOneFrame();
  } finally {
    (renderer as unknown as { render: typeof renderer.render }).render = origRender;
    (renderer as unknown as { setRenderTarget: typeof renderer.setRenderTarget }).setRenderTarget = origSetRT;
    renderer.info.autoReset = prevAutoReset;
  }

  const totalCalls = prevCalls;
  const totalTriangles = prevTris;
  const totalPoints = prevPoints;
  const totalLines = prevLines;
  const scenePassCalls = passes[0]?.calls ?? 0;
  const scenePassTriangles = passes[0]?.triangles ?? 0;
  const postPassCalls = totalCalls - scenePassCalls;
  const postPassTriangles = totalTriangles - scenePassTriangles;

  // 3. Estimate VRAM from active scene geometries, textures, shadow maps, and discovered render targets
  const geometries = new Map<string, THREE.BufferGeometry>();
  const textures = new Map<string, THREE.Texture>();

  if (scene.background instanceof THREE.Texture) textures.set(scene.background.uuid, scene.background);
  if (scene.environment instanceof THREE.Texture) textures.set(scene.environment.uuid, scene.environment);

  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry instanceof THREE.BufferGeometry) {
      geometries.set(mesh.geometry.uuid, mesh.geometry);
    }
    const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
    for (const m of mats) {
      if (m) collectMaterialTextures(m, textures);
    }
    const light = obj as THREE.Light & { shadow?: { map?: THREE.WebGLRenderTarget | null } };
    if (light.shadow?.map) {
      boundTargets.add(light.shadow.map);
    }
  });

  let geoBytes = 0;
  for (const g of geometries.values()) geoBytes += estimateGeometryBytes(g);

  let texBytes = 0;
  for (const t of textures.values()) texBytes += estimateTextureBytes(t);

  let rtBytes = 0;
  for (const rt of boundTargets) rtBytes += estimateRenderTargetBytes(rt);

  const gpu = getGpuInfo(renderer);
  const gl = renderer.getContext();
  const attrs = gl.getContextAttributes();
  const fbSamples = attrs?.antialias ? 4 : 1;
  // Color (4B RGBA8) + Depth/Stencil (4B D24S8) * MSAA samples (front+back double buffer approx)
  const fbBytes = gpu.drawingBufferWidth * gpu.drawingBufferHeight * 8 * fbSamples;

  const toMB = (b: number) => round2(b / (1024 * 1024));
  const vram: VramEstimate = {
    isEstimate: true,
    note: 'Estimate from scene BufferGeometries, Textures, bound WebGLRenderTargets (composer + shadows), and default framebuffer; WebGL cannot query hardware VRAM directly.',
    geometriesCount: geometries.size,
    texturesCount: textures.size,
    renderTargetsCount: boundTargets.size,
    geometriesMB: toMB(geoBytes),
    texturesMB: toMB(texBytes),
    renderTargetsMB: toMB(rtBytes),
    framebufferMB: toMB(fbBytes),
    totalEstimatedMB: toMB(geoBytes + texBytes + rtBytes + fbBytes),
  };

  // 4. Measure rAF frame pacing AND JS/WebGL CPU submission time separately over `rafSampleFrames`
  const rafDts: number[] = [];
  const cpuDts: number[] = [];
  await new Promise<void>((resolve) => {
    let last = performance.now();
    let count = 0;
    const step = (now: number) => {
      const c0 = performance.now();
      renderOneFrame();
      const cpuMs = performance.now() - c0;
      if (count > 0) {
        rafDts.push(now - last);
        cpuDts.push(cpuMs);
      }
      last = now;
      count++;
      if (count <= rafSampleFrames) {
        requestAnimationFrame(step);
      } else {
        resolve();
      }
    };
    requestAnimationFrame(step);
  });

  const sortedRaf = [...rafDts].sort((a, b) => a - b);
  const rafAvgMs = sortedRaf.reduce((a, b) => a + b, 0) / Math.max(1, sortedRaf.length);
  const rafP95Ms = percentile(sortedRaf, 0.95);
  const rafMinMs = sortedRaf[0] ?? 0;
  const rafMaxMs = sortedRaf[sortedRaf.length - 1] ?? 0;
  const rafFps = rafAvgMs > 0 ? 1000 / rafAvgMs : 0;

  const sortedCpu = [...cpuDts].sort((a, b) => a - b);
  const cpuAvgMs = sortedCpu.reduce((a, b) => a + b, 0) / Math.max(1, sortedCpu.length);
  const cpuP95Ms = percentile(sortedCpu, 0.95);
  const cpuMinMs = sortedCpu[0] ?? 0;
  const cpuMaxMs = sortedCpu[sortedCpu.length - 1] ?? 0;

  // 5. Measure uncapped GPU frame time across multiple runs using EXT_disjoint_timer_query_webgl2,
  //    or 1x1 readPixels sync fallback (never gl.finish(), which Chrome/ANGLE may ignore).
  const gl2 = gl as WebGL2RenderingContext;
  const timerExt = (
    typeof gl2.createQuery === 'function' ? gl2.getExtension('EXT_disjoint_timer_query_webgl2') : null
  ) as DisjointTimerQueryExt | null;

  const allGpuSamples: number[] = [];
  const runMeans: number[] = [];
  let gpuTimerMethod: GpuTimerMethod = timerExt ? 'EXT_disjoint_timer_query_webgl2' : 'readPixels_1x1_sync';

  for (let r = 0; r < gpuSampleRuns; r++) {
    // Brief rAF yield between runs so each run is an independent measurement sample
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const res = await measureGpuFrameRun(gl2, timerExt, renderOneFrame, gpuSampleFramesPerRun);
    gpuTimerMethod = res.method;
    const mean = res.samplesMs.reduce((a, b) => a + b, 0) / Math.max(1, res.samplesMs.length);
    runMeans.push(round2(mean));
    allGpuSamples.push(...res.samplesMs);
  }

  const sortedGpu = [...allGpuSamples].sort((a, b) => a - b);
  const gpuAvgMs = sortedGpu.reduce((a, b) => a + b, 0) / Math.max(1, sortedGpu.length);
  const gpuP95Ms = percentile(sortedGpu, 0.95);
  const gpuMinMs = sortedGpu[0] ?? 0;
  const gpuMaxMs = sortedGpu[sortedGpu.length - 1] ?? 0;

  const meanOfRuns = runMeans.reduce((a, b) => a + b, 0) / Math.max(1, runMeans.length);
  const varianceRuns =
    runMeans.reduce((acc, m) => acc + (m - meanOfRuns) * (m - meanOfRuns), 0) / Math.max(1, runMeans.length);
  const gpuStdDevAcrossRunsMs = Math.sqrt(varianceRuns);
  const gpuCvAcrossRunsPct = meanOfRuns > 0 ? (gpuStdDevAcrossRunsMs / meanOfRuns) * 100 : 0;

  const uncappedEstimatedFps = gpuAvgMs > 0 ? 1000 / gpuAvgMs : 0;
  const vsyncLikelyCapped = rafAvgMs > gpuAvgMs * 1.25 && rafFps <= 245;

  return {
    gpu,
    renderPasses: passes,
    totalCalls,
    totalTriangles,
    totalPoints,
    totalLines,
    scenePassCalls,
    scenePassTriangles,
    postPassCalls,
    postPassTriangles,
    vram,
    timing: {
      sampleFrames: rafDts.length,
      rafAvgMs: round2(rafAvgMs),
      rafP95Ms: round2(rafP95Ms),
      rafMinMs: round2(rafMinMs),
      rafMaxMs: round2(rafMaxMs),
      rafFps: round2(rafFps),
      cpuAvgMs: round2(cpuAvgMs),
      cpuP95Ms: round2(cpuP95Ms),
      cpuMinMs: round2(cpuMinMs),
      cpuMaxMs: round2(cpuMaxMs),
      gpuTimerMethod,
      timerQueryExtensionAvailable: Boolean(timerExt),
      gpuSampleRuns,
      gpuSampleFramesPerRun,
      gpuRunMeansMs: runMeans,
      gpuAvgMs: round2(gpuAvgMs),
      gpuP95Ms: round2(gpuP95Ms),
      gpuMinMs: round2(gpuMinMs),
      gpuMaxMs: round2(gpuMaxMs),
      gpuStdDevAcrossRunsMs: round2(gpuStdDevAcrossRunsMs),
      gpuCvAcrossRunsPct: round2(gpuCvAcrossRunsPct),
      uncappedEstimatedFps: round2(uncappedEstimatedFps),
      vsyncLikelyCapped,
    },
  };
}
