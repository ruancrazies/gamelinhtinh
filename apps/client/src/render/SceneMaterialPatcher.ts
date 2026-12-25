/**
 * Unified Scene Material Patcher for Phase 2A+.
 *
 * Solves two critical WebGL2 Three.js material-extension constraints in one place:
 * 1. Prevents `onBeforeCompile` collisions between Cascaded Shadow Maps (CSM) and
 *    sky-coupled Height Fog / Aerial Perspective by composing them in a single hook
 *    with a deterministic `customProgramCacheKey`.
 * 2. Patches `ShaderChunk.lights_fragment_begin` so even unpatched materials never
 *    receive 2x/3x directional sunlight when multiple CSM cascade lights are in the scene.
 *
 * All CSM & aerial-perspective uniform objects are shared by reference across every patched
 * material, so per-frame updates are O(1) with zero per-material iteration.
 */
import * as THREE from 'three';
import { MANA_CLOUD_LOBES } from '@shared/citadelLayout';

/** Shared GLSL helper evaluating the exact multi-lobe cumulus cloud projection footprint on the ground. */
const CLOUD_SHADOW_LOBE_GLSL = /* glsl */ `
float evalManaCloudShadowMask(vec2 rel, float dy, vec4 proj) {
  vec2 loc = vec2(rel.x * proj.z - rel.y * proj.w, rel.x * proj.w + rel.y * proj.z);
  float pen = 115.0 + clamp(dy / 1500.0, 0.0, 1.0) * 145.0;
  // Evaluate smooth union of the 10 authored cumulus cloud lobes projected onto the ground plane!
  float d = 1e5;
  ${MANA_CLOUD_LOBES.map(([lx, _ly, lz, lr]) => {
    const rFoot = (lr * 1.12).toFixed(1);
    return `{ float dl = length(loc - vec2(${lx.toFixed(1)}, ${lz.toFixed(1)})) - ${rFoot}; float h = clamp(0.5 + 0.5 * (d - dl) / 95.0, 0.0, 1.0); d = mix(d, dl, h) - 95.0 * h * (1.0 - h); }`;
  }).join('\n  ')}
  // Subtle organic billow breakup along the cumulus cloud rim (never a rigid circle!)
  float billow = sin(loc.x * 0.011 + loc.y * 0.007) * 28.0 + cos(loc.x * 0.006 - loc.y * 0.013) * 24.0;
  return 1.0 - smoothstep(-pen * 0.45, pen * 0.85, d + billow);
}
`;

export interface SharedCsmUniforms {
  CSM_cascades: { value: THREE.Vector2[] };
  cameraNear: { value: number };
  shadowFar: { value: number };
  uTerrainShadowMap: { value: THREE.DataTexture };
  uTerrainShadowBounds: { value: THREE.Vector4 };
  uTerrainShadowStrength: { value: number };
  /** Moving floating-island ground shadow: (islandX, islandY, islandZ, radius); radius <= 0 disables it. */
  uIslandShadowOrigin: { value: THREE.Vector4 };
  /** Moving floating-island shadow projection: (sunDirX/max(sunDirY,0.28), sunDirZ/max(sunDirY,0.28), cosRotY, sinRotY). */
  uIslandShadowProj: { value: THREE.Vector4 };
  /** Shadow darkening strength (0..1, damped cleanly near dusk/night when direct sunlight fades). */
  uIslandShadowStrength: { value: number };
}

export interface SharedAerialUniforms {
  uAerialEnabled: { value: number };
  uAerialSunDir: { value: THREE.Vector3 };
  uAerialHorizonColor: { value: THREE.Color };
  uAerialAntiHorizonColor: { value: THREE.Color };
  uAerialFarCoolColor: { value: THREE.Color };
  uAerialZenithColor: { value: THREE.Color };
  uAerialSunGlowColor: { value: THREE.Color };
  uAerialBaseDensity: { value: number };
  uAerialHeightFalloff: { value: number };
  uAerialBaseY: { value: number };
  uAerialFarDensity: { value: number };
  uAerialMieStrength: { value: number };
  uAerialMieScale: { value: number };
  uAerialSkyExposure: { value: number };
  uAerialUnderwater: { value: number };
  uAerialUnderwaterColor: { value: THREE.Color };
  uAerialUnderwaterDensity: { value: number };
  /** x = local water level, y = time, z = caustics strength, w = sunlight reaching the surface (0..1). */
  uSea: { value: THREE.Vector4 };
  /** Air dome on the seabed: centre xyz, radius; its height in `uSeaDomeH`. */
  uSeaDome: { value: THREE.Vector4 };
  uSeaDomeH: { value: number };
  uRimEnabled: { value: number };
  uRimStrength: { value: number };
  uRimColor: { value: THREE.Color };
  uRimDir: { value: THREE.Vector3 };
}

