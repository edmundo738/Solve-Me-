import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { createAnimeToonMaterial } from '../materials';
import {
  computeAdaptiveVerticalFov,
  computeSafeAnisotropy,
  computeSafePixelRatio,
  isAndroidDevice,
  selectShadowConfig,
} from '../rendererConfig';

function makeDummyToonGradient(): THREE.DataTexture {
  const data = new Uint8Array([
    105, 105, 105, 255,
    190, 190, 190, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function makeDummyColorMap(): THREE.DataTexture {
  const data = new Uint8Array([220, 160, 110, 255, 200, 140, 95, 255, 180, 120, 80, 255, 240, 190, 140, 255]);
  const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

interface InternalRendererLike extends THREE.WebGPURenderer {
  _nodes: {
    _createNodeBuilder: (
      renderObject: {
        object: THREE.Object3D;
        material: THREE.Material;
        scene: THREE.Scene;
        camera: THREE.Camera;
        lightsNode: THREE.LightsNode;
        clippingContext: null;
      },
      material: THREE.Material
    ) => {
      build: () => void;
      vertexShader: string;
      fragmentShader: string;
    };
  };
}

async function createStubbedRenderer(opts: {
  forceWebGL: boolean;
  compatibilityMode: boolean;
  supportsTextureCompare: boolean;
  shadowMapType: THREE.ShadowMapType;
}): Promise<InternalRendererLike> {
  const fakeCanvas = {
    width: 300,
    height: 150,
    style: {},
    addEventListener: () => {},
    removeEventListener: () => {},
    getContext: () => null,
  } as unknown as HTMLCanvasElement;
  const renderer = new THREE.WebGPURenderer({ forceWebGL: opts.forceWebGL, canvas: fakeCanvas });
  const backend = renderer.backend as unknown as Record<string, unknown>;

  backend.init = async () => {
    backend.renderer = renderer;
  };
  backend.compatibilityMode = opts.compatibilityMode;
  backend._compatibility = {
    [THREE.Compatibility.TEXTURE_COMPARE]: opts.supportsTextureCompare,
  };
  backend.has = () => true;
  backend.getMaxAnisotropy = () => 4;

  if (opts.forceWebGL) {
    backend.gl = {
      getParameter: () => 0,
      getExtension: () => null,
      MAX_TEXTURE_MAX_ANISOTROPY_EXT: 0x84ff,
    };
  } else {
    backend.device = {
      limits: {
        maxTextureDimension2D: 8192,
        maxSampledTexturesPerShaderStage: 16,
      },
      features: new Set(opts.compatibilityMode ? [] : ['core-features-and-limits']),
      destroy: () => {},
    };
  }

  await renderer.init();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = opts.shadowMapType;
  return renderer as unknown as InternalRendererLike;
}

function buildMaterialShaders(
  renderer: InternalRendererLike,
  material: THREE.Material,
  withShadowScene = true
): { vertexShader: string; fragmentShader: string } {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(54, 1, 0.1, 100);
  const lights: THREE.Light[] = [];
  if (withShadowScene) {
    const hemi = new THREE.HemisphereLight(0xd6edfa, 0xd47e4e, 1.35);
    scene.add(hemi);
    lights.push(hemi);
    const sun = new THREE.DirectionalLight(0xfff1cc, 1.7);
    sun.position.set(28, 44, 24);
    sun.castShadow = true;
    scene.add(sun);
    lights.push(sun);
  }
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);

  const lightsNode = new THREE.LightsNode().setLights(lights);
  const renderObject = {
    object: mesh,
    material,
    scene,
    camera,
    lightsNode,
    clippingContext: null,
  };

  const builder = renderer._nodes._createNodeBuilder(renderObject, material);
  builder.build();
  geo.dispose();
  return {
    vertexShader: builder.vertexShader,
    fragmentShader: builder.fragmentShader,
  };
}

describe('Android & WebGPU compatibility configuration', () => {
  it('detects Android user agents accurately', () => {
    expect(
      isAndroidDevice(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36'
      )
    ).toBe(true);
    expect(
      isAndroidDevice(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'
      )
    ).toBe(false);
  });

  it('caps DPR and anisotropy safely for Android and software rasterizers', () => {
    expect(computeSafePixelRatio(true, false)).toBe(1);
    expect(computeSafePixelRatio(true, true)).toBe(1);

    const fakeRenderer8 = { getMaxAnisotropy: () => 16 } as unknown as THREE.WebGPURenderer;
    const fakeRenderer2 = { getMaxAnisotropy: () => 2 } as unknown as THREE.WebGPURenderer;
    expect(computeSafeAnisotropy(fakeRenderer8, false, false)).toBe(8);
    expect(computeSafeAnisotropy(fakeRenderer8, false, true)).toBe(4);
    expect(computeSafeAnisotropy(fakeRenderer2, false, true)).toBe(2);
    expect(computeSafeAnisotropy(fakeRenderer8, true, true)).toBe(1);
  });

  it('expands vertical FOV proportionally on portrait screens while keeping desktop unchanged', () => {
    expect(computeAdaptiveVerticalFov(54, 16 / 9)).toBe(54);
    const portraitFov = computeAdaptiveVerticalFov(54, 390 / 844);
    expect(portraitFov).toBeGreaterThan(68);
    expect(portraitFov).toBeLessThanOrEqual(78);
  });

  it('selects VSMShadowMap for WebGPU compat / non-TEXTURE_COMPARE and PCFShadowMap for core WebGPU / WebGL2', () => {
    const desktopCore = selectShadowConfig({
      isWebGPUBackend: true,
      compatibilityMode: false,
      supportsTextureCompare: true,
      isSoftwareGl: false,
    });
    expect(desktopCore.enabled).toBe(true);
    expect(desktopCore.type).toBe(THREE.PCFShadowMap);

    const webgpuCompat = selectShadowConfig({
      isWebGPUBackend: true,
      compatibilityMode: true,
      supportsTextureCompare: false,
      isSoftwareGl: false,
    });
    expect(webgpuCompat.enabled).toBe(true);
    expect(webgpuCompat.type).toBe(THREE.VSMShadowMap);

    const androidVulkanWebGpu = selectShadowConfig({
      isWebGPUBackend: true,
      compatibilityMode: false,
      supportsTextureCompare: false,
      isSoftwareGl: false,
    });
    expect(androidVulkanWebGpu.enabled).toBe(true);
    expect(androidVulkanWebGpu.type).toBe(THREE.VSMShadowMap);

    const webglFallback = selectShadowConfig({
      isWebGPUBackend: false,
      compatibilityMode: false,
      supportsTextureCompare: true,
      isSoftwareGl: false,
    });
    expect(webglFallback.enabled).toBe(true);
    expect(webglFallback.type).toBe(THREE.PCFShadowMap);

    const software = selectShadowConfig({
      isWebGPUBackend: false,
      compatibilityMode: false,
      supportsTextureCompare: true,
      isSoftwareGl: true,
    });
    expect(software.enabled).toBe(false);
  });

  it('generates valid WGSL & GLSL shaders for MeshToonNodeMaterial without depth-.x bugs or unguarded pow(0)', async () => {
    const gradientMap = makeDummyToonGradient();
    const map = makeDummyColorMap();

    const makeMaterials = () => [
      createAnimeToonMaterial({
        color: 0xffffff,
        gradientMap,
        map,
        rimColor: 0xffe4b5,
        rimStrength: 0.24,
      }),
      createAnimeToonMaterial({
        color: 0x4e6bbf,
        gradientMap,
        rimColor: 0xbcd0ff,
        rimStrength: 0.35,
        emissive: 0x3b59b6,
        emissiveIntensity: 0.25,
      }),
      new THREE.MeshStandardMaterial({
        color: 0xb9c4d2,
        metalness: 1.0,
        roughness: 0.13,
      }),
    ];

    // 1) WebGPU Compatibility Mode with VSMShadowMap (must NOT emit textureLoad(texture_depth_2d).x)
    const compatRenderer = await createStubbedRenderer({
      forceWebGL: false,
      compatibilityMode: true,
      supportsTextureCompare: false,
      shadowMapType: THREE.VSMShadowMap,
    });

    for (const mat of makeMaterials()) {
      const { vertexShader, fragmentShader } = buildMaterialShaders(compatRenderer, mat);
      expect(vertexShader).not.toContain('NaN');
      expect(fragmentShader).not.toContain('NaN');
      expect(fragmentShader).not.toContain('undefined');
      // Must not have texture_depth_2d sampled via textureLoad(...).x
      if (fragmentShader.includes('texture_depth_2d')) {
        expect(fragmentShader).not.toMatch(/textureLoad\([^)]*\)\.x/);
      }
      mat.dispose();
    }
    compatRenderer.dispose();

    // 2) Android Vulkan WebGPU (compat=false, TEXTURE_COMPARE=false) with VSMShadowMap
    const androidVulkanRenderer = await createStubbedRenderer({
      forceWebGL: false,
      compatibilityMode: false,
      supportsTextureCompare: false,
      shadowMapType: THREE.VSMShadowMap,
    });

    for (const mat of makeMaterials()) {
      const { vertexShader, fragmentShader } = buildMaterialShaders(androidVulkanRenderer, mat);
      expect(vertexShader).not.toContain('NaN');
      expect(fragmentShader).not.toContain('NaN');
      expect(fragmentShader).not.toContain('undefined');
      expect(fragmentShader).not.toContain('texture_depth_2d');
      mat.dispose();
    }
    androidVulkanRenderer.dispose();

    // 3) WebGL2 fallback (forceWebGL: true, PCFShadowMap) — Fresnel pow base must be clamped >= 1e-4
    const webglRenderer = await createStubbedRenderer({
      forceWebGL: true,
      compatibilityMode: false,
      supportsTextureCompare: true,
      shadowMapType: THREE.PCFShadowMap,
    });

    const toonMats = makeMaterials().slice(0, 2);
    for (const mat of toonMats) {
      const { vertexShader, fragmentShader } = buildMaterialShaders(webglRenderer, mat);
      expect(vertexShader).not.toContain('NaN');
      expect(fragmentShader).not.toContain('NaN');
      expect(fragmentShader).not.toContain('undefined');
      // Verify Fresnel pow() has max(..., 0.0001) protection against pow(0.0, 3.2)
      expect(fragmentShader).toMatch(/pow\(\s*max\(/);
      mat.dispose();
    }
    webglRenderer.dispose();

    gradientMap.dispose();
    map.dispose();
  });
});
