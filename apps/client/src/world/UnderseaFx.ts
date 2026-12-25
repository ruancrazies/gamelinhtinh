/**
 * What water looks like from inside: the surface seen from below with Snell's window, shafts of sunlight, drifting
 * specks, bubble vents, the ocean currents, the Pearls of Breath and the air dome over the Sea Palace.
 * Light loss, haze and caustics on everything else live in `SceneMaterialPatcher`; places come from `@shared/undersea`.
 */
import * as THREE from 'three';
import { AIR_DOME, BREATH_PEARLS, BUBBLE_VENTS, OCEAN_CURRENTS, SEA_PALACE, VENT_HEIGHT } from '@shared/undersea';
import type { QualityTier } from '../core/QualityManager';
import { AERIAL_PERSPECTIVE_GLSL, type SharedAerialUniforms } from '../render/SceneMaterialPatcher';
import type { WaterSystem } from './WaterSystem';

/** Everything around the trench is hidden beyond this distance from the palace (m). */
const TRENCH_VIEW = 1500;

const POINT_FRAGMENT = (body: string): string => /* glsl */ `
  uniform vec3 uTint;
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = dot(q, q);
    if (r > 1.0) discard;
    float a = 0.0;
    ${body}
    gl_FragColor = vec4(uTint, a * vAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const hash = (n: number): number => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

export class UnderseaFx {
  readonly group = new THREE.Group();
  private readonly trench = new THREE.Group();
  private readonly ceiling: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly rays: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly specks: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly breath: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly time = { value: 0 };
  /** Pixels per metre at 1 m distance. */
  private readonly pointScale = { value: 600 };
  private readonly tint = { value: new THREE.Color(0.5, 0.75, 0.85) };
  private readonly domeUniforms;
  private readonly pearls: THREE.Group[] = [];
  private readonly origin: THREE.BufferAttribute;
  private nextBubble = 0;
  private bubbleTimer = 0;
  private raysOn = true;

  constructor(private readonly aerial: SharedAerialUniforms, water: WaterSystem) {
    this.group.name = 'Undersea';
    this.trench.name = 'UnderseaTrench';

    // ---- the surface from below
    const disc = new THREE.RingGeometry(0.01, 1, 72, 14);
    disc.rotateX(-Math.PI / 2);
    const p = disc.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      // rings close together above the camera
      const r = Math.hypot(p.getX(i), p.getZ(i));
      p.setX(i, p.getX(i) * r * 700);
      p.setZ(i, p.getZ(i) * r * 700);
    }
    this.ceiling = new THREE.Mesh(
      disc,
      new THREE.ShaderMaterial({
        name: 'SeaCeiling',
        side: THREE.DoubleSide,
        uniforms: water.uniforms,
        defines: { CUBEUV_TEXEL_WIDTH: 0.001, CUBEUV_TEXEL_HEIGHT: 0.001, CUBEUV_MAX_MIP: '4.0' },
        vertexShader: /* glsl */ `
          varying vec3 vWorldPos;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }`,
        fragmentShader: /* glsl */ `
          #define ENVMAP_TYPE_CUBE_UV
          uniform float uTime;
          uniform vec3 uSunDir;
          uniform vec3 uSunLight;
          uniform sampler2D uEnvMap;
          uniform float uEnvIntensity;
          uniform sampler2D uRipple;
          varying vec3 vWorldPos;
          ${AERIAL_PERSPECTIVE_GLSL}
          #include <common>
          #include <cube_uv_reflection_fragment>
          void main() {
            vec3 toFrag = vWorldPos - cameraPosition;
            float dist = length(toFrag);
            vec3 dir = toFrag / dist;
            vec2 q = vWorldPos.xz;
            float calm = 1.0 / (1.0 + dist * 0.012);
            vec2 slope = (texture2D(uRipple, q * 0.021 + uTime * vec2(0.010, 0.006)).rg - 0.5) * 0.34;
            slope += (texture2D(uRipple, q * 0.067 - uTime * vec2(0.013, -0.017)).rg - 0.5) * 0.30 * calm;
            slope += (texture2D(uRipple, q * 0.23 + uTime * vec2(-0.03, 0.04)).rg - 0.5) * 0.16 * calm;
            vec3 N = normalize(vec3(slope.x, -1.0, slope.y)); // towards the water
            float cosI = max(-dot(dir, N), 0.0);
            vec3 inside = seaScatter(reflect(dir, N)) * 1.15; // total reflection shows the deep
            vec3 T = refract(dir, N, 1.333);
            vec3 col = inside;
            if (dot(T, T) > 0.0) {
              float cosT = max(-dot(T, N), 0.0);
              float F = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
              // the environment light is turned down at depth, the sky above is not
              vec3 sky = textureCubeUV(uEnvMap, normalize(vec3(T.x, max(T.y, 0.02), T.z)), 0.06).rgb;
              float s = max(dot(T, uSunDir), 0.0);
              sky += uSunLight * (pow(s, 900.0) * 14.0 + pow(s, 40.0) * 0.5 + pow(s, 7.0) * 0.08) * step(0.0, uSunDir.y);
              col = mix(sky, inside, F);
            }
            gl_FragColor = vec4(applyAerialPerspective(col, vWorldPos, cameraPosition), 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.ceiling.frustumCulled = false;
    this.ceiling.visible = false;
    this.ceiling.renderOrder = 3; // after every other solid thing: most of it is hidden
    water.envReaders.push(this.ceiling.material);

    // ---- shafts of light: a grid of cells fixed in the world, wandering along with the camera
    const GRID = 7;
    const quad = new THREE.PlaneGeometry(1, 1, 1, 12);
    quad.translate(0, -0.5, 0);
    this.rays = new THREE.InstancedMesh(
      quad,
      new THREE.ShaderMaterial({
        name: 'SeaRays',
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { ...aerial, uTime: this.time },
        vertexShader: /* glsl */ `
          uniform float uTime;
          uniform vec4 uSea;
          uniform vec3 uAerialSunDir;
          varying vec2 vUv;
          varying float vFade;
          float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          void main() {
            const float CELL = 8.5;
            vec2 id = vec2(mod(float(gl_InstanceID), ${GRID}.0), floor(float(gl_InstanceID) / ${GRID}.0)) - ${(GRID - 1) / 2}.0;
            vec3 axis = normalize(vec3(-uAerialSunDir.x * 0.62, -1.0, -uAerialSunDir.z * 0.62));
            float deep = uSea.x - cameraPosition.y;
            vec2 centre = cameraPosition.xz - axis.xz / -axis.y * deep; // where the light around the camera came in
            vec2 cell = floor(centre / CELL) + id;
            float a = h1(cell);
            float b = h1(cell + 17.3);
            vec3 top = vec3((cell.x + a) * CELL, uSea.x - 0.2, (cell.y + b) * CELL);
            top.xz += vec2(sin(uTime * 0.13 + a * 6.3), cos(uTime * 0.11 + b * 6.3)) * 1.6;
            float len = 46.0;
            vec3 at = top + axis * (-position.y) * len;
            vec3 toCam = cameraPosition - at;
            vec3 side = normalize(cross(axis, toCam));
            float width = mix(0.5, 2.4, a * b) * (1.0 - position.y * 0.9);
            at += side * position.x * width;
            float d = length(toCam);
            float flicker = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (0.35 + 0.4 * b) + a * 40.0), 2.0);
            vFade = flicker * smoothstep(2.0, 9.0, d) * (1.0 - smoothstep(18.0, 30.0, length(toCam.xz))) * exp((position.y * len) * 0.055);
            vUv = vec2(position.x * 2.0, -position.y);
            gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec4 uSea;
          varying vec2 vUv;
          varying float vFade;
          void main() {
            float edge = 1.0 - vUv.x * vUv.x;
            float a = edge * edge * vFade * smoothstep(0.0, 0.06, vUv.y) * uSea.w;
            gl_FragColor = vec4(vec3(0.30, 0.62, 0.66) * a * 0.17, 1.0);
          }`,
      }),
      GRID * GRID,
    );
    this.rays.frustumCulled = false;
    this.rays.visible = false;
    this.rays.renderOrder = 5;

    // ---- marine snow
    this.specks = this.points(
      1100,
      (i) => [hash(i) * 36, hash(i + 0.31) * 36, hash(i + 0.77) * 36],
      /* glsl */ `
        vec3 drift = vec3(uTime * 0.16, -uTime * 0.11, uTime * 0.09) + 0.35 * vec3(sin(uTime * 0.4 + position.y), sin(uTime * 0.3 + position.x), cos(uTime * 0.37 + position.z));
        vec3 at = mod(position + drift - cameraPosition, 36.0) - 18.0;
        float d = length(at);
        at += cameraPosition;
        size = 0.028 + 0.03 * fract(position.x * 7.3);
        alpha = 0.55 * smoothstep(17.0, 9.0, d) * smoothstep(0.5, 2.0, d);
        vec3 k = (at - uSeaDome.xyz) / vec3(max(uSeaDome.w, 1.0), uSeaDomeH, max(uSeaDome.w, 1.0));
        if (at.y > uSea.x || (uSeaDome.w > 0.0 && dot(k, k) < 1.0)) alpha = 0.0;`,
      'a = 1.0 - smoothstep(0.1, 1.0, r);',
    );

    // ---- bubbles out of the player's mouth
    this.breath = this.points(
      48,
      () => [0, -1e4, 0],
      /* glsl */ `
        float age = uTime - aSeed.x;
        vec3 at = position + vec3(sin(age * 5.0 + aSeed.y * 40.0) * 0.07 * age, age * (1.1 + aSeed.y * 0.5), cos(age * 4.3 + aSeed.y * 23.0) * 0.07 * age);
        size = 0.035 + 0.05 * aSeed.y;
        alpha = step(0.0, age) * (1.0 - smoothstep(2.6, 3.6, age)) * step(at.y, uSea.x);`,
      'a = 0.18 + 0.75 * smoothstep(0.45, 0.95, r) + 0.9 * smoothstep(0.12, 0.0, dot(q - vec2(-0.35), q - vec2(-0.35)));',
    );
    this.origin = this.breath.geometry.attributes.position as THREE.BufferAttribute;

    // ---- the trench
    const PER_VENT = 90;
    this.trench.add(
      this.points(
        BUBBLE_VENTS.length * PER_VENT,
        (i) => {
          const v = BUBBLE_VENTS[Math.floor(i / PER_VENT)];
          return [v.x, v.y, v.z];
        },
        /* glsl */ `
          float speed = 1.7 + aSeed.y * 1.5;
          float h = mod(uTime * speed + aSeed.x * 97.0, ${VENT_HEIGHT.toFixed(1)});
          float spread = 0.35 + h * 0.075;
          float ang = aSeed.x * 37.0 + uTime * (0.4 + aSeed.y);
          vec3 at = position + vec3(cos(ang) * spread * (0.3 + aSeed.y), h, sin(ang) * spread * (0.3 + aSeed.x));
          size = (0.05 + 0.13 * aSeed.y * aSeed.y) * (0.7 + h * 0.02);
          alpha = smoothstep(0.0, 1.0, h) * (1.0 - smoothstep(${(VENT_HEIGHT * 0.75).toFixed(1)}, ${VENT_HEIGHT.toFixed(1)}, h)) * exp(-distance(at, cameraPosition) * 0.016);`,
        'a = 0.16 + 0.75 * smoothstep(0.45, 0.95, r) + 0.9 * smoothstep(0.12, 0.0, dot(q - vec2(-0.35), q - vec2(-0.35)));',
      ),
      this.streams(),
    );
    this.domeUniforms = { ...aerial, uTime: this.time };
    this.trench.add(this.dome());
    for (const at of BREATH_PEARLS) this.trench.add(this.pearl(at.x, at.y, at.z));
    this.group.add(this.ceiling, this.rays, this.specks, this.breath, this.trench);
  }

  private points(n: number, at: (i: number) => [number, number, number], vertex: string, fragment: string): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, i) => at(i)).flat(), 3));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, i) => [hash(i * 1.37 + 0.5), hash(i * 2.11 + 9)]).flat(), 2));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...this.aerial, uTime: this.time, uPointScale: this.pointScale, uTint: this.tint },
      vertexShader: /* glsl */ `
        attribute vec2 aSeed;
        uniform float uTime;
        uniform float uPointScale;
        uniform vec4 uSea;
        uniform vec4 uSeaDome;
        uniform float uSeaDomeH;
        varying float vAlpha;
        void main() {
          float size = 0.05;
          float alpha = 1.0;
          ${vertex}
          vec4 mv = viewMatrix * vec4(at, 1.0);
          float px = size * uPointScale / max(0.1, -mv.z);
          // too small to draw: thinner instead of flickering
          vAlpha = alpha * min(1.0, px / 1.6);
          gl_PointSize = clamp(px, 1.6, 90.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: POINT_FRAGMENT(fragment),
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    return pts;
  }

  /** Thin ribbons of light running along the currents. */
  private streams(): THREE.Mesh {
    const pos: number[] = [];
    const tan: number[] = [];
    const info: number[] = [];
    const index: number[] = [];
    let seed = 0;
    for (const c of OCEAN_CURRENTS) {
      const curve = new THREE.CatmullRomCurve3(c.points.map((q) => new THREE.Vector3(q.x, q.y, q.z)), false, 'centripetal');
      const len = curve.getLength();
      const steps = Math.round(len / 5);
      const frames = curve.computeFrenetFrames(steps, false);
      const line = Array.from({ length: steps + 1 }, (_, i) => curve.getPointAt(i / steps));
      for (let k = 0; k < 16; k++) {
        const a = hash(++seed) * Math.PI * 2;
        const r = c.radius * (0.25 + 0.65 * Math.sqrt(hash(seed + 0.4)));
        for (let i = 0; i <= steps; i++) {
          const turn = a + i * 0.03;
          const q = line[i].clone().addScaledVector(frames.normals[i], Math.cos(turn) * r).addScaledVector(frames.binormals[i], Math.sin(turn) * r);
          const t = frames.tangents[i];
          for (const side of [-1, 1]) {
            pos.push(q.x, q.y, q.z);
            tan.push(t.x, t.y, t.z);
            info.push(side, (i / steps) * len, hash(seed + 0.9));
          }
          if (i === steps) continue;
          const v = pos.length / 3 - 2;
          index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aTangent', new THREE.Float32BufferAttribute(tan, 3));
    geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
    geo.setIndex(index);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        name: 'SeaCurrents',
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: this.time },
        vertexShader: /* glsl */ `
          attribute vec3 aTangent;
          attribute vec3 aInfo;
          uniform float uTime;
          varying vec3 vInfo;
          varying float vDist;
          void main() {
            vec3 at = position + 0.5 * vec3(sin(aInfo.y * 0.05 + uTime + aInfo.z * 9.0), cos(aInfo.y * 0.043 + uTime * 0.8 + aInfo.z * 5.0), 0.0);
            vec3 toCam = cameraPosition - at;
            vDist = length(toCam);
            at += normalize(cross(aTangent, toCam)) * aInfo.x * (0.035 + vDist * 0.0012);
            vInfo = aInfo;
            gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          varying vec3 vInfo;
          varying float vDist;
          void main() {
            float run = fract(vInfo.y / 46.0 - uTime * 0.36 + vInfo.z * 7.0);
            float a = smoothstep(0.55, 0.97, run) * (1.0 - smoothstep(0.97, 1.0, run)) * (1.0 - abs(vInfo.x));
            gl_FragColor = vec4(vec3(0.35, 0.85, 1.0) * a * 0.85 * exp(-vDist * 0.013) * smoothstep(0.6, 3.0, vDist), 1.0);
          }`,
      }),
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    return mesh;
  }

  /** The skin of the air dome: bright where seen edge-on, slow swirls of colour, a line of foam at the foot. */
  private dome(): THREE.Mesh {
    const geo = new THREE.SphereGeometry(1, 72, 28, 0, Math.PI * 2, 0, Math.PI / 2);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        name: 'SeaDome',
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: this.domeUniforms,
        vertexShader: /* glsl */ `
          uniform float uTime;
          varying vec3 vWorldPos;
          varying vec3 vN;
          varying vec3 vP;
          void main() {
            vP = position;
            float wave = sin(position.x * 9.0 + uTime * 0.7) * sin(position.z * 8.0 - uTime * 0.6) * 0.004 * position.y;
            vec4 wp = modelMatrix * vec4(position * (1.0 + wave), 1.0);
            vWorldPos = wp.xyz;
            vN = normalize(position / vec3(${AIR_DOME.r.toFixed(1)}, ${AIR_DOME.h.toFixed(1)}, ${AIR_DOME.r.toFixed(1)}));
            gl_Position = projectionMatrix * viewMatrix * wp;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          varying vec3 vWorldPos;
          varying vec3 vN;
          varying vec3 vP;
          ${AERIAL_PERSPECTIVE_GLSL}
          void main() {
            vec3 toFrag = vWorldPos - cameraPosition;
            float dist = length(toFrag);
            vec3 V = toFrag / dist;
            float rim = pow(1.0 - abs(dot(normalize(vN), V)), 2.6);
            vec3 q = vP * 5.0;
            q += 0.6 * sin(q.yzx * 1.3 + uTime * 0.12);
            float film = sin(q.x + q.y * 1.7 + sin(q.z * 1.2 + uTime * 0.17) * 2.0);
            vec3 hue = 0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + film * 2.2 + vP.y * 3.0);
            vec3 col = mix(vec3(0.16, 0.62, 0.82), hue, 0.38) * (0.035 + rim * 0.85);
            float net = seaCaustics(vP.xz * 16.0 + vP.y * 5.0, uTime * 0.6);
            col += vec3(0.25, 0.7, 0.85) * net * 0.05 * (0.3 + vP.y);
            col += vec3(0.6, 0.9, 1.0) * smoothstep(0.035, 0.0, vP.y) * 0.5;
            float through = dist - domeAirLength(cameraPosition, V, dist);
            gl_FragColor = vec4(col * exp(-through * uAerialUnderwaterDensity * vec3(3.0, 0.9, 0.7)), 1.0);
          }`,
      }),
    );
    mesh.position.set(SEA_PALACE.x, SEA_PALACE.seabed, SEA_PALACE.z);
    mesh.scale.set(AIR_DOME.r, AIR_DOME.h, AIR_DOME.r);
    mesh.renderOrder = 7;
    return mesh;
  }

  private pearl(x: number, y: number, z: number): THREE.Group {
    const g = new THREE.Group();
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(1.1, 32, 20),
      new THREE.MeshStandardMaterial({ color: 0xf4efe8, roughness: 0.12, metalness: 0.15, emissive: 0x9fe8ff, emissiveIntensity: 1.1 }),
    );
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: 0x86e4ff, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, alphaTest: 0.004 }));
    halo.scale.setScalar(11);
    const shell = new THREE.MeshStandardMaterial({ color: 0xe9b9ae, roughness: 0.45, side: THREE.DoubleSide, emissive: 0x3a1a18 });
    // an open clam holds it
    for (const lid of [0, 1]) {
      const geo = new THREE.SphereGeometry(2.1, 36, 8, 0, Math.PI * 2, 0, Math.PI * 0.42);
      const q = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < q.count; i++) {
        const a = Math.atan2(q.getZ(i), q.getX(i));
        const k = 1 + 0.07 * Math.cos(a * 13) * (Math.hypot(q.getX(i), q.getZ(i)) / 2.1);
        q.setXYZ(i, q.getX(i) * k, -q.getY(i) * 0.62 + 1.1, q.getZ(i) * k);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, shell);
      m.position.set(0, -1.05, lid ? -1.75 : 0);
      if (lid) m.rotation.x = Math.PI - 1.15;
      g.add(m);
    }
    ball.userData.y = 0.15;
    g.add(ball, halo);
    g.position.set(x, y, z);
    this.pearls.push(g);
    return g;
  }

  setQuality(tier: QualityTier): void {
    this.raysOn = tier !== 'low';
    this.specks.geometry.setDrawRange(0, tier === 'low' ? 300 : tier === 'medium' ? 700 : 1100);
  }

  /** `mouth`: where the player breathes out under water, null when they do not. */
  update(dt: number, elapsed: number, camera: THREE.PerspectiveCamera, underwater: boolean, waterLevel: number, viewHeight: number, mouth: THREE.Vector3 | null): void {
    this.time.value = elapsed;
    this.pointScale.value = viewHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const { x, y, z } = camera.position;
    const depth = waterLevel - y;
    const day = this.aerial.uSea.value.w;
    this.tint.value.setRGB(0.46, 0.72, 0.8).multiplyScalar(0.25 + 0.75 * day * Math.exp(-Math.max(0, depth) * 0.012));

    this.ceiling.visible = underwater;
    this.ceiling.position.set(x, waterLevel, z);
    this.rays.visible = underwater && this.raysOn && depth < 52 && depth > 0.4 && day > 0.25 && this.aerial.uAerialSunDir.value.y > 0.05;
    this.specks.visible = underwater;
    // from above the water hides it all but the pearl of the coral city
    this.trench.visible = y < 30 && Math.hypot(x - SEA_PALACE.x, z - SEA_PALACE.z) < TRENCH_VIEW;
    for (const [i, g] of this.pearls.entries()) {
      const ball = g.children[2];
      ball.position.y = (ball.userData.y as number) + 0.12 * Math.sin(elapsed * 1.1 + i);
      g.children[3].position.y = ball.position.y;
      (g.children[3] as THREE.Sprite).material.opacity = 0.5 + 0.14 * Math.sin(elapsed * 1.7 + i);
    }

    this.breath.visible = underwater;
    if (!mouth) return;
    this.bubbleTimer -= dt;
    if (this.bubbleTimer > 0) return;
    // a breath every few seconds, in little bursts
    this.bubbleTimer = hash(this.nextBubble * 0.71) < 0.82 ? 0.09 : 1.9;
    const seeds = this.breath.geometry.attributes.aSeed as THREE.BufferAttribute;
    const i = this.nextBubble++ % this.origin.count;
    this.origin.setXYZ(i, mouth.x, mouth.y, mouth.z);
    seeds.setX(i, elapsed);
    this.origin.needsUpdate = seeds.needsUpdate = true;
  }
}

let halo: THREE.CanvasTexture | null = null;
function haloTexture(): THREE.CanvasTexture {
  if (halo) return halo;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  f.addColorStop(0, 'rgba(255,255,255,0.9)');
  f.addColorStop(0.25, 'rgba(255,255,255,0.35)');
  f.addColorStop(0.6, 'rgba(255,255,255,0.07)');
  f.addColorStop(0.96, 'rgba(255,255,255,0)');
  g.fillStyle = f;
  g.fillRect(0, 0, 128, 128);
  return (halo = new THREE.CanvasTexture(c));
}