let chunksInstalled = false;

/**
 * Installs our upgraded CSM lighting chunk ONCE into `THREE.ShaderChunk`.
 * Differences vs stock `CSMShader.js`:
 * - Safe fallback when `!defined(USE_CSM)`: evaluates ONLY `directionalLights[0]` so
 *   unpatched materials can NEVER get 2x/3x sun brightness.
 * - Clean fade-out across the tail of the final cascade so shadows dissolve naturally
 *   with distance instead of snapping off at a hard line.
 */
function installCsmShaderChunks(): void {
  if (chunksInstalled) return;
  chunksInstalled = true;

  THREE.ShaderChunk.lights_pars_begin =
    /* glsl */ `
#if defined( USE_CSM ) && defined( CSM_CASCADES )
uniform vec2 CSM_cascades[CSM_CASCADES];
uniform float cameraNear;
uniform float shadowFar;
uniform sampler2D uTerrainShadowMap;
uniform vec4 uTerrainShadowBounds;
uniform float uTerrainShadowStrength;
uniform vec4 uIslandShadowOrigin;
uniform vec4 uIslandShadowProj;
uniform float uIslandShadowStrength;
${CLOUD_SHADOW_LOBE_GLSL}
#endif
` + THREE.ShaderChunk.lights_pars_begin;

  THREE.ShaderChunk.lights_fragment_begin = /* glsl */ `
vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );

vec3 geometryClearcoatNormal = vec3( 0.0 );

#ifdef USE_CLEARCOAT
	geometryClearcoatNormal = clearcoatNormal;
#endif

#ifdef USE_IRIDESCENCE
	float dotNVi = saturate( dot( normal, geometryViewDir ) );
	if ( material.iridescenceThickness == 0.0 ) {
		material.iridescence = 0.0;
	} else {
		material.iridescence = saturate( material.iridescence );
	}
	if ( material.iridescence > 0.0 ) {
		material.iridescenceFresnel = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );
		material.iridescenceF0 = Schlick_to_F0( material.iridescenceFresnel, 1.0, dotNVi );
	}
#endif

IncidentLight directLight;

#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
	PointLight pointLight;
	#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLightShadow;
	#endif

	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		pointLight = pointLights[ i ];
		// Black lights (PointLightBudget fillers, switched-off spills) add nothing: skip them (uniform branch),
		// and skip the BRDF for pixels outside a light's range, where its colour is zero anyway
		if ( any( greaterThan( pointLight.color, vec3( 0.0 ) ) ) ) {
			getPointLightInfo( pointLight, geometryPosition, directLight );
			#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS )
			pointLightShadow = pointLightShadows[ i ];
			directLight.color *= ( directLight.visible && receiveShadow ) ? getPointShadow( pointShadowMap[ i ], pointLightShadow.shadowMapSize, pointLightShadow.shadowBias, pointLightShadow.shadowRadius, vPointShadowCoord[ i ], pointLightShadow.shadowCameraNear, pointLightShadow.shadowCameraFar ) : 1.0;
			#endif
			if ( directLight.visible ) RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		}
	}
	#pragma unroll_loop_end
#endif

#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )
	SpotLight spotLight;
	vec4 spotColor;
	vec3 spotLightCoord;
	bool inSpotLightMap;
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif

	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
		spotLight = spotLights[ i ];
		getSpotLightInfo( spotLight, geometryPosition, directLight );
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX
		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS
		#else
		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#endif
		#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )
			spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;
			inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );
			spotColor = texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy );
			directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;
		#endif
		#undef SPOT_LIGHT_MAP_INDEX
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		spotLightShadow = spotLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif

#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct ) && defined( USE_CSM ) && defined( CSM_CASCADES )
	DirectionalLight directionalLight;
	float linearDepth = (vViewPosition.z) / max(1.0, shadowFar - cameraNear);
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif

	#if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 )
		// Evaluate single authoritative sun light with smoothly blended CSM shadow visibility
		directionalLight = directionalLights[ 0 ];
		getDirectionalLightInfo( directionalLight, directLight );

		float csmShadow = 1.0;
		if ( directLight.visible && receiveShadow ) {
			float weightSum = 0.0;
			float shadowAccum = 0.0;
			vec2 cas;
			float span;
			float blendW;
			float enterW;
			float exitW;
			float w;
			float sVal;

			#pragma unroll_loop_start
			for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
				#if ( UNROLLED_LOOP_INDEX < CSM_CASCADES )
				cas = CSM_cascades[ UNROLLED_LOOP_INDEX ];
				span = max( 0.001, cas.y - cas.x );
				blendW = span * 0.14;
				enterW = ( UNROLLED_LOOP_INDEX == 0 ) ? 1.0 : smoothstep( cas.x - blendW, cas.x + blendW, linearDepth );
				exitW = ( UNROLLED_LOOP_INDEX == CSM_CASCADES - 1 )
					? ( 1.0 - smoothstep( cas.y - span * 0.18, cas.y, linearDepth ) )
					: ( 1.0 - smoothstep( cas.y - blendW, cas.y + blendW, linearDepth ) );
				w = enterW * exitW;
				if ( w > 0.001 ) {
					directionalLightShadow = directionalLightShadows[ i ];
					sVal = getShadow(
						directionalShadowMap[ i ],
						directionalLightShadow.shadowMapSize,
						directionalLightShadow.shadowIntensity,
						directionalLightShadow.shadowBias,
						directionalLightShadow.shadowRadius,
						vDirectionalShadowCoord[ i ]
					);
					shadowAccum += sVal * w;
					weightSum += w;
				}
				#endif
			}
			#pragma unroll_loop_end

			if ( weightSum > 0.001 ) {
				float sampledShadow = shadowAccum / weightSum;
				// Smooth fade to unshadowed (1.0) past the end of the final cascade
				float farFade = 1.0 - smoothstep( 0.84, 1.0, linearDepth );
				csmShadow = mix( 1.0, sampledShadow, farFade );
			}
		}

		// Ground mountain horizon-shadow map applies ONLY below the floating island (never casts valley shadows up into the sky!)
		if ( uTerrainShadowStrength > 0.001 && !( uIslandShadowOrigin.w > 0.5 && vAerialWorldPos.y > uIslandShadowOrigin.y - 360.0 ) ) {
			vec2 tsUv = ( vAerialWorldPos.xz - uTerrainShadowBounds.xy ) * uTerrainShadowBounds.zw;
			if ( tsUv.x >= 0.0 && tsUv.x <= 1.0 && tsUv.y >= 0.0 && tsUv.y <= 1.0 ) {
				float tShadow = texture2D( uTerrainShadowMap, tsUv ).r;
				csmShadow = min( csmShadow, mix( 1.0, tShadow, uTerrainShadowStrength ) );
			}
		}

		if ( uIslandShadowOrigin.w > 0.5 && uIslandShadowStrength > 0.001 && vAerialWorldPos.y < uIslandShadowOrigin.y - 360.0 ) {
			float islDy = uIslandShadowOrigin.y - vAerialWorldPos.y;
			vec2 islRel = ( vAerialWorldPos.xz + uIslandShadowProj.xy * islDy ) - uIslandShadowOrigin.xz;
			if ( dot( islRel, islRel ) < ( uIslandShadowOrigin.w * 1.55 ) * ( uIslandShadowOrigin.w * 1.55 ) ) {
				float islMask = evalManaCloudShadowMask( islRel, islDy, uIslandShadowProj );
				csmShadow = min( csmShadow, mix( 1.0, 0.20, islMask * uIslandShadowStrength ) );
			}
		}

		directLight.color *= csmShadow;
		#ifdef SEA_OPTICS
			directLight.color *= seaSunlight( vAerialWorldPos );
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	#else
		getDirectionalLightInfo( directionalLights[ 0 ], directLight );
		float farShadow = 1.0;
		if ( uTerrainShadowStrength > 0.001 && !( uIslandShadowOrigin.w > 0.5 && vAerialWorldPos.y > uIslandShadowOrigin.y - 360.0 ) ) {
			vec2 tsUv = ( vAerialWorldPos.xz - uTerrainShadowBounds.xy ) * uTerrainShadowBounds.zw;
			if ( tsUv.x >= 0.0 && tsUv.x <= 1.0 && tsUv.y >= 0.0 && tsUv.y <= 1.0 ) {
				float tShadow = texture2D( uTerrainShadowMap, tsUv ).r;
				farShadow = min( farShadow, mix( 1.0, tShadow, uTerrainShadowStrength ) );
			}
		}
		if ( uIslandShadowOrigin.w > 0.5 && uIslandShadowStrength > 0.001 && vAerialWorldPos.y < uIslandShadowOrigin.y - 360.0 ) {
			float islDy = uIslandShadowOrigin.y - vAerialWorldPos.y;
			vec2 islRel = ( vAerialWorldPos.xz + uIslandShadowProj.xy * islDy ) - uIslandShadowOrigin.xz;
			if ( dot( islRel, islRel ) < ( uIslandShadowOrigin.w * 1.55 ) * ( uIslandShadowOrigin.w * 1.55 ) ) {
				float islMask = evalManaCloudShadowMask( islRel, islDy, uIslandShadowProj );
				farShadow = min( farShadow, mix( 1.0, 0.20, islMask * uIslandShadowStrength ) );
			}
		}
		directLight.color *= farShadow;
		#ifdef SEA_OPTICS
			directLight.color *= seaSunlight( vAerialWorldPos );
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	#endif
#endif

#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct ) && !defined( USE_CSM )
	// Safe fallback for any unpatched material: evaluate ONLY directionalLights[0] so light never doubles/triples
	DirectionalLight directionalLight = directionalLights[ 0 ];
	getDirectionalLightInfo( directionalLight, directLight );
	#if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 )
	DirectionalLightShadow directionalLightShadow = directionalLightShadows[ 0 ];
	directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ 0 ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
	#endif
	RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif

#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )
	RectAreaLight rectAreaLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
		rectAreaLight = rectAreaLights[ i ];
		RE_Direct_RectArea( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif

#if defined( RE_IndirectDiffuse )
	vec3 iblIrradiance = vec3( 0.0 );
	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
	#if defined( USE_LIGHT_PROBES )
		irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );
	#endif
	#if ( NUM_HEMI_LIGHTS > 0 )
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );
		}
		#pragma unroll_loop_end
	#endif
#endif

#if defined( RE_IndirectSpecular )
	vec3 radiance = vec3( 0.0 );
	vec3 clearcoatRadiance = vec3( 0.0 );
#endif
`;
}

