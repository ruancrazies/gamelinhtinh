/**
 * Phase 5 water surface GLSL, shared by near chunk water and the far ocean.
 *
 * With `WATER_SCENE` (Medium / High) the surface is opaque and composites itself: refracted scene colour seen through
 * Beer-Lambert absorption over the REAL water thickness, body scattering, sky + screen-space reflection, shore foam.
 * `WATER_FAR` (ocean beyond 2.3 km) is opaque too but reads nothing: bed and depth come from the vertices, reflection from the
 * sky only, so the scene copy is not needed for a strip of sea on the horizon. Near water fades its screen-space reflection and
 * refraction out before that distance, which keeps the hand-over invisible.
 * Without either (Low, no scene copy) the vertex depth `aDepth` drives the same absorption and alpha blending shows the bed.
 *
 * Waves: one list of directional deep-water waves gives both the small vertex displacement and the normals; every band is
 * removed once its wavelength falls under the pixel footprint. Rivers advect a tiling ripple map along `aWater.xy`.
 */
import { AERIAL_PERSPECTIVE_GLSL } from '../render/SceneMaterialPatcher';

/** direction (deg), wavelength (m), slope amplitude (k * A). The first `GEOMETRY_WAVES` also move vertices. */
const WAVES: ReadonlyArray<readonly [number, number, number]> = [
  [24, 37, 0.0085], [-18, 23, 0.0095], [61, 15.5, 0.0085],
  [8, 9.7, 0.026], [-43, 6.1, 0.028], [37, 3.9, 0.030], [-71, 2.6, 0.030], [84, 1.7, 0.028],
];
const GEOMETRY_WAVES = 3;

const f = (v: number) => v.toFixed(6);

/** Accumulates slope (dy/dx, dy/dz) of waves [from, to); `fp` = pixel footprint in metres. */
function waveSlopeGlsl(from: number, to: number): string {
  return WAVES.slice(from, to).map(([deg, len, slope]) => {
    const a = (deg * Math.PI) / 180;
    const k = (2 * Math.PI) / len;
    const w = Math.sqrt(9.81 * k);
    return `s += vec2(${f(Math.cos(a))}, ${f(Math.sin(a))}) * (${f(slope)} * cos(dot(p, vec2(${f(Math.cos(a) * k)}, ${f(Math.sin(a) * k)})) - t * ${f(w)}) * (1.0 - smoothstep(0.18, 0.60, fp * ${f(1 / len)})));`;
  }).join('\n    ');
}

function waveHeightGlsl(): string {
  return WAVES.slice(0, GEOMETRY_WAVES).map(([deg, len, slope]) => {
    const a = (deg * Math.PI) / 180;
    const k = (2 * Math.PI) / len;
    return `h += ${f(slope / k)} * sin(dot(p, vec2(${f(Math.cos(a) * k)}, ${f(Math.sin(a) * k)})) - t * ${f(Math.sqrt(9.81 * k))});`;
  }).join('\n    ');
}

