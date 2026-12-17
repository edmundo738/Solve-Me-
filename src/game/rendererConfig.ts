import * as THREE from 'three/webgpu';

export interface ShadowConfig {
  enabled: boolean;
  type: THREE.ShadowMapType;
  bias: number;
  normalBias: number;
  radius: number;
  blurSamples: number;
  mapSize: number;
}

export interface CompatibleRendererOptions {
  antialias?: boolean;
  isSoftwareGl?: boolean;
  forceWebGL?: boolean;
  width?: number;
  height?: number;
  onLog?: (msg: string) => void;
  onPipelineError?: (err: unknown) => void;
}

export interface CompatibleRendererResult {
  renderer: THREE.WebGPURenderer;
  shadowConfig: ShadowConfig;
  isAndroid: boolean;
  usingWebGLFallback: boolean;
  isCompatibilityMode: boolean;
  pixelRatio: number;
}

export function isAndroidDevice(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : ''
): boolean {
  return /Android/i.test(userAgent);
}

/**
 * Detects software WebGL rasterizers without penalizing browsers that have
 * WebGPU available even if WebGL2 context creation is restricted.
 */
export function detectSoftwareGl(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) {
      const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
      return !hasWebGpu;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return typeof navigator === 'undefined' || !('gpu' in navigator);
  }
}

export function computeSafePixelRatio(
  isSoftwareGl: boolean,
  isAndroid = isAndroidDevice()
): number {
  if (isSoftwareGl) return 1;
  const dpr =
    typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
      ? window.devicePixelRatio
      : 1;
  return Math.max(1, Math.min(dpr, isAndroid ? 1.75 : 2));
}

export function computeAdaptiveVerticalFov(baseFovDeg: number, aspect: number): number {
  if (!Number.isFinite(aspect) || aspect <= 0 || aspect >= 1.15) return baseFovDeg;
  const scale = Math.pow(1.15 / Math.max(0.42, aspect), 0.38);
  return Math.min(78, Math.max(baseFovDeg, baseFovDeg * scale));
}

export function computeSafeAnisotropy(
  renderer: THREE.WebGPURenderer,
  isSoftwareGl: boolean,
  isAndroid = isAndroidDevice()
): number {
  if (isSoftwareGl) return 1;
  const cap = isAndroid ? 4 : 8;
  try {
    const maxAniso =
      typeof renderer.getMaxAnisotropy === 'function' ? renderer.getMaxAnisotropy() : cap;
    if (!Number.isFinite(maxAniso) || maxAniso <= 0) return Math.min(4, cap);
    return Math.max(1, Math.min(cap, maxAniso));
  } catch {
    return Math.min(4, cap);
  }
}

/**
 * Selects shadow map type and parameters tuned to backend capabilities.
 *
 * Three.js 0.187 has a WGSLNodeBuilder bug on WebGPU compatibilityMode with depth-compare
 * shadow maps (`PCFShadowMap` / `BasicShadowMap`) where `textureLoad(texture_depth_2d).x`
 * fails WGSL validation (`[Invalid ShaderModule "fragment"]`) and breaks all shadow-receiving
 * `MeshToonNodeMaterial` pipelines. In addition, WebGPU disables `TEXTURE_COMPARE` on Android,
 * reducing `PCFShadowMap` to unsmoothed nearest sampling. Switching WebGPU compat or
 * non-TEXTURE_COMPARE backends to `VSMShadowMap` keeps smooth real-time shadows and valid WGSL.
 */
export function selectShadowConfig(params: {
  isWebGPUBackend: boolean;
  compatibilityMode: boolean;
  supportsTextureCompare: boolean;
  isSoftwareGl: boolean;
}): ShadowConfig {
  if (params.isSoftwareGl) {
    return {
      enabled: false,
      type: THREE.PCFShadowMap,
      bias: -0.0012,
      normalBias: 0.05,
      radius: 2,
      blurSamples: 8,
      mapSize: 512,
    };
  }

  if (params.isWebGPUBackend && (params.compatibilityMode || !params.supportsTextureCompare)) {
    return {
      enabled: true,
      type: THREE.VSMShadowMap,
      bias: -0.0004,
      normalBias: 0.02,
      radius: 2.2,
      blurSamples: 8,
      mapSize: 1024,
    };
  }

  return {
    enabled: true,
    type: THREE.PCFShadowMap,
    bias: -0.0012,
    normalBias: 0.05,
    radius: 2,
    blurSamples: 8,
    mapSize: 1024,
  };
}