/** Shared GLSL helper used by standard patched materials, WaterSystem, and FarHorizonTerrain. */
export const AERIAL_PERSPECTIVE_GLSL = /* glsl */ `
#define SEA_OPTICS
uniform float uAerialEnabled;
uniform vec3 uAerialSunDir;
uniform vec3 uAerialHorizonColor;
uniform vec3 uAerialAntiHorizonColor;
uniform vec3 uAerialFarCoolColor;
uniform vec3 uAerialZenithColor;
uniform vec3 uAerialSunGlowColor;
uniform float uAerialBaseDensity;
uniform float uAerialHeightFalloff;
uniform float uAerialBaseY;
uniform float uAerialFarDensity;
uniform float uAerialMieStrength;
uniform float uAerialMieScale;
uniform float uAerialSkyExposure;
uniform float uAerialUnderwater;
uniform vec3 uAerialUnderwaterColor;
uniform float uAerialUnderwaterDensity;
uniform vec4 uSea;
uniform vec4 uSeaDome;
uniform float uSeaDomeH;
uniform float uRimEnabled;
uniform float uRimStrength;
uniform vec3 uRimColor;
uniform vec3 uRimDir;

/** Light scattered towards the eye by open water in a direction: brighter upwards, dark below. */
vec3 seaScatter(vec3 dir) {
  float up = smoothstep(-0.75, 1.0, dir.y);
  return uAerialUnderwaterColor * mix(0.5, 2.1, up * up) + vec3(0.0, 0.03, 0.045) * uSea.w * smoothstep(0.55, 1.0, dir.y);
}

/** Part of a ray (from the camera, length dist) that runs through the air dome on the seabed. */
float domeAirLength(vec3 ro, vec3 rd, float dist) {
  if (uSeaDome.w <= 0.0) return 0.0;
  vec3 s = vec3(1.0 / uSeaDome.w, 1.0 / uSeaDomeH, 1.0 / uSeaDome.w);
  vec3 o = (ro - uSeaDome.xyz) * s;
  vec3 d = rd * s;
  float a = dot(d, d);
  float b = dot(o, d);
  float h = b * b - a * (dot(o, o) - 1.0);
  if (h <= 0.0) return 0.0;
  h = sqrt(h);
  return max(0.0, min(dist, (-b + h) / a) - clamp((-b - h) / a, 0.0, dist));
}

/** Net of light the waves throw on the seabed: two drifting layers of warped ridges. */
float seaCaustics(vec2 p, float t) {
  vec2 q = p * 0.34;
  float c = 0.0;
  for (int i = 0; i < 2; i++) {
    q += vec2(sin(q.y * 1.7 + t * 0.9), cos(q.x * 1.5 - t * 0.8)) * 0.55;
    vec2 w = abs(sin(q * 1.35 + t * vec2(0.35, -0.28) + float(i) * 1.7));
    c += pow(max(1.0 - min(w.x, w.y) * 1.5, 0.0), 3.0);
    q = mat2(0.8, 0.6, -0.6, 0.8) * q * 1.35;
  }
  return c;
}

/** What is left of direct sunlight at a point below the surface: reds go first, then the caustic net fades. */
vec3 seaSunlight(vec3 worldPos) {
  if (uAerialUnderwater < 0.5 || uAerialUnderwaterDensity < 0.0) return vec3(1.0);
  float depth = uSea.x - worldPos.y;
  if (depth <= 0.0) return vec3(1.0);
  vec3 left = exp(-depth * vec3(0.052, 0.0125, 0.0092));
  float net = uSea.z * exp(-depth * 0.035);
  if (net > 0.07) left *= 1.0 + net * (seaCaustics(worldPos.xz + uAerialSunDir.xz * depth * 0.5, uSea.y) * 1.5 - 0.42);
  return left;
}

vec3 applySkyRimLight(vec3 surfaceColor, vec3 worldPos, vec3 worldNormal, vec3 camPos) {
  if (uRimEnabled < 0.5 || uAerialUnderwater > 0.5) return surfaceColor;
  vec3 N = normalize(worldNormal);
  vec3 toCam = camPos - worldPos;
  float dist = length(toCam);
  if (dist < 0.001) return surfaceColor;
  vec3 V = toCam / dist;

  // Grazing Fresnel edge highlight facing the bright sky/horizon (clamped >= 1e-4 to prevent D3D11 pow(0, p) NaN)
  float fresnel = pow(max(1.0 - max(dot(N, V), 0.0), 1e-4), 3.3);
  vec3 rimDir = normalize(uRimDir);
  float horizonFacing = smoothstep(-0.18, 0.82, dot(N, rimDir));
  float skyUp = smoothstep(-0.15, 0.65, N.y);
  // Modulate slightly so flat ground right under camera feet doesn't wash out, while ridges & buildings catch crisp rim
  float slopeOrFar = max(smoothstep(0.94, 0.45, abs(N.y)), smoothstep(18.0, 90.0, dist) * 0.55);
  float rimMask = fresnel * (0.35 + 0.65 * horizonFacing) * (0.35 + 0.65 * skyUp) * slopeOrFar;
  return surfaceColor + uRimColor * rimMask * uRimStrength;
}

vec3 applyAerialPerspective(vec3 surfaceColor, vec3 worldPos, vec3 camPos) {
  vec3 toFrag = worldPos - camPos;
  float dist = length(toFrag);
  if (dist < 0.001) return surfaceColor;
  vec3 dir = toFrag / dist;

  if (uAerialUnderwater > 0.5) {
    // negative: air of a cave, which must not swallow the daylight behind its mouth
    if (uAerialUnderwaterDensity < 0.0) {
      float air = 1.0 - exp(-min(dist, 45.0) * -uAerialUnderwaterDensity);
      return mix(surfaceColor, uAerialUnderwaterColor, clamp(air, 0.0, 0.985));
    }
    float through = dist - domeAirLength(camPos, dir, dist);
    // water takes the reds first; the blues carry furthest
    vec3 seen = exp(-through * uAerialUnderwaterDensity * vec3(3.6, 1.0, 0.78));
    return surfaceColor * seen + seaScatter(dir) * (1.0 - seen);
  }

  // 1. Analytic integrated exponential height fog optical depth along ray (camPos.y -> worldPos.y)
  float h0 = max(-20.0, camPos.y - uAerialBaseY);
  float dy = worldPos.y - camPos.y;
  float b = max(0.0005, uAerialHeightFalloff);
  float bdy = b * dy;
  float heightIntegral = abs(bdy) < 0.001
    ? (1.0 - 0.5 * bdy)
    : ((1.0 - exp(-bdy)) / bdy);
  float tauHeight = uAerialBaseDensity * dist * exp(-b * max(0.0, h0)) * heightIntegral;

  // 2. High-altitude Rayleigh/Mie aerial perspective (separates mountain layers clearly by distance!)
  float tauFar = uAerialFarDensity * dist;
  float totalTau = max(0.0, tauHeight + tauFar);
  float fogAmount = clamp(1.0 - exp(-totalTau), 0.0, 0.95);

  // 3. Sky-matched inscattering color: farther layers shift paler & cooler (e.g. cool twilight violet)
  vec3 sunDir = normalize(uAerialSunDir);
  float cosTheta = dot(dir, sunDir);
  float sunAzAlign = clamp(
    0.5 + 0.5 * dot(
      normalize(vec2(dir.x, dir.z) + 1e-5),
      normalize(vec2(sunDir.x, sunDir.z) + 1e-5)
    ),
    1e-4,
    1.0
  );
  float yPos = max(dir.y, 0.0);
  float farLayerT = smoothstep(850.0, 5200.0, dist);
  vec3 nearHaze = mix(uAerialAntiHorizonColor, uAerialHorizonColor, pow(sunAzAlign, 1.25));
  vec3 horizonCol = mix(nearHaze, uAerialFarCoolColor, farLayerT * 0.72);
  vec3 inscatter = mix(horizonCol, uAerialZenithColor, smoothstep(0.06, 0.52, yPos));

  // Controlled Mie forward glow (damped in twilight; clamped >= 1e-4 to prevent D3D11 pow(0, p) NaN)
  float cosPos = max(cosTheta, 1e-4);
  float mieGlow = (pow(cosPos, 6.0) * 0.34 + pow(cosPos, 1.8) * 0.12) * uAerialMieScale;
  inscatter += uAerialSunGlowColor * mieGlow * uAerialMieStrength * (0.35 + 0.65 * (1.0 - smoothstep(0.0, 0.30, yPos)));
  inscatter *= uAerialSkyExposure * 0.84;

  return mix(surfaceColor, inscatter, fogAmount);
}
`;

