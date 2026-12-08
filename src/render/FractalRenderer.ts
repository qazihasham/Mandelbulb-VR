import {
  AlwaysDepth,
  Matrix4,
  RGBAFormat,
  Color,
  DirectionalLight,
  Group,
  HalfFloatType,
  HemisphereLight,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
  Vector3,
  type Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
  type IUniform,
} from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Level } from '../levels/level';
import { PALETTES } from '../palettes';
import type { Settings } from '../settings';
import vert from './raymarch.vert.glsl?raw';
import fragTemplate from './raymarch.frag.glsl?raw';
import bakeFrag from './nebula-bake.frag.glsl?raw';

const PRE_TILE = 8;

export const KEY_DIR = new Vector3(0.45, 0.6, 0.35).normalize();

export interface FrameState {
  player: Vector3;
  localPerMetre: number;
  playerDE: number;
  steps: number;
  iterations: number;
  detail: number;
  shadows: boolean;
  aoSamples: number;
  vignette: number;
  warn: number;
  nearFade: number;
  colorShift: number;
  time: number;
}

export class FractalRenderer {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly rig = new Group();
  readonly camera: PerspectiveCamera;
  private material!: ShaderMaterial;
  private quad!: Mesh;
  private uniforms: Record<string, IUniform> = {};
  private proceduralBg: WebGLRenderTarget;
  private bgCache = new Map<string, Texture>();
  private currentBg = '';
  private bloomStrength = 0;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private composerLoading = false;
  private preMaterial!: ShaderMaterial;
  private preScene = new Scene();
  private preQuad!: Mesh;
  private preTarget: WebGLRenderTarget | null = null;
  private preCam = new PerspectiveCamera();
  private preW = 1;
  private preSupported: boolean;
  preEnabled = true;
  private pcVr = false;
  private xrResScale = 1;
  private lowTarget: WebGLRenderTarget | null = null;
  private lowScene = new Scene();
  private lowMaterial!: ShaderMaterial;
  private lowQuad!: Mesh;
  private upMaterial: ShaderMaterial;
  private lowW = 1;
  mirrorXr = false;
  private timerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private timerQueries: WebGLQuery[] = [];
  gpuMs = 0;