export function applyDirectionalShadowConfig(
  light: THREE.DirectionalLight,
  config: ShadowConfig
): void {
  light.castShadow = config.enabled;
  light.shadow.mapSize.set(config.mapSize, config.mapSize);
  light.shadow.bias = config.bias;
  light.shadow.normalBias = config.normalBias;
  light.shadow.radius = config.radius;
  light.shadow.blurSamples = config.blurSamples;
}

function readBackendFlags(renderer: THREE.WebGPURenderer): {
  isWebGPUBackend: boolean;
  compatibilityMode: boolean;
  supportsTextureCompare: boolean;
} {
  const backend = renderer.backend as unknown as {
    isWebGPUBackend?: boolean;
    compatibilityMode?: boolean;
  };
  const isWebGPUBackend = Boolean(backend?.isWebGPUBackend);
  const compatibilityMode = Boolean(backend?.compatibilityMode);
  let supportsTextureCompare = true;
  try {
    supportsTextureCompare = renderer.hasCompatibility(THREE.Compatibility.TEXTURE_COMPARE);
  } catch {
    supportsTextureCompare = !isWebGPUBackend || !compatibilityMode;
  }
  return { isWebGPUBackend, compatibilityMode, supportsTextureCompare };
}

function configureRendererDefaults(
  renderer: THREE.WebGPURenderer,
  shadowConfig: ShadowConfig
): void {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = shadowConfig.enabled;
  renderer.shadowMap.type = shadowConfig.type;
}

/**
 * Creates and initializes a `THREE.WebGPURenderer` with Android and WebGPU
 * compatibility safeguards while preserving full anime toon visual fidelity.
 */
export async function createCompatibleRenderer(
  options: CompatibleRendererOptions = {}
): Promise<CompatibleRendererResult> {
  const isSoftwareGl = options.isSoftwareGl ?? false;
  const isAndroid = isAndroidDevice();
  const antialias = options.antialias ?? !isSoftwareGl;
  const pixelRatio = computeSafePixelRatio(isSoftwareGl, isAndroid);

  const makeAndInit = async (forceWebGL: boolean): Promise<THREE.WebGPURenderer> => {
    const renderer = new THREE.WebGPURenderer({
      antialias,
      powerPreference: 'high-performance',
      forceWebGL,
    });
    renderer.setPixelRatio(pixelRatio);
    if (options.width && options.height) {
      renderer.setSize(options.width, options.height);
    }
    if (options.onPipelineError) {
      renderer.onError = (err) => {
        options.onPipelineError?.(err);
      };
    }
    await renderer.init();
    return renderer;
  };

  let renderer: THREE.WebGPURenderer;
  let forceWebGL = Boolean(options.forceWebGL);

  try {
    renderer = await makeAndInit(forceWebGL);
  } catch {
    forceWebGL = true;
    renderer = await makeAndInit(true);
  }

  let flags = readBackendFlags(renderer);

  // Android WebGPU Compatibility Mode (typically GLES via ANGLE/Dawn) can suffer from
  // driver-level shader/texture quirks; WebGL2 NodeBackend gives identical TSL materials,
  // crisp textures, and native sampler2DShadow PCF shadows.
  if (isAndroid && flags.isWebGPUBackend && flags.compatibilityMode && !forceWebGL) {
    options.onLog?.('Android WebGPU compat detetado — a usar WebGL2 nativo com shaders TSL');
    renderer.dispose();
    forceWebGL = true;
    renderer = await makeAndInit(true);
    flags = readBackendFlags(renderer);
  }

  const shadowConfig = selectShadowConfig({
    isWebGPUBackend: flags.isWebGPUBackend,
    compatibilityMode: flags.compatibilityMode,
    supportsTextureCompare: flags.supportsTextureCompare,
    isSoftwareGl,
  });

  configureRendererDefaults(renderer, shadowConfig);

  if (flags.isWebGPUBackend && shadowConfig.type === THREE.VSMShadowMap) {
    options.onLog?.('WebGPU com sombras VSM suaves ativadas para compatibilidade de shader');
  }

  return {
    renderer,
    shadowConfig,
    isAndroid,
    usingWebGLFallback: !flags.isWebGPUBackend,
    isCompatibilityMode: flags.compatibilityMode,
    pixelRatio,
  };
}