export class SceneMaterialPatcher {
  public readonly csmUniforms: SharedCsmUniforms;
  public readonly aerialUniforms: SharedAerialUniforms;

  private cascadeCount = 3;
  private readonly patchedMaterials = new Set<THREE.Material>();

  constructor(initialCascades = 3) {
    installCsmShaderChunks();
    this.cascadeCount = initialCascades;

    const fallbackShadowTex = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
    fallbackShadowTex.needsUpdate = true;

    this.csmUniforms = {
      CSM_cascades: {
        value: Array.from({ length: 4 }, () => new THREE.Vector2(0, 1)),
      },
      cameraNear: { value: 0.6 },
      shadowFar: { value: 750 },
      uTerrainShadowMap: { value: fallbackShadowTex },
      uTerrainShadowBounds: { value: new THREE.Vector4(-18432, -23040, 1 / 46080, 1 / 46080) },
      uTerrainShadowStrength: { value: 0.0 },
      uIslandShadowOrigin: { value: new THREE.Vector4(0, 0, 0, 0) },
      uIslandShadowProj: { value: new THREE.Vector4(0, 0, 1, 0) },
      uIslandShadowStrength: { value: 0.0 },
    };

    this.aerialUniforms = {
      uAerialEnabled: { value: 0.0 },
      uAerialSunDir: { value: new THREE.Vector3(0.5, 0.2, -0.8).normalize() },
      uAerialHorizonColor: { value: new THREE.Color(0x6c5a98) },
      uAerialAntiHorizonColor: { value: new THREE.Color(0x6c5a98) },
      uAerialFarCoolColor: { value: new THREE.Color(0x9d86c2) },
      uAerialZenithColor: { value: new THREE.Color(0x353588) },
      uAerialSunGlowColor: { value: new THREE.Color(0xffb868) },
      uAerialBaseDensity: { value: 0.00018 },
      uAerialHeightFalloff: { value: 0.006 },
      uAerialBaseY: { value: 0.0 },
      uAerialFarDensity: { value: 0.00013 },
      uAerialMieStrength: { value: 1.0 },
      uAerialMieScale: { value: 0.3 },
      uAerialSkyExposure: { value: 1.15 },
      uAerialUnderwater: { value: 0.0 },
      uAerialUnderwaterColor: { value: new THREE.Color(0x164a6c) },
      uAerialUnderwaterDensity: { value: 0.011 },
      uSea: { value: new THREE.Vector4(-0.6, 0, 0, 1) },
      uSeaDome: { value: new THREE.Vector4(0, 0, 0, 0) },
      uSeaDomeH: { value: 1 },
      uRimEnabled: { value: 1.0 },
      uRimStrength: { value: 0.22 },
      uRimColor: { value: new THREE.Color(0xf49682) },
      uRimDir: { value: new THREE.Vector3(0.15, 0.22, -0.96).normalize() },
    };
  }