export const WATER_VERTEX = /* glsl */ `
  attribute float aDepth;
  attribute vec4 aWater; // xy = flow (m/s), z = turbidity, w = lava
  uniform float uTime;
  varying vec3 vWorldPos;
  varying float vDepth;
  varying vec4 vWater;
  varying float vOpen;

  float waveHeight(vec2 p, float t) {
    float h = 0.0;
    ${waveHeightGlsl()}
    return h;
  }

  void main() {
    vDepth = aDepth;
    vWater = aWater;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    // Open water: deep enough and not a river. Swell dies out on the shore and with distance (chunk LOD seams stay closed)
    vOpen = smoothstep(0.6, 7.0, aDepth) * (1.0 - smoothstep(0.05, 0.6, length(aWater.xy))) * (1.0 - aWater.w);
    float near = 1.0 - smoothstep(140.0, 420.0, distance(cameraPosition.xz, wp.xz));
    wp.y += waveHeight(wp.xz, uTime) * vOpen * near;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const WATER_FRAGMENT = /* glsl */ `
  #define ENVMAP_TYPE_CUBE_UV
  precision highp sampler2D;
  uniform float uTime;
  uniform vec3 uSunDir;
  /** Direct sun: colour x intensity. */
  uniform vec3 uSunLight;
  uniform sampler2D uEnvMap;
  uniform float uEnvIntensity;
  uniform sampler2D uRipple; // rg = slope, b = height, a = foam breakup
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec3 vWorldPos;
  varying float vDepth;
  varying vec4 vWater;
  varying float vOpen;

  #ifdef WATER_SCENE
    uniform sampler2D tSceneColor;
    uniform sampler2D tSceneDepth;
    uniform vec2 uSceneTexel;
    uniform vec2 uCamRange;
    uniform vec2 uProjScale; // half the projection's x, y focal terms: view-space offset / z -> uv
    uniform mat4 uViewProj;
    uniform mat4 uInvViewProj;
  #endif

  ${AERIAL_PERSPECTIVE_GLSL}
  #include <common>
  #include <cube_uv_reflection_fragment>

  vec2 waveSlope(vec2 p, float t, float fp) {
    vec2 s = vec2(0.0);
    ${waveSlopeGlsl(0, GEOMETRY_WAVES)}
    #ifndef WATER_FAR // the short waves never resolve out there
    ${waveSlopeGlsl(GEOMETRY_WAVES, WAVES.length)}
    #endif
    return s;
  }

  #ifdef WATER_SCENE
    // Explicit LOD everywhere: an implicit-derivative fetch inside a loop or branch makes D3D run every iteration
    float sceneZ(vec2 uv) {
      float z = textureLod(tSceneDepth, uv, 0.0).r * 2.0 - 1.0;
      return (2.0 * uCamRange.x * uCamRange.y) / (uCamRange.y + uCamRange.x - z * (uCamRange.y - uCamRange.x));
    }
    vec3 scenePos(vec2 uv) {
      vec4 q = uInvViewProj * vec4(vec3(uv, textureLod(tSceneDepth, uv, 0.0).r) * 2.0 - 1.0, 1.0);
      return q.xyz / q.w;
    }
    float ign(vec2 px) { return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715)))); }

    /** Screen-space reflection: rgb = reflected scene colour, a = confidence. */
    vec4 traceScene(vec3 origin, vec3 dir, float jitter) {
      float t = 0.0;
      float stepLen = 1.2 + distance(origin, cameraPosition) * 0.02;
      vec2 uv = vec2(0.0);
      float hit = 0.0;
      float lo = 0.0;
      float hi = 0.0;
      for (int i = 0; i < SSR_STEPS; i++) {
        float nt = t + stepLen * (0.85 + 0.15 * jitter);
        vec4 c = uViewProj * vec4(origin + dir * nt, 1.0);
        if (c.w < uCamRange.x) break;
        uv = c.xy / c.w * 0.5 + 0.5;
        if (uv.y > 1.0 || uv.y < 0.0) break;
        uv.x = clamp(uv.x, 0.003, 0.997); // past the side borders the edge column stands in for what is off screen
        float gap = c.w - sceneZ(uv);
        // Behind the depth buffer, but not further than this step could explain (avoids smearing foreground objects)
        if (gap > 0.0 && gap < stepLen * 2.6 + c.w * 0.04) { hit = 1.0; lo = t; hi = nt; break; }
        t = nt;
        stepLen *= SSR_GROWTH;
      }
      if (hit < 0.5) {
        // Far scenery: at infinity the reflected direction itself is the screen position
        vec4 c = uViewProj * vec4(origin + dir * 6000.0, 1.0);
        if (c.w <= 0.0) return vec4(0.0);
        uv = c.xy / c.w * 0.5 + 0.5;
        if (uv.y > 1.0 || uv.y < 0.0) return vec4(0.0);
        uv.x = clamp(uv.x, 0.003, 0.997);
        float z = sceneZ(uv);
        if (z > uCamRange.y * 0.9 || z < distance(origin, cameraPosition) + t * 0.8) return vec4(0.0);
        hit = smoothstep(250.0, 700.0, z);
      } else {
        for (int i = 0; i < 4; i++) {
          float m = (lo + hi) * 0.5;
          vec4 c = uViewProj * vec4(origin + dir * m, 1.0);
          uv = c.xy / c.w * 0.5 + 0.5;
          uv.x = clamp(uv.x, 0.003, 0.997);
          if (c.w > sceneZ(uv)) hi = m; else lo = m;
        }
      }
      return vec4(textureLod(tSceneColor, uv, 0.0).rgb, hit * smoothstep(0.0, 0.10, 1.0 - uv.y));
    }
  #endif

  vec4 rippleFlow(vec2 p, vec2 flow, float scale) {
    // Two phases of the ripple map carried downstream, cross-faded so neither is ever seen resetting
    float ph = uTime * 0.28 + texture2D(uRipple, p * 0.011).b * 0.6;
    float a = fract(ph);
    float b = fract(ph + 0.5);
    vec4 ra = texture2D(uRipple, (p - flow * (a - 0.5) / 0.28) * scale);
    vec4 rb = texture2D(uRipple, (p - flow * (b - 0.5) / 0.28) * scale + 0.37);
    return mix(ra, rb, abs(1.0 - 2.0 * a));
  }

  void main() {
    vec3 toCam = cameraPosition - vWorldPos;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    vec2 p = vWorldPos.xz;
    float fp = max(length(dFdx(p)), length(dFdy(p)));
    float speed = length(vWater.xy);
    float river = smoothstep(0.05, 0.5, speed);
    float turbid = vWater.z;

    // ---- Surface normal
    float calm = mix(0.42, 1.0, vOpen);
    // Warped coordinates and slow gust patches keep the wave sum from reading as a regular lattice from above
    vec4 gust = texture2D(uRipple, p * 0.0031 + uTime * 0.0006);
    vec2 wp = p + (gust.rg - 0.5) * 26.0;
    vec2 slope = waveSlope(wp, uTime, fp) * calm * (0.45 + 1.1 * gust.b) * (1.0 - river * 0.75);
    #ifdef WATER_FAR
      vec4 r1 = vec4(0.5);
      vec4 r2 = vec4(0.5);
    #else
    float fine = 1.0 - smoothstep(0.05, 0.55, fp);
    vec4 r1 = rippleFlow(p, vWater.xy, 0.145);
    vec4 r2 = texture2D(uRipple, p * 0.047 + vec2(uTime * 0.013, -uTime * 0.009));
    slope += (r1.rg * 2.0 - 1.0) * fine * mix(0.085, 0.17, river * clamp(speed * 0.4, 0.2, 1.0));
    vec2 micro = texture2D(uRipple, p * 0.63 + vec2(-uTime * 0.05, uTime * 0.037)).rg;
    slope += (micro * 2.0 - 1.0) * (1.0 - smoothstep(0.012, 0.10, fp)) * 0.055;
    slope += (r2.rg * 2.0 - 1.0) * (1.0 - smoothstep(0.3, 2.2, fp)) * 0.045;
    #endif
    vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

    vec3 skyDiffuse = textureCubeUV(uEnvMap, vec3(0.0, 1.0, 0.0), 1.0).rgb * uEnvIntensity;
    vec3 incoming = skyDiffuse + uSunLight * max(uSunDir.y, 0.0) * 0.318;
    vec3 farBed = vec3(0.30, 0.27, 0.20) * incoming;

    // ---- What lies below
    vec3 absorb = mix(vec3(0.27, 0.052, 0.034), vec3(0.95, 0.62, 1.15), turbid);
    vec3 bed = farBed;
    float bedDepth = vDepth; // vertical water depth straight below this pixel's bed hit
    float path = vDepth / max(0.12, V.y);
    float shoreDepth = vDepth;
    float coarse = smoothstep(500.0, 1500.0, dist); // depth buffer precision runs out: trust the vertex depth
    #ifdef WATER_SCENE
      vec2 suv = gl_FragCoord.xy * uSceneTexel;
      float waterZ = 1.0 / gl_FragCoord.w;
      vec3 bed0 = scenePos(suv);
      float straight = max(0.0, sceneZ(suv) - waterZ);
      shoreDepth = mix(max(0.0, vWorldPos.y - bed0.y), vDepth, coarse);
      // Bend the view ray by the surface slope; reject samples that land on something in front of the water
      vec2 bend = (viewMatrix * vec4(N.x, 0.0, N.z, 0.0)).xy * uProjScale * min(straight, 4.0) * 0.36 / waterZ;
      vec2 ruv = clamp(suv + bend, uSceneTexel, 1.0 - uSceneTexel);
      if (sceneZ(ruv) < waterZ + 0.02) ruv = suv;
      vec3 bedPos = scenePos(ruv);
      bed = textureLod(tSceneColor, ruv, 0.0).rgb;
      bedDepth = mix(max(0.0, vWorldPos.y - bedPos.y), vDepth, coarse);
      path = mix(min(distance(bedPos, vWorldPos), 400.0), path, coarse);
      bed = mix(bed, farBed, coarse);

      // Sunlight focused by the ripples onto shallow beds (surface curvature pattern, strongest near 1 m)
      float shallow = smoothstep(0.08, 0.7, bedDepth) * exp(-bedDepth * 0.42) * (1.0 - turbid) * (1.0 - smoothstep(30.0, 110.0, dist));
      if (shallow > 0.02) {
        vec2 q = bedPos.xz + uSunDir.xz * bedDepth * 0.6;
        float c1 = texture2D(uRipple, q * 0.17 + vec2(uTime * 0.021, uTime * 0.013)).b;
        float c2 = texture2D(uRipple, q * 0.21 - vec2(uTime * 0.017, -uTime * 0.019) + 0.31).b;
        float web = 1.0 - abs(c1 + c2 - 1.0) * 5.0;
        bed *= 1.0 + shallow * (max(0.0, web) * 1.15 - 0.22) * clamp(uSunDir.y * 2.0, 0.0, 1.0);
      }
    #endif
    // Light loses colour on the way down to the bed and again on the way back to the eye
    vec3 T = exp(-absorb * (path + bedDepth * 0.7));

    // ---- Light scattered back by the water body itself
    vec3 body = mix(vec3(0.0075, 0.066, 0.118), vec3(0.040, 0.052, 0.020), turbid) * incoming;

    // ---- Reflection: sky from the baked environment, scenery from the screen
    float NdV = max(dot(N, V), 0.0);
    float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
    // Unresolved waves tilt towards the viewer at grazing angles: a distant sea never becomes a perfect mirror
    F = mix(F, min(F, 0.62), smoothstep(60.0, 1200.0, dist) * mix(0.4, 1.0, vOpen));
    vec3 R = reflect(-V, N);
    R.y = max(abs(R.y), 0.015);
    R = normalize(R);
    float rough = clamp(0.05 + fp * 0.04, 0.05, 0.28);
    vec3 refl = textureCubeUV(uEnvMap, R, rough).rgb;
    #ifdef WATER_SCENE
      float ssrFade = 1.0 - smoothstep(1300.0, 2100.0, dist);
      if (F > 0.035 && ssrFade > 0.0) {
        vec4 ssr = traceScene(vWorldPos + vec3(0.0, 0.05, 0.0), R, ign(gl_FragCoord.xy));
        refl = mix(refl, ssr.rgb, ssr.a * ssrFade);
      }
    #endif

    // Sun glitter; the lobe widens with the waves that the pixel can no longer resolve
    vec3 H = normalize(uSunDir + V);
    float a2 = pow(mix(0.085, 0.20, smoothstep(0.0, 1.5, fp)), 2.0);
    a2 *= a2 * 4.0;
    float NdH = max(dot(N, H), 0.0);
    float D = a2 / (3.14159 * pow(NdH * NdH * (a2 - 1.0) + 1.0, 2.0));
    vec3 glint = uSunLight * min(D, 60.0) * (0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0)) * 0.25 * smoothstep(-0.02, 0.06, uSunDir.y);

    float foam = 0.0;
    #ifndef WATER_FAR
    // ---- Foam: lace where the water gets thin, streaks where a river runs fast
    vec2 fq = p + (r2.rg - 0.5) * 9.0 + (gust.rg - 0.5) * 40.0; // bent twice, so the tiling of the map never shows
    float lumps = texture2D(uRipple, fq * 0.029 + 0.13).b;
    float breakup = mix(texture2D(uRipple, fq * 0.19 + vec2(uTime * 0.012, uTime * -0.008)).a, r1.a, river * 0.6) * 0.62 + lumps * 0.42;
    float swash = 0.5 + 0.5 * sin(uTime * 0.75 + r2.b * 9.0 + p.x * 0.021 + p.y * 0.017);
    float lace = (1.0 - smoothstep(0.0, mix(0.10, 0.34, swash) * mix(1.0, 0.7, river), shoreDepth)) * mix(1.0, 0.52, max(river, turbid));
    float breaker = vOpen > 0.0 || river < 0.5 ? exp(-pow((shoreDepth - 0.55 - 0.30 * swash) * 4.2, 2.0)) * 0.55 * (1.0 - river) * (1.0 - turbid) : 0.0;
    float rapids = smoothstep(1.3, 3.3, speed) * 0.80;
    foam = max(lace, max(breaker, rapids));
    // Far away the lace averages out to a thin film instead of aliasing
    float lacy = mix(breakup, 0.5, smoothstep(0.10, 0.6, fp));
    foam = foam * smoothstep(0.95 - foam * 0.75, 1.20 - foam * 0.70, lacy + foam * 0.28) * (1.0 - smoothstep(250.0, 700.0, dist));
    foam *= 1.0 - vWater.w;
    #endif
    vec3 foamCol = vec3(0.78, 0.82, 0.84) * incoming;

    // ---- Composite
    float film = smoothstep(0.0, 0.10, shoreDepth); // the last centimetres have no optical surface left
    F *= mix(0.25, 1.0, film);
    vec3 col;
    float alpha = 1.0;
    #if defined( WATER_SCENE ) || defined( WATER_FAR )
      col = mix(bed * T + body * (1.0 - T), refl, F) + glint * film;
      col = mix(col, foamCol, foam * 0.92);
    #else
      float Tm = dot(T, vec3(0.30, 0.45, 0.25));
      alpha = clamp(1.0 - (1.0 - F) * Tm, 0.02, 1.0);
      col = (refl * F + body * (1.0 - T) * (1.0 - F) + glint * film) / alpha;
      col = mix(col, foamCol, foam * 0.92);
      alpha = max(alpha, foam * 0.92);
    #endif

    // Lava of [10]: dark crust drifting over glowing cracks
    if (vWater.w > 0.001) {
      float crack = smoothstep(0.42, 0.78, r1.b * 0.6 + r2.b * 0.5 + 0.10 * sin(uTime * 0.8 + p.x * 0.07));
      col = mix(col, mix(vec3(0.30, 0.05, 0.02), vec3(1.0, 0.46, 0.10), crack), vWater.w);
      alpha = mix(alpha, 1.0, vWater.w);
    }

    if (uAerialEnabled > 0.5) col = applyAerialPerspective(col, vWorldPos, cameraPosition);
    else col = mix(col, uFogColor, clamp(1.0 - exp(-pow(dist * uFogDensity, 2.0)), 0.0, 1.0));

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