  constructor(container: HTMLElement, opts: { classicXrLayer?: boolean } = {}) {
    if (opts.classicXrLayer && typeof XRWebGLBinding !== 'undefined' && 'createProjectionLayer' in XRWebGLBinding.prototype) {
      delete (XRWebGLBinding.prototype as { createProjectionLayer?: unknown }).createProjectionLayer;
    }
    this.pcVr = this.mirrorXr = !!opts.classicXrLayer;
    this.upMaterial = new ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D uLow;
        uniform vec2 uLowRes;
        uniform float uLowOffset;
        varying vec2 vUv;
        void main() {
          vec2 p = clamp(vUv * uLowRes, vec2(0.5), uLowRes - 0.5);
          vec4 c = texture(uLow, vec2(p.x + uLowOffset, p.y) / vec2(textureSize(uLow, 0)));
          float depth = texelFetch(uLow, ivec2(min(vUv * uLowRes, uLowRes - 1.0)) + ivec2(int(uLowOffset), 0), 0).a;
          gl_FragColor = vec4(c.rgb, 1.0);
          gl_FragDepth = depth;
          #include <colorspace_fragment>
        }`,
      uniforms: { uLow: { value: null }, uLowRes: { value: new Vector2(1, 1) }, uLowOffset: { value: 0 } },
      depthTest: true,
      depthFunc: AlwaysDepth,
      depthWrite: true,
    });
    this.renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    this.renderer.setClearColor(new Color(0x000000));
    container.appendChild(this.renderer.domElement);

    this.camera = new PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 100);
    this.rig.add(this.camera);
    this.scene.add(this.rig);
    this.scene.add(new HemisphereLight(0xb8b0ff, 0x201030, 1.2));
    const key = new DirectionalLight(0xffffff, 1.5);
    key.position.copy(KEY_DIR);
    this.scene.add(key);

    this.preSupported = this.renderer.extensions.has('EXT_color_buffer_float');
    this.timerExt = this.renderer.getContext().getExtension('EXT_disjoint_timer_query_webgl2');
    this.preCam.matrixAutoUpdate = false;
    this.preCam.matrixWorldAutoUpdate = false;
    this.proceduralBg = this.bakeProceduralBackdrop();
    window.addEventListener('resize', () => this.resize());
  }

  setLevel(level: Level): void {
    const frag = fragTemplate.replace(/^\/\/#include-level\s*$/m, () => level.glsl);
    this.uniforms = {
      uPlayer: { value: new Vector3() },
      uLocalPerMetre: { value: 0.001 },
      uViewHeight: { value: 1000 },
      uTime: { value: 0 },
      uSteps: { value: 160 },
      uIter: { value: 10 },
      uAOSamples: { value: 4 },
      uDetail: { value: 1 },
      uMinEps: { value: 1e-6 },
      uBound: { value: 1.35 },
      uShadows: { value: 0 },
      uPalA: { value: new Vector3() },
      uPalB: { value: new Vector3() },
      uPalC: { value: new Vector3() },
      uPalD: { value: new Vector3() },
      uCustom: { value: 0 },
      uCol1: { value: new Color() },
      uCol2: { value: new Color() },
      uCol3: { value: new Color() },
      uColorBy: { value: 0 },
      uColorShift: { value: 0 },
      uGlowColor: { value: new Color() },
      uGlowIntensity: { value: 1 },
      uNebulosity: { value: 0.5 },
      uGlowWidth: { value: 0.1 },
      uFogScale: { value: 10 },
      uKeyDir: { value: KEY_DIR.clone() },
      uExposure: { value: 1 },
      uBgTex: { value: this.proceduralBg.texture },
      uBgIntensity: { value: 1 },
      uStars: { value: 1 },
      uVignette: { value: 0 },
      uWarn: { value: 0 },
      uNearFade: { value: 1 },
      uPre: { value: null },
      uPreOn: { value: 0 },
      uPreRes: { value: new Vector2(1, 1) },
      uPreOffset: { value: 0 },
      uPreSteps: { value: 96 },
      ...level.uniforms,
    };
    this.material?.dispose();
    this.material = new ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: this.uniforms,
      depthTest: true,
      depthFunc: AlwaysDepth,
      depthWrite: true,
    });
    this.preMaterial?.dispose();
    this.preMaterial = new ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: this.uniforms,
      defines: { CONE_PASS: '' },
      depthTest: false,
      depthWrite: false,
    });
    if (!this.preQuad) {
      this.preQuad = new Mesh(new PlaneGeometry(2, 2), this.preMaterial);
      this.preQuad.frustumCulled = false;
      this.preScene.add(this.preQuad);
    } else {
      this.preQuad.material = this.preMaterial;
    }
    this.lowMaterial?.dispose();
    this.lowMaterial = new ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: this.uniforms,
      defines: { LOW_RES: '' },
      depthTest: false,
      depthWrite: false,
    });
    if (!this.lowQuad) {
      this.lowQuad = new Mesh(new PlaneGeometry(2, 2), this.lowMaterial);
      this.lowQuad.frustumCulled = false;
      this.lowScene.add(this.lowQuad);
    } else {
      this.lowQuad.material = this.lowMaterial;
    }
    if (!this.quad) {
      this.quad = new Mesh(new PlaneGeometry(2, 2), this.material);
      this.quad.frustumCulled = false;
      this.quad.renderOrder = -1000;
      this.quad.onBeforeRender = (_r, _s, cam) => {
        const cams: unknown[] = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera().cameras : [];
        const eye = Math.max(0, cams.indexOf(cam));
        this.uniforms.uPreOffset.value = eye * this.preW;
        this.upMaterial.uniforms.uLowOffset.value = eye * this.lowW;
        (this.quad.material as ShaderMaterial).uniformsNeedUpdate = true;
      };
      this.scene.add(this.quad);
    } else {
      this.quad.material = this.material;
    }
    this.warmUp();
  }

  private warmUp(): void {
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevXr = r.xr.enabled;
    r.xr.enabled = false;
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
    r.setRenderTarget(target);
    r.render(this.preScene, this.preCam);
    r.render(this.lowScene, this.preCam);
    r.setRenderTarget(prevTarget);
    r.xr.enabled = prevXr;
    target.dispose();
    const mat = this.quad.material;
    this.quad.material = this.upMaterial;
    r.compile(this.scene, this.camera);
    this.quad.material = this.material;
    r.compile(this.scene, this.camera);
    this.quad.material = mat;
  }

  applySettings(s: Settings): void {
    const u = this.uniforms;
    const pal = PALETTES[s.color.palette] ?? PALETTES.Nebula;
    u.uPalA.value.fromArray(pal.a);
    u.uPalB.value.fromArray(pal.b);
    u.uPalC.value.fromArray(pal.c);
    u.uPalD.value.fromArray(pal.d);
    u.uCustom.value = s.color.custom ? 1 : 0;
    (u.uCol1.value as Color).set(s.color.base);
    (u.uCol2.value as Color).set(s.color.crevice);
    (u.uCol3.value as Color).set(s.color.highlight);
    (u.uGlowColor.value as Color).set(s.color.glowColor);
    u.uGlowIntensity.value = s.color.glowIntensity;
    u.uNebulosity.value = s.color.nebulosity;
    u.uColorBy.value = ['orbit trap', 'distance from centre', 'iteration count'].indexOf(s.color.colorBy);
    u.uExposure.value = s.color.exposure;
    u.uBgIntensity.value = s.backdrop.intensity;
    u.uStars.value = s.backdrop.stars;
    void this.setBackdrop(s.backdrop.source);
    if (this.camera.fov !== s.comfort.fov) {
      this.camera.fov = s.comfort.fov;
      this.camera.updateProjectionMatrix();
    }
    this.bloomStrength = s.color.bloom;
    if (this.bloomPass) this.bloomPass.strength = s.color.bloom;
  }

  update(f: FrameState, level: Level, colorOffset: number): void {
    const u = this.uniforms;
    u.uPlayer.value.copy(f.player);
    u.uLocalPerMetre.value = f.localPerMetre;
    u.uTime.value = f.time;
    u.uSteps.value = Math.round(f.steps);
    u.uIter.value = Math.round(f.iterations);
    u.uAOSamples.value = f.aoSamples;
    u.uDetail.value = f.detail;
    u.uMinEps.value = Math.max(2e-8, f.localPerMetre * 0.002);
    u.uShadows.value = f.shadows ? 1 : 0;
    const glowWidth = Math.max(Math.min(f.playerDE * 0.06, 0.03), f.localPerMetre * 0.02);
    u.uGlowWidth.value = glowWidth;
    u.uBound.value = level.bound() + glowWidth * 4;
    u.uFogScale.value = Math.max(f.playerDE, f.localPerMetre) * 50;
    u.uColorShift.value = f.colorShift + colorOffset;
    u.uVignette.value = f.vignette;
    u.uWarn.value = f.warn;
    u.uNearFade.value = f.nearFade;
    u.uViewHeight.value = this.viewHeight();
  }

  render(): void {
    const query = this.beginGpuTimer();
    const xr = this.renderer.xr.isPresenting;
    const low = this.lowResActive();
    this.renderPrepass(low ? this.xrResScale : 1);
    if (low) this.renderLowRes();
    this.quad.material = low ? this.upMaterial : this.material;
    if (!xr && this.bloomStrength > 0 && this.composer) {
      this.composer.render();
    } else {
      if (!xr && this.bloomStrength > 0) void this.loadComposer();
      this.renderer.render(this.scene, this.camera);
      if (this.mirrorXr && xr) this.mirrorToCanvas();
    }
    if (query) (this.renderer.getContext() as WebGL2RenderingContext).endQuery(this.timerExt!.TIME_ELAPSED_EXT);
  }

  setXrResScale(scale: number): void {
    this.xrResScale = Math.min(1, Math.max(0.3, Math.round(scale * 20) / 20));
  }

  debugLowRes = false;

  private lowResActive(): boolean {
    const xr = this.renderer.xr.isPresenting;
    return ((this.pcVr && xr) || (this.debugLowRes && !xr)) && this.xrResScale < 0.999;
  }

  private eyes(): { world: Matrix4; proj: Matrix4; projInv: Matrix4; w: number; h: number }[] {
    if (this.renderer.xr.isPresenting) return this.xrEyes();
    this.rig.updateMatrixWorld(true);
    const size = this.renderer.getDrawingBufferSize(new Vector2());
    const c = this.camera;
    return [{ world: c.matrixWorld, proj: c.projectionMatrix, projInv: c.projectionMatrixInverse, w: size.x, h: size.y }];
  }

  private xrEyes(): { world: Matrix4; proj: Matrix4; projInv: Matrix4; w: number; h: number }[] {
    this.rig.updateMatrixWorld(true);
    return this.renderer.xr.getCamera().cameras.map((c) => {
      const vp = (c as PerspectiveCamera & { viewport: { z: number; w: number } }).viewport;
      return {
        world: new Matrix4().multiplyMatrices(this.rig.matrixWorld, c.matrix),
        proj: c.projectionMatrix,
        projInv: c.projectionMatrixInverse,
        w: vp.z,
        h: vp.w,
      };
    });
  }

  private renderLowRes(): void {
    const r = this.renderer;
    const eyes = this.eyes();
    if (eyes.length === 0 || eyes[0].w < 1) return;
    const lw = Math.max(1, Math.round(eyes[0].w * this.xrResScale));
    const lh = Math.max(1, Math.round(eyes[0].h * this.xrResScale));
    const tw = lw * eyes.length;
    if (!this.lowTarget) {
      this.lowTarget = new WebGLRenderTarget(tw, lh, {
        type: HalfFloatType,
        format: RGBAFormat,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        depthBuffer: false,
        generateMipmaps: false,
      });
    } else if (this.lowTarget.width < tw || this.lowTarget.height < lh) {
      this.lowTarget.setSize(Math.max(tw, this.lowTarget.width), Math.max(lh, this.lowTarget.height));
    }
    this.lowW = lw;
    const up = this.upMaterial.uniforms;
    (up.uLowRes.value as Vector2).set(lw, lh);
    up.uLow.value = this.lowTarget.texture;

    const prevTarget = r.getRenderTarget();
    const prevXr = r.xr.enabled;
    r.xr.enabled = false;
    for (let i = 0; i < eyes.length; i++) {
      const e = eyes[i];
      this.preCam.matrixWorld.copy(e.world);
      this.preCam.matrixWorldInverse.copy(e.world).invert();
      this.preCam.projectionMatrix.copy(e.proj);
      this.preCam.projectionMatrixInverse.copy(e.projInv);
      this.uniforms.uPreOffset.value = i * this.preW;
      this.lowMaterial.uniformsNeedUpdate = true;
      this.lowTarget.viewport.set(i * lw, 0, lw, lh);
      this.lowTarget.scissor.set(i * lw, 0, lw, lh);
      this.lowTarget.scissorTest = true;
      r.setRenderTarget(this.lowTarget);
      r.render(this.lowScene, this.preCam);
    }
    r.xr.enabled = prevXr;
    r.setRenderTarget(prevTarget);
  }

  private gpuSamples: number[] = [];

  private beginGpuTimer(): WebGLQuery | null {
    const ext = this.timerExt;
    if (!ext) return null;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    while (this.timerQueries.length > 0 && gl.getQueryParameter(this.timerQueries[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.timerQueries.shift()!;
      if (!disjoint) {
        this.gpuSamples.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        if (this.gpuSamples.length > 6) this.gpuSamples.shift();
        this.gpuMs = Math.min(...this.gpuSamples);
      }
      gl.deleteQuery(q);
    }
    if (this.timerQueries.length > 4) return null;
    const q = gl.createQuery();
    if (!q) return null;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    this.timerQueries.push(q);
    return q;
  }

  private mirrorToCanvas(): void {
    const r = this.renderer;
    const layer = r.xr.getBaseLayer() as XRWebGLLayer | null;
    const eye = r.xr.getCamera().cameras[0] as unknown as { viewport?: Vector4 } | undefined;
    const vp = eye?.viewport;
    const canvas = r.domElement;
    if (!layer || !('framebuffer' in layer) || !vp || vp.z < 1 || canvas.clientWidth < 1) return;
    const gl = r.getContext() as WebGL2RenderingContext;
    const aspect = canvas.clientWidth / canvas.clientHeight;
    let sw = vp.z;
    let sh = vp.w;
    if (sw / sh > aspect) sw = sh * aspect;
    else sh = sw / aspect;
    const sx = vp.x + (vp.z - sw) / 2;
    const sy = vp.y + (vp.w - sh) / 2;
    r.state.bindFramebuffer(gl.READ_FRAMEBUFFER, layer.framebuffer);
    r.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    r.state.setScissorTest(false);
    gl.blitFramebuffer(sx, sy, sx + sw, sy + sh, 0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.COLOR_BUFFER_BIT, gl.LINEAR);
  }

  setDesktopScale(scale: number): void {
    const pr = Math.min(window.devicePixelRatio, 1.5) * scale;
    if (Math.abs(this.renderer.getPixelRatio() - pr) > 0.01) {
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.resizeComposer();
    }
  }

  private async loadComposer(): Promise<void> {
    if (this.composerLoading) return;
    this.composerLoading = true;
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
      import('three/examples/jsm/postprocessing/EffectComposer.js'),
      import('three/examples/jsm/postprocessing/RenderPass.js'),
      import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
      import('three/examples/jsm/postprocessing/OutputPass.js'),
    ]);
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new Vector2(window.innerWidth, window.innerHeight), this.bloomStrength, 0.7, 0.55);
    composer.addPass(this.bloomPass);
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.resizeComposer();
  }

  private renderPrepass(scale: number): void {
    const u = this.uniforms;
    const r = this.renderer;
    if (!this.preEnabled || !this.preSupported) {
      u.uPreOn.value = 0;
      return;
    }
    const eyes = this.eyes();
    if (eyes.length === 0 || eyes[0].w < 1) {
      u.uPreOn.value = 0;
      return;
    }
    const pw = Math.ceil((eyes[0].w * scale) / PRE_TILE);
    const ph = Math.ceil((eyes[0].h * scale) / PRE_TILE);
    const tw = pw * eyes.length;
    if (!this.preTarget) {
      this.preTarget = new WebGLRenderTarget(tw, ph, {
        type: HalfFloatType,
        format: RGBAFormat,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        depthBuffer: false,
        generateMipmaps: false,
      });
    } else if (this.preTarget.width < tw || this.preTarget.height < ph) {
      this.preTarget.setSize(Math.max(tw, this.preTarget.width), Math.max(ph, this.preTarget.height));
    }
    this.preW = pw;
    (u.uPreRes.value as Vector2).set(pw, ph);

    const prevTarget = r.getRenderTarget();
    const prevXr = r.xr.enabled;
    r.xr.enabled = false;
    u.uPreOn.value = 0;
    u.uPre.value = null;
    for (let i = 0; i < eyes.length; i++) {
      const e = eyes[i];
      this.preCam.matrixWorld.copy(e.world);
      this.preCam.matrixWorldInverse.copy(e.world).invert();
      this.preCam.projectionMatrix.copy(e.proj);
      this.preCam.projectionMatrixInverse.copy(e.projInv);
      this.preTarget.viewport.set(i * pw, 0, pw, ph);
      this.preTarget.scissor.set(i * pw, 0, pw, ph);
      this.preTarget.scissorTest = true;
      r.setRenderTarget(this.preTarget);
      r.render(this.preScene, this.preCam);
    }
    r.xr.enabled = prevXr;
    r.setRenderTarget(prevTarget);
    u.uPre.value = this.preTarget.texture;
    u.uPreOn.value = 1;
  }

  private resizeComposer(): void {
    if (!this.composer) return;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(window.innerWidth, window.innerHeight);
  }

  private viewHeight(): number {
    if (this.renderer.xr.isPresenting) {
      const eye = this.renderer.xr.getCamera().cameras[0] as unknown as { viewport?: { w: number } } | undefined;
      if (eye?.viewport && eye.viewport.w > 0) return eye.viewport.w * (this.lowResActive() ? this.xrResScale : 1);
      const layer = this.renderer.xr.getBaseLayer() as (XRWebGLLayer & { textureHeight?: number }) | null;
      if (layer?.textureHeight) return layer.textureHeight;
      if (layer && 'framebufferHeight' in layer) return layer.framebufferHeight;
    }
    return this.renderer.domElement.height * (this.lowResActive() ? this.xrResScale : 1);
  }

  private resize(): void {
    if (this.renderer.xr.isPresenting) return;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.resizeComposer();
  }

  private bakeProceduralBackdrop(): WebGLRenderTarget {
    const rt = new WebGLRenderTarget(2048, 1024, {
      type: HalfFloatType,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
    });
    rt.texture.wrapS = RepeatWrapping;
    const mat = new ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: bakeFrag,
      uniforms: { uKeyDir: { value: KEY_DIR } },
      depthTest: false,
      depthWrite: false,
    });
    const scene = new Scene();
    const mesh = new Mesh(new PlaneGeometry(2, 2), mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    const r = this.renderer;
    const prevXr = r.xr.enabled;
    r.xr.enabled = false;
    r.setRenderTarget(rt);
    r.render(scene, new OrthographicCamera());
    r.setRenderTarget(null);
    r.xr.enabled = prevXr;
    mat.dispose();
    mesh.geometry.dispose();
    return rt;
  }

  private async setBackdrop(source: string): Promise<void> {
    if (source === this.currentBg) return;
    this.currentBg = source;
    if (source === 'procedural') {
      this.uniforms.uBgTex.value = this.proceduralBg.texture;
      return;
    }
    let tex = this.bgCache.get(source);
    if (!tex) {
      try {
        tex = await this.loadImageBackdrop(source);
        this.bgCache.set(source, tex);
      } catch (e) {
        console.warn('Backdrop failed to load, using procedural:', source, e);
        this.uniforms.uBgTex.value = this.proceduralBg.texture;
        return;
      }
    }
    if (this.currentBg === source) this.uniforms.uBgTex.value = tex;
  }

  private async loadImageBackdrop(path: string): Promise<Texture> {
    const url = import.meta.env.BASE_URL + path;
    let tex: Texture;
    if (/\.hdr$/i.test(path)) {
      tex = await new HDRLoader().setDataType(HalfFloatType).loadAsync(url);
    } else if (/\.exr$/i.test(path)) {
      const { EXRLoader } = await import('three/examples/jsm/loaders/EXRLoader.js');
      tex = await new EXRLoader().setDataType(HalfFloatType).loadAsync(url);
    } else {
      tex = await new TextureLoader().loadAsync(url);
      tex.colorSpace = SRGBColorSpace;
    }
    tex.generateMipmaps = true;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.magFilter = LinearFilter;
    tex.wrapS = RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
  }
}