  public setCascadeCount(count: number): void {
    if (this.cascadeCount === count) return;
    this.cascadeCount = count;
    for (const mat of this.patchedMaterials) {
      mat.defines = mat.defines || {};
      mat.defines.CSM_CASCADES = count;
      mat.needsUpdate = true;
    }
  }

  public setAerialEnabled(enabled: boolean): void {
    this.aerialUniforms.uAerialEnabled.value = enabled ? 1.0 : 0.0;
  }

  /** Patches any standard lit material once so it receives CSM + sky-coupled aerial perspective. */
  public patchMaterial(mat: THREE.Material): void {
    if (this.patchedMaterials.has(mat)) return;
    if (
      !(mat instanceof THREE.MeshStandardMaterial) &&
      !(mat instanceof THREE.MeshLambertMaterial) &&
      !(mat instanceof THREE.MeshPhongMaterial) &&
      !(mat instanceof THREE.MeshPhysicalMaterial)
    ) {
      return;
    }

    mat.defines = mat.defines || {};
    mat.defines.USE_CSM = 1;
    mat.defines.CSM_CASCADES = this.cascadeCount;

    const prevOnBeforeCompile = mat.onBeforeCompile;
    const prevCacheKey = mat.customProgramCacheKey?.bind(mat);
    const csmUniforms = this.csmUniforms;
    const aerialUniforms = this.aerialUniforms;

    mat.customProgramCacheKey = () => {
      const base = prevCacheKey ? prevCacheKey() : '';
      return `${base}|p2a_csm${mat.defines?.CSM_CASCADES ?? 1}_aerial`;
    };

    mat.onBeforeCompile = (shader, renderer) => {
      if (prevOnBeforeCompile) prevOnBeforeCompile(shader, renderer);

      // Bind shared CSM, terrain horizon shadow, & aerial perspective uniform references (O(1) per-frame updates)
      shader.uniforms.CSM_cascades = csmUniforms.CSM_cascades;
      shader.uniforms.cameraNear = csmUniforms.cameraNear;
      shader.uniforms.shadowFar = csmUniforms.shadowFar;
      shader.uniforms.uTerrainShadowMap = csmUniforms.uTerrainShadowMap;
      shader.uniforms.uTerrainShadowBounds = csmUniforms.uTerrainShadowBounds;
      shader.uniforms.uTerrainShadowStrength = csmUniforms.uTerrainShadowStrength;
      shader.uniforms.uIslandShadowOrigin = csmUniforms.uIslandShadowOrigin;
      shader.uniforms.uIslandShadowProj = csmUniforms.uIslandShadowProj;
      shader.uniforms.uIslandShadowStrength = csmUniforms.uIslandShadowStrength;

      shader.uniforms.uAerialEnabled = aerialUniforms.uAerialEnabled;
      shader.uniforms.uAerialSunDir = aerialUniforms.uAerialSunDir;
      shader.uniforms.uAerialHorizonColor = aerialUniforms.uAerialHorizonColor;
      shader.uniforms.uAerialAntiHorizonColor = aerialUniforms.uAerialAntiHorizonColor;
      shader.uniforms.uAerialFarCoolColor = aerialUniforms.uAerialFarCoolColor;
      shader.uniforms.uAerialZenithColor = aerialUniforms.uAerialZenithColor;
      shader.uniforms.uAerialSunGlowColor = aerialUniforms.uAerialSunGlowColor;
      shader.uniforms.uAerialBaseDensity = aerialUniforms.uAerialBaseDensity;
      shader.uniforms.uAerialHeightFalloff = aerialUniforms.uAerialHeightFalloff;
      shader.uniforms.uAerialBaseY = aerialUniforms.uAerialBaseY;
      shader.uniforms.uAerialFarDensity = aerialUniforms.uAerialFarDensity;
      shader.uniforms.uAerialMieStrength = aerialUniforms.uAerialMieStrength;
      shader.uniforms.uAerialMieScale = aerialUniforms.uAerialMieScale;
      shader.uniforms.uAerialSkyExposure = aerialUniforms.uAerialSkyExposure;
      shader.uniforms.uAerialUnderwater = aerialUniforms.uAerialUnderwater;
      shader.uniforms.uAerialUnderwaterColor = aerialUniforms.uAerialUnderwaterColor;
      shader.uniforms.uAerialUnderwaterDensity = aerialUniforms.uAerialUnderwaterDensity;
      shader.uniforms.uSea = aerialUniforms.uSea;
      shader.uniforms.uSeaDome = aerialUniforms.uSeaDome;
      shader.uniforms.uSeaDomeH = aerialUniforms.uSeaDomeH;
      shader.uniforms.uRimEnabled = aerialUniforms.uRimEnabled;
      shader.uniforms.uRimStrength = aerialUniforms.uRimStrength;
      shader.uniforms.uRimColor = aerialUniforms.uRimColor;
      shader.uniforms.uRimDir = aerialUniforms.uRimDir;

      // Pass world position & world normal from vertex shader for height fog, terrain shadows & sky rim light
      if (!shader.vertexShader.includes('vAerialWorldPos')) {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec3 vAerialWorldPos;\nvarying vec3 vAerialWorldNormal;',
          )
          .replace(
            '#include <worldpos_vertex>',
            /* glsl */ `
            #include <worldpos_vertex>
            vec4 aerialWp = vec4( transformed, 1.0 );
            #ifdef USE_INSTANCING
              aerialWp = instanceMatrix * aerialWp;
            #endif
            aerialWp = modelMatrix * aerialWp;
            vAerialWorldPos = aerialWp.xyz;
            // Use Three.js exact inverse-transpose transformedNormal so non-uniformly-scaled GLB meshes
            // (e.g. KHR_mesh_quantization citadel decks) preserve accurate world normals!
            vAerialWorldNormal = normalize( inverseTransformDirection( transformedNormal, viewMatrix ) );
            `,
          );
      }

      // Declare vAerialWorldPos & vAerialWorldNormal BEFORE lights_pars_begin so terrain shadow map can read it!
      if (!shader.fragmentShader.includes('vAerialWorldPos')) {
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec3 vAerialWorldPos;\nvarying vec3 vAerialWorldNormal;',
          )
          .replace(
            '#include <fog_pars_fragment>',
            `#include <fog_pars_fragment>\n${AERIAL_PERSPECTIVE_GLSL}`,
          )
          // In linear light, so before the colour conversion that Low (no composer) does in this very shader
          .replace(
            '#include <tonemapping_fragment>',
            /* glsl */ `
            if ( uAerialEnabled > 0.5 ) {
              #ifdef USE_PBR_TERRAIN_NORMAL
                gl_FragColor.rgb = applySkyRimLight( gl_FragColor.rgb, vAerialWorldPos, pbrFinalWorldNormal, cameraPosition );
              #else
                gl_FragColor.rgb = applySkyRimLight( gl_FragColor.rgb, vAerialWorldPos, vAerialWorldNormal, cameraPosition );
              #endif
              gl_FragColor.rgb = applyAerialPerspective( gl_FragColor.rgb, vAerialWorldPos, cameraPosition );
            }
            #include <tonemapping_fragment>
            `,
          )
          .replace('#include <fog_fragment>', 'if ( uAerialEnabled < 0.5 ) {\n#include <fog_fragment>\n}');
      }
    };

    mat.needsUpdate = true;
    this.patchedMaterials.add(mat);
  }

  /** Unlit glowing materials: only the water between them and the eye dims them. */
  public patchGlow(mat: THREE.MeshBasicMaterial): void {
    if (this.patchedMaterials.has(mat)) return;
    this.patchedMaterials.add(mat);
    const before = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey.bind(mat);
    mat.customProgramCacheKey = () => `${key()}|sea_glow`;
    mat.onBeforeCompile = (shader, renderer) => {
      before.call(mat, shader, renderer);
      Object.assign(shader.uniforms, this.aerialUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGlowPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvGlowPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGlowPos;')
        .replace('#include <fog_pars_fragment>', `#include <fog_pars_fragment>\n${AERIAL_PERSPECTIVE_GLSL}`)
        .replace('#include <tonemapping_fragment>', 'if (uAerialUnderwater > 0.5 && uAerialUnderwaterDensity > 0.0) gl_FragColor.rgb = applyAerialPerspective(gl_FragColor.rgb, vGlowPos, cameraPosition);\n#include <tonemapping_fragment>')
        .replace('#include <fog_fragment>', 'if (!(uAerialUnderwater > 0.5 && uAerialUnderwaterDensity > 0.0)) {\n#include <fog_fragment>\n}');
    };
    mat.needsUpdate = true;
  }

  /** Traverses an Object3D subtree and patches any newly discovered standard materials. */
  public patchObject(root: THREE.Object3D): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.material) return;
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) if (m) this.patchMaterial(m);
      } else {
        this.patchMaterial(mesh.material);
      }
    });
  }
}
