/// <reference types="vite/client" />
/**
 * Hub City Client Entrypoint — Interactive Camera Inspect System (Orbit + Free-Fly,
 * Smooth Bookmark Lerp, Wireframe/HUD/PNG Hotkeys, ToD & Quality Controls)
 * + Play mode: third-person player that can fight the city's NPCs (GDD Chapter 4).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DEFAULT_SEED } from '@shared/constants';
import { buildSpawnsData, generateCityLayout } from '@shared/cityGenerator';
import { getTerrainHeight, getWalkableSurfaceHeight } from '@shared/terrainMath';
import { buildCollisionData, ColliderGrid } from '@shared/collision';
import { buildZonesData, queryZoneAt } from '@shared/zones';
import { createPainterlyTextures } from './textures/PainterlyTextures';
import { SkyAtmosphere, type TimeOfDay } from './render/SkyAtmosphere';
import { QualityManager, type QualityTier } from './core/QualityManager';
import { RenderPipeline, type EffectOverrides, type ToneMappingMode } from './render/RenderPipeline';
import { PointLightBudget } from './render/PointLightBudget';
import { CaveDust } from './world/CaveDust';
import { emptyMood, type Mood } from './world/structures/caveMoods';
import { SceneMaterialPatcher } from './render/SceneMaterialPatcher';
import { SunCascadeLight } from './render/SunCascadeLight';
import { AerialPerspective } from './render/AerialPerspective';
import { TerrainShadowMap } from './render/TerrainShadowMap';
import { PbrTerrainMaterials, attachClutterPbrMaterial, attachTerrainPbrSplat } from './render/PbrTerrainMaterials';
import { TerrainBuilder } from './world/TerrainBuilder';
import { FarHorizonTerrain } from './world/FarHorizonTerrain';
import { GroundClutter } from './world/GroundClutter';
import { createFoliageAssetPack } from './world/FoliageAssets';
import { BiomePropStreamer } from './world/BiomePropStreamer';
import { WaterSystem } from './world/WaterSystem';
import { WaterSceneGrab } from './render/WaterSceneGrab';
import { RoadAndBridgeBuilder } from './world/RoadAndBridgeBuilder';
import { BuildingKit } from './world/BuildingKit';
import { Landmarks } from './world/Landmarks';
import { VegetationAndProps } from './world/VegetationAndProps';
import { AtmosphereEffects } from './scene/AtmosphereEffects';
import { CombatFx } from './game/CombatFx';
import { CombatFeel } from './game/CombatFeel';
import { NpcManager } from './game/NpcManager';
import { CombatWorld } from './game/CombatWorld';
import { MonsterManager, type Monster } from './game/MonsterManager';
import { WorldSim, type WorldSimEvent, type WorldStepOptions } from '@shared/worldSim';
import type { MonsterSimEvent } from '@shared/monsterSim';
import type { SimEvent } from '@shared/playerSim';
import { DOT_HIT_MODES, type SpellSimEvent } from '@shared/spellSim';
import type { DamageResult } from '@shared/combat';
import { BOSS_ARENAS } from '@shared/bossArena';
import { dungeonRegionAt } from '@shared/structurePlans';
import { toWorld } from '@shared/structures';
import { TownPopulation } from './game/TownPopulation';
import { BossPresence, type BossFightView } from './game/BossPresence';
import { DroppedBags, Inventory, InventoryPanel, lootLabel } from './game/Inventory';
import { PlayerController } from './game/PlayerController';
import { SuisuiAvatar } from './game/SuisuiAvatar';
import { PlayerProgressStorage } from './game/PlayerProgressStorage';
import { expLevelModifier } from '@shared/leveling';
import { getSpellKeys, getSpellPresentation, SPELL_BAR_CONFIG, spellManaCostAtTier } from '@shared/spells';
import { REGIONS, RACE_START_REGION, type RegionId } from '@shared/regions';
import { regionCenter } from '@shared/worldGrid';
import { getMacroRegionAt, getRegionAt } from '@shared/worldTerrain';
import { SWIM, waterOver } from '@shared/swim';
import { inAirDome } from '@shared/undersea';
import { UnderwaterAudio } from './audio/UnderwaterAudio';
import { UnderseaFx } from './world/UnderseaFx';
import { UnderseaLife } from './world/UnderseaLife';
import { terrainData } from '@shared/worldTerrainData';
import { buildWorldColliders, findRegionSpawn } from '@shared/worldQueries';
import { RegionLandmarks } from './world/RegionLandmarks';
import { nationAt, nationAtMacro, TOWNS, townFootprintsForMiniMap } from '@shared/worldTowns';
import { MiniMap, type MiniMapMarker } from './ui/MiniMap';
import { TownsAndRoads } from './world/TownsAndRoads';
import { TerrainTileLoader } from './world/TerrainTileLoader';
import { MeshLandmarkStreamer } from './world/MeshLandmarkStreamer';
import { catalogEntry, MESH_LANDMARK_CATALOG, NGHICH_THIEN_CITADEL, PHASE6_TEST_PLATFORM } from '@shared/meshLandmarkCatalog';
import { landmarkToWorld, meshLandmarks } from '@shared/meshLandmarks';
import { freezeWorldTime, isWorldTimeFrozen, setWorldTime, worldTime } from '@shared/worldClock';
import { FLOATING_ISLAND_ID, islandPose } from '@shared/floatingIsland';
import { RegionBanner, WorldMapUI } from './ui/WorldMapUI';
import { ProgressDebugPanel, ProgressHud } from './ui/ProgressUI';
import { normalizeServerUrl, OnlineSession, type OnlineStatus } from './net/OnlineSession';
import { OnlineState } from './net/OnlineState';
import { OnlineWorldView } from './net/OnlineWorldView';
import { hourAt } from '@shared/dayCycle';
import { pvpModeAt } from '@shared/pvpRules';
import { isTyping } from './ui/dom';
import { LoginPanel, type EntryChoice } from './ui/LoginPanel';
import { OnlineHud } from './ui/OnlineHud';
import { loadSavedLoadout, SpellBookPanel } from './ui/SpellBookPanel';
import { OnlineItemsPanel } from './ui/OnlineItemsPanel';
import { SHOT_BOOKMARKS, getShotBookmark, resolveShotPose, resolveShotXZ, type ShotBookmark } from './qa/shotBookmarks';
import { getGpuInfo, measureFramePerformance } from './qa/perfProbe';

type CameraMode = 'orbit' | 'fly' | 'play';

const appEl = document.getElementById('app')!;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.domElement.style.outline = 'none';
appEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.6, 22000);

const seed = DEFAULT_SEED;

// --- Phase 1A: Initialize Option C baked terrain (16 m macro + 4 m tiles around initial viewer) ---
const urlParams = new URLSearchParams(window.location.search);
const urlShotId = urlParams.get('shot');
const urlTierParam = urlParams.get('tier') as QualityTier | null;
const urlTodParam = urlParams.get('tod') as TimeOfDay | null;
const urlToneMapParam = urlParams.get('tonemap') as ToneMappingMode | null;
const urlTerrainShadowParam = urlParams.get('tshadow');
const urlPbrDebugParam = urlParams.get('pbrDebug');
const urlBookmarkParam = urlParams.get('bm') ? Number(urlParams.get('bm')) : null;
const urlFreezeParam = urlParams.get('freeze') === '1';
const urlHideHudParam = urlParams.get('hud') === '0';
/** `?server=` wins; a build made for players carries its own address (`same-origin` = the host serving the page). */
const builtInServer: string | undefined = import.meta.env.VITE_SERVER_URL;
const urlServerParam =
  urlParams.get('server')?.trim() ||
  (urlParams.has('offline') || !builtInServer ? null : builtInServer === 'same-origin' ? `${window.location.origin.replace(/^http/, 'ws')}/ws` : builtInServer);
const urlNameParam = urlParams.get('name')?.trim() || undefined;
const isOnlineMode = urlServerParam !== null;
// Dev-only network emulation (?netLatency=<rttMs>&netJitter=<jitterMs>); always 0 in production builds.
const devNetRttMs = import.meta.env.DEV ? Math.max(0, Number(urlParams.get('netLatency') ?? 0) || 0) : 0;
const devNetJitterMs = import.meta.env.DEV ? Math.max(0, Number(urlParams.get('netJitter') ?? 0) || 0) : 0;
const parseBoolParam = (key: string): boolean | undefined => {
  const v = urlParams.get(key);
  if (v === '1' || v === 'true') return true;
  if (v === '0' || v === 'false') return false;
  return undefined;
};
const urlFeelParam = parseBoolParam('feel');
const urlEffects: EffectOverrides & { rim?: boolean; spill?: boolean } = {
  gtao: parseBoolParam('gtao'),
  dof: parseBoolParam('dof'),
  bloom: parseBoolParam('bloom'),
  smaa: parseBoolParam('smaa'),
  grainVignette: parseBoolParam('grain'),
  rim: parseBoolParam('rim'),
  spill: parseBoolParam('spill'),
};

const tileLoader = new TerrainTileLoader();
await tileLoader.init();
const initialShot = urlShotId ? getShotBookmark(urlShotId) : undefined;
if (initialShot) {
  // Hub layout & colliders always initialize at (0,0), so load the Hub core tile(s) plus the shot tiles
  await Promise.all([
    tileLoader.ensureTilesInRadius(0, 0, 520),
    tileLoader.ensureTilesInRadius(initialShot.position.x, initialShot.position.z, 2800),
    tileLoader.ensureTilesInRadius(initialShot.target.x, initialShot.target.z, 600),
  ]);
} else {
  await tileLoader.ensureTilesInRadius(0, 0, 2800);
}

const layout = generateCityLayout(seed);
const spawns = buildSpawnsData(seed);

const textures = createPainterlyTextures();
const qualityManager = new QualityManager('medium');
const materialPatcher = new SceneMaterialPatcher(qualityManager.profile.shadowCascades);
const sky = new SkyAtmosphere(scene, renderer, qualityManager);
const aerialPerspective = new AerialPerspective(materialPatcher, sky);
const terrainShadowMap = new TerrainShadowMap();
const pbrTerrain = new PbrTerrainMaterials(seed);
pbrTerrain.setQualityTier(qualityManager.tier);
pbrTerrain.setTwilightFactor(sky.preset.id === 'twilight' ? 1 : 0);
if (urlPbrDebugParam === 'macroNormals' || urlPbrDebugParam === '1') {
  pbrTerrain.setDebugMode(1);
}
const pbrLoadPromise = pbrTerrain.loadTerrainLibrary(renderer).catch((err) => {
  console.error('PbrTerrainMaterials KTX2 load failed:', err);
});
const sunCascade = new SunCascadeLight(scene, camera, qualityManager, materialPatcher);

const syncSunAndTerrainShadows = () => {
  const preset = sky.preset;
  pbrTerrain.setTwilightFactor(preset.id === 'twilight' ? 1 : 0);
  sunCascade.setSun(sky.keyLightDir, preset.sunColor, preset.sunIntensity);
  terrainShadowMap.bakeForSun(sky.keyLightDir, preset.terrainShadowFloor);
  materialPatcher.csmUniforms.uTerrainShadowMap.value = terrainShadowMap.texture;
  materialPatcher.csmUniforms.uTerrainShadowBounds.value.copy(terrainShadowMap.boundsVec);
  materialPatcher.csmUniforms.uTerrainShadowStrength.value = urlTerrainShadowParam === '0' ? 0.0 : 1.0;
};
syncSunAndTerrainShadows();

const waterGrab = new WaterSceneGrab(renderer);
const post = new RenderPipeline(renderer, scene, camera, qualityManager, waterGrab);
post.setExposure(sky.preset.rendererExposure);
sky.onTimeOfDayChange((preset) => {
  post.setExposure(preset.rendererExposure);
  syncSunAndTerrainShadows();
});
if (urlToneMapParam === 'agx' || urlToneMapParam === 'neutral') {
  post.setToneMapping(urlToneMapParam);
}

let rimOverride: boolean | undefined = urlEffects.rim;
let spillOverride: boolean | undefined = urlEffects.spill;
const syncExtraEffectToggles = () => {
  const p = qualityManager.profile;
  aerialPerspective.setRimEnabled(rimOverride ?? p.rimEnabled);
};
const activeSpillLightLimit = (): number => (spillOverride === false ? 0 : qualityManager.profile.lightSpillMaxLights);
post.setEffectOverrides(urlEffects);
syncExtraEffectToggles();
qualityManager.onChange(() => syncExtraEffectToggles());

const water = new WaterSystem(materialPatcher.aerialUniforms, waterGrab);
water.setQualityTier(qualityManager.tier);
const undersea = new UnderseaFx(materialPatcher.aerialUniforms, water);
undersea.setQuality(qualityManager.tier);
const underseaLife = new UnderseaLife(seed, materialPatcher);
underseaLife.setQuality(qualityManager.tier);
scene.add(undersea.group, underseaLife.group);
const underwaterAudio = new UnderwaterAudio(localStorage.getItem('hubcity.sound') !== '0');
aerialPerspective.caustics = qualityManager.tier === 'low' ? 0 : 1;

// Streaming terrain for the whole continent (chunks + water + biome scatter around the camera)
const terrain = new TerrainBuilder(seed, textures, water);
attachTerrainPbrSplat(terrain.terrainMat, pbrTerrain.uniforms, 'near');
scene.add(terrain.group);

// Far-horizon terrain beyond 2.7 km using the 32 m macro map (zero seam, tier-scaled radius)
const farHorizon = new FarHorizonTerrain(seed, qualityManager, water);
attachTerrainPbrSplat(farHorizon.material, pbrTerrain.uniforms, 'far');
materialPatcher.patchMaterial(farHorizon.material);
scene.add(farHorizon.group);

// Phase 3A/4A instanced small stones & pebbles near camera (3 size classes, Region [11])
const groundClutter = new GroundClutter(seed);
groundClutter.setQualityTier(qualityManager.tier);
attachClutterPbrMaterial(groundClutter.material, pbrTerrain.uniforms);
materialPatcher.patchMaterial(groundClutter.material);
scene.add(groundClutter.group);

// Phase 4A Stage 1: authored rock formations, dry scrub & branching trees + understory ([11] & [2])
const foliageAssets = createFoliageAssetPack(pbrTerrain.uniforms);
const foliageLoadPromise = foliageAssets.loadTextures(renderer).catch((err) => {
  console.error('FoliageAssets KTX2/atlas load failed:', err);
});
const biomeProps = new BiomePropStreamer(seed, foliageAssets);
biomeProps.setQualityTier(qualityManager.tier);
materialPatcher.patchObject(biomeProps.group);
scene.add(biomeProps.group);

qualityManager.onChange((p) => {
  pbrTerrain.setQualityTier(p.tier);
  water.setQualityTier(p.tier);
  undersea.setQuality(p.tier);
  underseaLife.setQuality(p.tier);
  aerialPerspective.caustics = p.tier === 'low' ? 0 : 1;
  groundClutter.setQualityTier(p.tier);
  groundClutter.forceRebuild(camera.position);
  biomeProps.setQualityTier(p.tier);
  biomeProps.forceRebuild(camera.position);
});

// Signature landmark of every region
const regionLandmarks = new RegionLandmarks(seed, textures);
materialPatcher.patchObject(regionLandmarks.materialHolder);
for (const m of regionLandmarks.glowMaterials) materialPatcher.patchGlow(m);
scene.add(regionLandmarks.group);

// Towns, capitals and the roads between them (worldTowns.ts / worldRoads.ts)
const townsAndRoads = new TownsAndRoads(seed, textures);
const TOWN_DETAIL: Record<QualityTier, number> = { low: 70, medium: 130, high: 300 };
townsAndRoads.detailReach = TOWN_DETAIL[qualityManager.tier];
qualityManager.onChange((p) => { townsAndRoads.detailReach = TOWN_DETAIL[p.tier]; });
townsAndRoads.extraLights = regionLandmarks.lights;
const caveDust = new CaveDust();
scene.add(caveDust.points);
scene.add(townsAndRoads.group);

// Hub City root group — distance-culled when viewer is far from (0,0) so S1/S2/S3 render zero Hub geometry or shadows
const hubGroup = new THREE.Group();
hubGroup.name = 'HubCityRoot';
scene.add(hubGroup);

const roads = new RoadAndBridgeBuilder(textures);
hubGroup.add(roads.group);

const buildingKit = new BuildingKit(layout.buildings, seed, textures);
hubGroup.add(buildingKit.group);

const landmarks = new Landmarks(layout.landmarks, layout.plots, textures);
hubGroup.add(landmarks.group);

const vegAndProps = new VegetationAndProps(layout.trees, layout.props, layout.buntings, layout.landmarks, seed, textures);
hubGroup.add(vegAndProps.group);

const atmosphere = new AtmosphereEffects(seed);
hubGroup.add(atmosphere.group);

// --- Gameplay: collision, NPCs, player, combat FX ---
const colliderGrid = new ColliderGrid([...buildCollisionData(layout, seed).colliders, ...buildWorldColliders(seed, true)]);
tileLoader.onTileLoaded((tx, tz) => {
  terrain.invalidateTile(tx, tz);
  colliderGrid.addColliders(buildWorldColliders(seed, true));
  regionLandmarks.queueLoadedTiles();
  townsAndRoads.syncLoadedTiles();
  materialPatcher.patchObject(townsAndRoads.group);
});
// --- Phase 6/7D: mesh landmarks with multi-layer walking. Nghịch Thiên thành & 15 ambient clouds are ON by default;
// `?island=0` disables the floating island (0 walk/collider/cloud/shadow cost), `?skyClouds=0` disables ambient clouds,
// and `?island=0&skyClouds=0` restores exact pre-Phase-7 rendering & GPU baseline.
const meshLandmarkStreamer = new MeshLandmarkStreamer(renderer, materialPatcher, colliderGrid, foliageAssets, sky.cloudColorUniforms);
scene.add(meshLandmarkStreamer.group);
const disableIsland = urlParams.get('island') === '0';
const disableSkyClouds = urlParams.get('skyClouds') === '0';
const urlMeshLandmarks = (urlParams.get('ml') ?? '')
  .split(',')
  .filter(Boolean)
  .map((id) => (id === 'test' ? PHASE6_TEST_PLATFORM.id : id === 'citadel' ? NGHICH_THIEN_CITADEL.id : id));
const meshLandmarkTestSpawn = urlMeshLandmarks.includes(PHASE6_TEST_PLATFORM.id) ? { x: 0, z: 0, yaw: 0 } : null;
{
  const defaultIds = MESH_LANDMARK_CATALOG.filter(
    (e) => e.enabledByDefault && !(disableIsland && e.id === NGHICH_THIEN_CITADEL.id),
  ).map((e) => e.id);
  const ids = [...new Set([...defaultIds, ...urlMeshLandmarks])];
  await meshLandmarkStreamer.init(ids.filter((id) => catalogEntry(id)), seed);
  if (disableIsland && !disableSkyClouds && !meshLandmarkStreamer.manaCloud) {
    meshLandmarkStreamer.initStandaloneSkyClouds();
  }
  if (meshLandmarkStreamer.manaCloud) {
    if (urlParams.get('cloudRune') === '0') meshLandmarkStreamer.manaCloud.runeFlashEnabled = false;
    if (disableSkyClouds) {
      meshLandmarkStreamer.debugMask.ambientClouds = false;
      meshLandmarkStreamer.manaCloud.ambientCloudsEnabled = false;
    }
    post.setManaCloud(meshLandmarkStreamer.manaCloud);
  } else {
    post.setManaCloud(null);
  }
  if (meshLandmarkTestSpawn) {
    const p = PHASE6_TEST_PLATFORM;
    // 6 m beyond the foot of the ramp (local +X), facing up the ramp
    const lx = 39.5;
    meshLandmarkTestSpawn.x = p.x + lx * Math.cos(p.rotationY);
    meshLandmarkTestSpawn.z = p.z - lx * Math.sin(p.rotationY);
    meshLandmarkTestSpawn.yaw = Math.atan2(p.x - meshLandmarkTestSpawn.x, p.z - meshLandmarkTestSpawn.z);
    await tileLoader.ensureTilesInRadius(p.x, p.z, 2800);
  }
}
const zones = buildZonesData().zones;
const combatFx = new CombatFx(appEl);
scene.add(combatFx.group);
const combatFeel = new CombatFeel(appEl, combatFx, {
  enabled: urlFeelParam !== false,
  qualityTier: qualityManager.tier,
});
combatFx.spellVfx.density = qualityManager.tier === 'low' ? 0.5 : 1;
qualityManager.onChange((p) => {
  combatFeel.setQualityTier(p.tier);
  combatFx.spellVfx.density = p.tier === 'low' ? 0.5 : 1;
});
const npcs = new NpcManager(layout.waypoints, seed, colliderGrid, appEl);
npcs.setFeel(combatFeel);
hubGroup.add(npcs.group);
// Monsters from the designer data (data/game_data.json), loot bag and death sacks.
const progressStorage = new PlayerProgressStorage();
const savedProgress = isOnlineMode ? { progress: { level: 1, exp: 0 }, lifetimeExp: 0 } : progressStorage.load();
const inventory = new Inventory();
inventory.restoreLifetimeExp(savedProgress.lifetimeExp);
let grantPlayerExperience: (monster: Monster, baseExp: number) => void = () => {};
const droppedBags = new DroppedBags(seed);
scene.add(droppedBags.group);
const worldSim = new WorldSim({
  seed,
  colliders: colliderGrid,
  fixedDt: 1 / 60,
  monsterOptions: { onWarn: (msg) => console.warn(msg) },
});
/** World colliders plus the closed gates of boss rooms; `closed` follows the server when online. */
const gatedColliders = worldSim.monsters.gates!;
const bossPresence = new BossPresence(appEl, seed, !isOnlineMode);
scene.add(bossPresence.group);
const playerSim = worldSim.addPlayer({ id: 'player_1', initialProgress: savedProgress.progress });
const monsters = new MonsterManager(
  seed,
  colliderGrid,
  appEl,
  combatFx,
  {
    onKill: (m, loot, baseExp, killerId) => {
      inventory.add(loot);
      if (baseExp > 0 && killerId === player.id) grantPlayerExperience(m, baseExp);
      const at = new THREE.Vector3(m.x, m.y + m.height + 0.9, m.z);
      loot.forEach((l, i) => combatFx.spawnText(lootLabel(l), at.clone().add(new THREE.Vector3(0, 0.45 * (i + 1), 0)), 'heavy'));
    },
  },
  worldSim.monsters,
);
scene.add(monsters.group);
monsters.setFeel(combatFeel);
const townPeople = new TownPopulation(seed, colliderGrid, appEl);
townPeople.setFeel(combatFeel);
scene.add(townPeople.group);
const combatWorld = new CombatWorld([npcs, monsters, townPeople]);
// Player model: Suisui skinned GLB, posed from the hidden Humanoid rig (see SuisuiAvatar).
const player = new PlayerController(
  await SuisuiAvatar.create(1.65),
  seed,
  colliderGrid,
  combatWorld,
  combatFx,
  savedProgress.progress,
  { playerSim, spellSim: worldSim.spells },
);
player.setFeel(combatFeel);

function buildWorldStepOptions(night: boolean): WorldStepOptions {
  const extraTargets = [...npcs.npcs, ...townPeople.npcs];
  const extraById = new Map<string, (typeof extraTargets)[number]>();
  for (const t of extraTargets) extraById.set(t.id, t);
  return {
    night,
    simulateMonsters: camMode === 'play',
    extraTargets,
    extraElementMult: (targetId, el) => {
      const c = extraById.get(targetId);
      return c ? combatWorld.elementMult(c, el) : 1;
    },
    applyExternalHit: (targetId, damage, reaction, dirX, dirZ, knockback, now, attackerId, blocked) => {
      const c = extraById.get(targetId);
      return c ? combatWorld.applyHit(c, damage, reaction, dirX, dirZ, knockback, now, attackerId, blocked).result : null;
    },
    applyExternalDot: (targetId, damage, now, attackerId) => {
      const c = extraById.get(targetId);
      return c ? combatWorld.applyDot(c, damage, now, attackerId) : null;
    },
  };
}

function dispatchWorldEvents(worldEvents: readonly WorldSimEvent[], now: number): void {
  if (!worldEvents.length) return;
  const monsterEvs: MonsterSimEvent[] = [];
  const playerEvs: Array<{ event: SimEvent; damageResult?: DamageResult }> = [];
  const spellEvs: SpellSimEvent[] = [];
  const spellResults = new Map<SpellSimEvent, { damage: number; killed: boolean }>();

  for (const we of worldEvents) {
    if (we.kind === 'monster') {
      monsterEvs.push(we.event);
    } else if (we.kind === 'player' && we.playerId === player.id) {
      playerEvs.push({ event: we.event, damageResult: we.damageResult });
      if (we.event.type === 'attackHit' && !we.event.hit.blocked && (we.damageResult?.damage ?? 0) > 0) {
        monsters.flashMonster(we.event.hit.targetId, 1);
      }
    } else if (we.kind === 'spell') {
      spellEvs.push(we.event);
      if (we.damageResult) spellResults.set(we.event, we.damageResult);
      if (we.event.type === 'spellHit' && !we.event.blocked && (we.damageResult?.damage ?? 0) > 0) {
        monsters.flashMonster(we.event.targetId, DOT_HIT_MODES.has(we.event.mode) ? 0.5 : 1);
      }
    }
  }

  for (const ev of monsterEvs) {
    if (ev.type === 'bossChest' && ev.chest.eligible.has(player.id)) bossPresence.addChest(ev.chest);
    else if (ev.type === 'bossChestGone') bossPresence.removeChest(ev.chestId, false);
  }
  const playerPositions = new Map([[player.id, { x: playerSim.x, y: playerSim.y, z: playerSim.z }]]);
  if (monsterEvs.length) monsters.applyExternalEvents(monsterEvs, playerPositions);
  if (playerEvs.length) player.applyExternalEvents(playerEvs, now);
  if (spellEvs.length) player.spells.applyExternalEvents(spellEvs, now, player.position, spellResults);
}
if (!isOnlineMode) {
  progressStorage.attach(player.progress, () => inventory.exp);
}
const progressHud = new ProgressHud(appEl);
let refreshProgressDebug = (): void => {};
const applyPlayerExperience = (amount: number, at?: THREE.Vector3) => {
  const accepted = Math.max(0, Math.floor(Number.isFinite(amount) ? amount : 0));
  if (accepted <= 0) return;
  inventory.addExp(accepted);
  const result = player.gainExperience(accepted);
  if (at) combatFx.spawnText(`+${accepted} EXP`, at, 'normal');
  if (result.gainedLevels > 0) {
    progressHud.showLevelUp(player.progress.level);
    progressStorage.saveNow();
  } else {
    progressStorage.scheduleSave();
  }
  progressHud.update(player.progress);
  refreshProgressDebug();
};
grantPlayerExperience = (monster, baseExp) => {
  const reward = Math.max(1, Math.floor(baseExp * expLevelModifier(player.progress.level, monster.level)));
  applyPlayerExperience(reward, new THREE.Vector3(monster.x, monster.y + monster.height + 0.9, monster.z));
};
const progressDebug = new ProgressDebugPanel(appEl, {
  getProgress: () => player.progress,
  getLifetimeExp: () => inventory.exp,
  setLevel: (level) => {
    if (isOnlineMode) return;
    player.setLevel(level);
    progressStorage.saveNow();
    progressHud.update(player.progress);
  },
  addExp: (amount) => {
    if (isOnlineMode) return;
    applyPlayerExperience(amount);
  },
  reset: () => {
    if (isOnlineMode) return;
    player.resetProgress();
    progressStorage.saveNow();
    progressHud.update(player.progress);
  },
  getFeelEnabled: () => combatFeel.enabled,
  setFeelEnabled: (v) => {
    combatFeel.setEnabled(v);
    updateFeelControls();
  },
  getShakeScale: () => combatFeel.shakeScale,
  setShakeScale: (v) => {
    combatFeel.setShakeScale(v);
    updateFeelControls();
  },
});
refreshProgressDebug = () => progressDebug.refresh();
player.respawn.x = spawns.spawns[1].x;
player.respawn.z = spawns.spawns[1].z;
player.respawn.yaw = spawns.spawns[1].rotationY;
scene.add(player.avatar.group);
scene.add(player.spells.group);
player.onDeath = (x, _y, z) => {
  if (isOnlineMode) return;
  const lost = inventory.takeDroppable();
  droppedBags.drop(x, z, lost);
  if (lost.length) combatFx.spawnText('Túi đồ đã rơi tại chỗ!', new THREE.Vector3(x, player.position.y + 2.6, z), 'kill');
};
const inventoryPanel = new InventoryPanel(appEl, inventory);
let playerSpawned = false;

// --- OrbitControls + Free-Fly Inspect Camera ---
const bm1 = spawns.bookmarks[0];
camera.fov = bm1.fov ?? 46;
camera.updateProjectionMatrix();
camera.position.set(bm1.position.x, bm1.position.y, bm1.position.z);
if (!initialShot) {
  terrain.warm(new THREE.Vector3(bm1.target.x, 0, bm1.target.z), 760);
}

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 4;
controls.maxDistance = 580;
controls.minPolarAngle = 0.04;
controls.maxPolarAngle = Math.PI * 0.58; // Allows street hero upward look while preventing underground invert
controls.target.set(bm1.target.x, bm1.target.y, bm1.target.z);
controls.update();

let camMode: CameraMode = 'orbit';
let flySpeed = 24;
const flyEuler = new THREE.Euler(0, 0, 0, 'YXZ');
let rightMouseDown = false;
let lastMouseX = 0;
let lastMouseY = 0;
const keysDown = new Set<string>();

let activeBookmarkName = bm1.name;
let wireframeEnabled = false;
let hudVisible = true;
let lastCaptureSize = 0;

interface BookmarkTransition {
  active: boolean;
  elapsed: number;
  duration: number;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  startFov: number;
  endFov: number;
}

const transition: BookmarkTransition = {
  active: false,
  elapsed: 0,
  duration: 1.2,
  startPos: new THREE.Vector3(),
  endPos: new THREE.Vector3(),
  startTarget: new THREE.Vector3(),
  endTarget: new THREE.Vector3(),
  startFov: camera.fov,
  endFov: camera.fov,
};

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clampCameraAboveGround(minClearance = 0.85): void {
  const groundY = getWalkableSurfaceHeight(camera.position.x, camera.position.z, seed);
  if (camera.position.y < groundY + minClearance) {
    camera.position.y = groundY + minClearance;
  }
}

function setCameraMode(mode: CameraMode): void {
  if (camMode === mode) return;
  const leavingPlay = camMode === 'play';
  camMode = mode;
  post.setPlayMode(mode === 'play');
  transition.active = false;

  if (leavingPlay) {
    if (document.pointerLockElement) document.exitPointerLock();
    combatFeel.clearCameraShake();
    player.hide();
    player.releaseAttack();
    camera.fov = 46;
    camera.updateProjectionMatrix();
  }
  playHint.style.display = mode === 'play' ? 'block' : 'none';
  vitalsBox.style.display = mode === 'play' ? 'flex' : 'none';
  progressHud.setVisible(mode === 'play');
  slotsBox.style.display = mode === 'play' ? 'flex' : 'none';
  if (mode !== 'play') castBarWrap.style.display = 'none';
  shotWrap.style.display = mode === 'play' ? 'none' : 'inline-flex';
  animPreview.style.display = mode === 'play' ? 'none' : 'inline-block';
  if (mode !== 'play') {
    player.releaseAllSpells();
    spellBook.toggle(false);
  }

  if (mode === 'play') {
    controls.enabled = false;
    rightMouseDown = false;
    if (isOnlineMode) {
      player.showFromSim();
      playerSpawned = true;
    } else if (!playerSpawned) {
      const sp = spawns.spawns[0];
      if (meshLandmarkTestSpawn) player.spawnAt(meshLandmarkTestSpawn.x, meshLandmarkTestSpawn.z, meshLandmarkTestSpawn.yaw);
      else player.spawnAt(sp.x, sp.z, sp.rotationY);
      playerSpawned = true;
    } else {
      const layerY = player.position.y;
      player.spawnAt(player.position.x, player.position.z, player.yaw);
      player.snapToLayer(layerY);
    }
    camera.fov = 55;
    camera.updateProjectionMatrix();
    try {
      void (renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {});
    } catch {
      /* needs a user gesture; the hint tells the player to click */
    }
  } else if (mode === 'fly') {
    controls.enabled = false;
    flyEuler.setFromQuaternion(camera.quaternion, 'YXZ');
  } else {
    rightMouseDown = false;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    const maxUpSin = Math.sin(controls.maxPolarAngle - Math.PI * 0.5);
    forward.y = THREE.MathUtils.clamp(forward.y, -Math.cos(0.05), maxUpSin);
    forward.normalize();
    controls.target.copy(camera.position).addScaledVector(forward, 28);
    controls.enabled = true;
    controls.update();
  }
}

function flyToBookmark(index: number): boolean {
  const bm = spawns.bookmarks.find((b) => b.index === index);
  if (!bm) return false;

  activeBookmarkName = bm.name;
  combatFeel.clearCameraShake();
  transition.active = true;
  transition.elapsed = 0;
  transition.duration = 1.2;
  transition.startPos.copy(camera.position);
  transition.endPos.set(bm.position.x, bm.position.y, bm.position.z);

  if (camMode === 'fly') {
    const curFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    transition.startTarget.copy(camera.position).addScaledVector(curFwd, 28);
  } else {
    transition.startTarget.copy(controls.target);
  }

  transition.endTarget.set(bm.target.x, bm.target.y, bm.target.z);
  transition.startFov = camera.fov;
  transition.endFov = bm.fov ?? 50;
  return true;
}

function toggleWireframe(force?: boolean): boolean {
  wireframeEnabled = force ?? !wireframeEnabled;
  scene.traverse((obj) => {
    if (obj === sky.skyMesh || obj instanceof THREE.Points) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat && 'wireframe' in mat) {
        (mat as THREE.MeshStandardMaterial).wireframe = wireframeEnabled;
      }
    }
  });
  return wireframeEnabled;
}

function toggleHud(force?: boolean): boolean {
  hudVisible = force ?? !hudVisible;
  hud.style.display = hudVisible ? 'flex' : 'none';
  return hudVisible;
}

function capturePngScreenshot(): number {
  post.render();
  const dataUrl = renderer.domElement.toDataURL('image/png');
  lastCaptureSize = dataUrl.length;
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `hub-city-${stamp}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return lastCaptureSize;
}

// Cancel Orbit/Fly transition if user starts manual Orbit drag
controls.addEventListener('start', () => {
  transition.active = false;
});

renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

renderer.domElement.addEventListener('mousedown', (e) => {
  if (camMode === 'play') {
    e.preventDefault();
    if (e.button === 0) {
      if (document.pointerLockElement !== renderer.domElement) renderer.domElement.requestPointerLock();
      else player.pressAttack();
    } else if (e.button === 2) {
      player.pressDodge(keysDown);
    }
    return;
  }
  if (camMode === 'fly' && e.button === 2) {
    transition.active = false;
    rightMouseDown = true;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  }
});

window.addEventListener('mousemove', (e) => {
  if (camMode === 'play' && document.pointerLockElement === renderer.domElement) {
    player.look(e.movementX, e.movementY);
    return;
  }
  if (camMode === 'fly' && rightMouseDown) {
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    flyEuler.y -= dx * 0.0028;
    flyEuler.x = THREE.MathUtils.clamp(flyEuler.x - dy * 0.0028, -1.48, 1.48);
    camera.quaternion.setFromEuler(flyEuler);
  }
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) player.releaseAttack();
  if (e.button === 2) rightMouseDown = false;
});

renderer.domElement.addEventListener(
  'wheel',
  (e) => {
    if (camMode === 'play') {
      e.preventDefault();
      player.zoom(e.deltaY);
      return;
    }
    if (camMode !== 'fly') return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    flySpeed = THREE.MathUtils.clamp(flySpeed * factor, 4, 900);
  },
  { passive: false }
);

const activeSpellKeys = getSpellKeys(SPELL_BAR_CONFIG.slotCount);
const spellBook = new SpellBookPanel(appEl, playerSim, activeSpellKeys, (spells) => {
  if (onlineSession) onlineSession.act({ kind: 'setLoadout', spells });
  else playerSim.caster.setLoadout(spells);
});
if (!isOnlineMode) {
  const saved = loadSavedLoadout();
  if (saved) playerSim.caster.setLoadout(saved);
}
const activeSpellKeyLabels = activeSpellKeys.map((code) => code.replace('Key', '')).join(' ');

// Quick bookmark switcher (1-9), Tab (Orbit <-> Fly), F1 (ToD), F2 (Wireframe), F3 (HUD), F4 (PNG)
const todOrder: TimeOfDay[] = ['golden_hour', 'dawn', 'noon', 'sunset', 'twilight', 'dusk'];
let todIdx = 0;

window.addEventListener('keydown', (e) => {
  if (isTyping(e.target)) return;
  if (camMode === 'play' && onlineHud?.handleKey(e)) {
    e.preventDefault();
    keysDown.clear();
    return;
  }
  if (e.code === 'KeyH' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    progressDebug.toggle();
    return;
  }
  if (e.code === 'KeyP' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    setCameraMode(camMode === 'play' ? 'orbit' : 'play');
    return;
  }
  if (camMode === 'play') {
    if (e.code === 'Space') e.preventDefault();
    if (e.code === 'KeyB' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      spellBook.toggle();
      if (spellBook.isOpen && document.pointerLockElement) document.exitPointerLock();
      return;
    }
    if (e.code === 'KeyX' && !e.repeat && !onlineSession && openNearbyChest()) return;
    if (e.code === 'KeyJ' && !e.repeat) player.pressAttack();
    if (e.code === 'KeyK' && !e.repeat) player.pressDodge(keysDown);
    const spellSlot = activeSpellKeys.indexOf(e.code);
    if (spellSlot >= 0 && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      player.pressSpell(spellSlot);
    }
  } else if (!e.ctrlKey && !e.altKey && !e.metaKey) {
    const num = Number(e.key);
    if (e.key.length === 1 && num >= 1 && num <= 9) {
      flyToBookmark(num);
      return;
    }
  }

  if (e.key === 'Tab') {
    e.preventDefault();
    setCameraMode(camMode === 'orbit' ? 'fly' : 'orbit');
    return;
  }
  if (e.key === 'F1') {
    e.preventDefault();
    todIdx = (todIdx + 1) % todOrder.length;
    sky.applyTimeOfDay(todOrder[todIdx]);
    return;
  }
  if (e.code === 'KeyM' && !e.repeat) {
    e.preventDefault();
    worldMap.toggle();
    return;
  }
  if (e.code === 'KeyI' && !e.repeat) {
    e.preventDefault();
    if (onlineState?.persistent) {
      onlineItems?.toggle();
      if (onlineItems?.isOpen && document.pointerLockElement) document.exitPointerLock();
    } else inventoryPanel.toggle();
    return;
  }
  if (e.key === 'Escape' && worldMap.isOpen) {
    worldMap.setOpen(false);
    return;
  }
  if (e.key === 'F2') {
    e.preventDefault();
    toggleWireframe();
    return;
  }
  if (e.key === 'F3') {
    e.preventDefault();
    toggleHud();
    return;
  }
  if (e.key === 'F4') {
    e.preventDefault();
    capturePngScreenshot();
    return;
  }

  keysDown.add(e.code);
});

window.addEventListener('keyup', (e) => {
  keysDown.delete(e.code);
  if (e.code === 'KeyJ') player.releaseAttack();
  const spellSlot = activeSpellKeys.indexOf(e.code);
  if (spellSlot >= 0) player.releaseSpell(spellSlot);
});

window.addEventListener('blur', () => {
  keysDown.clear();
  rightMouseDown = false;
  player.releaseAttack();
  player.releaseAllSpells();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  sunCascade.updateFrustums();
  post.resize(window.innerWidth, window.innerHeight);
});

const hud = document.createElement('div');
hud.style.cssText =
  'position:fixed;top:12px;left:236px;right:12px;flex-wrap:wrap;background:rgba(18,22,42,0.78);color:#fff;padding:8px 12px;border-radius:8px;font-size:12px;display:flex;gap:10px;align-items:center;z-index:20;';
const hudStats = document.createElement('span');
hud.appendChild(hudStats);

const qWrap = document.createElement('span');
qWrap.style.cssText = 'display:inline-flex;gap:4px;';
(['low', 'medium', 'high'] as QualityTier[]).forEach((q) => {
  const btn = document.createElement('button');
  btn.textContent = q.toUpperCase();
  btn.style.cssText =
    'padding:2px 7px;border-radius:4px;border:1px solid rgba(255,255,255,0.28);background:rgba(255,255,255,0.12);color:#fff;cursor:pointer;font-size:11px;';
  btn.onclick = () => {
    post.setQuality(q);
    updateQButtons();
    btn.blur();
  };
  btn.dataset.q = q;
  qWrap.appendChild(btn);
});
hud.appendChild(qWrap);

const feelWrap = document.createElement('span');
feelWrap.style.cssText = 'display:inline-flex;align-items:center;gap:4px;';
const feelBtn = document.createElement('button');
feelBtn.title = 'Bật/tắt cảm giác trúng đòn (Combat Feel: hit-stop, rung, chớp, tia lửa)';
feelBtn.style.cssText =
  'padding:2px 7px;border-radius:4px;border:1px solid rgba(255,255,255,0.28);background:rgba(255,255,255,0.12);color:#fff;cursor:pointer;font-size:11px;';
feelBtn.onclick = () => {
  combatFeel.setEnabled(!combatFeel.enabled);
  updateFeelControls();
  refreshProgressDebug();
  feelBtn.blur();
};
const shakeRange = document.createElement('input');
shakeRange.type = 'range';
shakeRange.min = '0';
shakeRange.max = '100';
shakeRange.step = '10';
shakeRange.title = 'Cường độ rung camera (shakeScale 0..100%)';
shakeRange.style.cssText = 'width:54px;cursor:pointer;vertical-align:middle;';
const shakePctLabel = document.createElement('span');
shakePctLabel.style.cssText = 'font-size:10px;opacity:0.85;min-width:48px;font-variant-numeric:tabular-nums;';
shakeRange.oninput = () => {
  combatFeel.setShakeScale(Number(shakeRange.value) / 100);
  updateFeelControls();
  refreshProgressDebug();
};
feelWrap.append(feelBtn, shakeRange, shakePctLabel);
hud.appendChild(feelWrap);

function updateFeelControls(): void {
  const on = combatFeel.enabled;
  feelBtn.textContent = on ? 'FEEL: ON' : 'FEEL: OFF';
  feelBtn.style.background = on ? '#e9a93b' : 'rgba(255,255,255,0.12)';
  feelBtn.style.color = on ? '#1b2033' : '#fff';
  feelBtn.style.fontWeight = on ? '700' : '400';
  const pct = Math.round(combatFeel.shakeScale * 100);
  shakeRange.value = String(pct);
  shakeRange.disabled = !on;
  shakePctLabel.textContent = `Rung ${pct}%`;
  shakePctLabel.style.opacity = on ? '0.9' : '0.45';
}
updateFeelControls();

const soundBtn = document.createElement('button');
soundBtn.style.cssText = feelBtn.style.cssText;
soundBtn.title = 'Bật/tắt âm thanh dưới nước';
const showSound = (): void => {
  soundBtn.textContent = underwaterAudio.enabled ? 'ÂM: ON' : 'ÂM: OFF';
};
soundBtn.onclick = () => {
  underwaterAudio.setEnabled(!underwaterAudio.enabled);
  localStorage.setItem('hubcity.sound', underwaterAudio.enabled ? '1' : '0');
  showSound();
  soundBtn.blur();
};
showSound();
hud.appendChild(soundBtn);

const shotWrap = document.createElement('span');
shotWrap.style.cssText = 'display:inline-flex;gap:4px;';
SHOT_BOOKMARKS.forEach((shot) => {
  const btn = document.createElement('button');
  btn.textContent = shot.id;
  btn.title = shot.label;
  btn.style.cssText =
    'padding:2px 7px;border-radius:4px;border:1px solid rgba(255,255,255,0.28);background:rgba(90,140,255,0.2);color:#fff;cursor:pointer;font-size:11px;';
  btn.onclick = () => {
    void jumpToShot(shot.id);
    btn.blur();
  };
  shotWrap.appendChild(btn);
});
hud.appendChild(shotWrap);
const animPreview = document.createElement('select');
animPreview.title = 'Animation preview at 0.25x';
animPreview.style.cssText = 'padding:3px 6px;border-radius:4px;background:#20243a;color:#fff;border:1px solid rgba(255,255,255,.3);';
[['', 'ANIM: LIVE'], ['idle', 'IDLE'], ['walk', 'WALK'], ['run', 'RUN'], ['dodge', 'DODGE'], ['attack', 'ATTACK'], ['cast', 'CAST'], ['flinch', 'FLINCH'], ['stagger', 'STAGGER'], ['death', 'DEATH'], ['rise', 'RISE'], ['air', 'AIR']].forEach(([value, label]) => {
  const option = document.createElement('option'); option.value = value; option.textContent = label; animPreview.appendChild(option);
});
animPreview.onchange = () => player.setAnimationPreview((animPreview.value || null) as import('./game/HumanoidAnimator').HumanoidAction | null);
hud.appendChild(animPreview);
appEl.appendChild(hud);

const vitalsBox = document.createElement('div');
vitalsBox.style.cssText =
  'position:fixed;bottom:56px;left:16px;width:240px;display:none;flex-direction:column;gap:5px;z-index:20;pointer-events:none;font:700 11px "Segoe UI",system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px #000;';
function makeBar(color: string): { fill: HTMLDivElement; label: HTMLSpanElement } {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:relative;height:16px;background:rgba(0,0,0,0.6);border:1px solid rgba(0,0,0,0.85);border-radius:4px;overflow:hidden;';
  const fill = document.createElement('div');
  fill.style.cssText = `position:absolute;inset:0 auto 0 0;width:100%;background:${color};`;
  const label = document.createElement('span');
  label.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;';
  wrap.append(fill, label);
  vitalsBox.appendChild(wrap);
  return { fill, label };
}
const hpBar = makeBar('#d6453d');
const stBar = makeBar('#4cae6a');
const mpBar = makeBar('#3d7be0');
const breathBar = makeBar('#5fd0e8');
const breathWrap = breathBar.fill.parentElement!;
breathWrap.style.display = 'none';
appEl.appendChild(vitalsBox);

// Configurable spell slots (GDD Ch.4 "Ô chiêu": 5 default, 7 supported via SPELL_BAR_CONFIG)
const slotsBox = document.createElement('div');
slotsBox.style.cssText =
  'position:fixed;bottom:52px;left:50%;transform:translateX(-50%);display:none;gap:6px;z-index:20;pointer-events:none;font-family:"Segoe UI",system-ui,sans-serif;color:#fff;';
interface SlotEl {
  box: HTMLDivElement;
  name: HTMLDivElement;
  cd: HTMLDivElement;
}
const slotEls: SlotEl[] = activeSpellKeys.map((code) => {
  const box = document.createElement('div');
  box.style.cssText =
    'position:relative;width:64px;height:64px;background:rgba(18,22,42,0.8);border:2px solid rgba(255,255,255,0.25);border-radius:8px;overflow:hidden;text-align:center;';
  const key = document.createElement('div');
  key.textContent = code.replace('Key', '');
  key.style.cssText = 'position:absolute;top:3px;left:6px;font:800 12px system-ui;opacity:0.85;';
  const name = document.createElement('div');
  name.style.cssText = 'position:absolute;inset:auto 2px 6px 2px;font:700 10px system-ui;line-height:1.15;text-shadow:0 1px 2px #000;';
  const cd = document.createElement('div');
  cd.style.cssText = 'position:absolute;inset:auto 0 0 0;height:0%;background:rgba(0,0,0,0.62);';
  box.append(cd, key, name);
  slotsBox.appendChild(box);
  return { box, name, cd };
});
appEl.appendChild(slotsBox);

// Simple cast bar for 'cast'-activation spells (GDD Ch.4 "Niệm chú")
const castBarWrap = document.createElement('div');
castBarWrap.style.cssText =
  'position:fixed;bottom:124px;left:50%;transform:translateX(-50%);width:240px;display:none;flex-direction:column;gap:3px;z-index:21;pointer-events:none;font-family:"Segoe UI",system-ui,sans-serif;color:#fff;';
const castBarLabel = document.createElement('div');
castBarLabel.style.cssText = 'font:700 11px system-ui;text-align:center;text-shadow:0 1px 3px #000;';
const castBarTrack = document.createElement('div');
castBarTrack.style.cssText =
  'height:10px;background:rgba(12,16,32,0.82);border:1px solid rgba(255,255,255,0.3);border-radius:5px;overflow:hidden;';
const castBarFill = document.createElement('div');
castBarFill.style.cssText = 'height:100%;width:0%;background:#ff8a2a;';
castBarTrack.appendChild(castBarFill);
castBarWrap.append(castBarLabel, castBarTrack);
appEl.appendChild(castBarWrap);

const playHint = document.createElement('div');
playHint.style.cssText =
  'position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:rgba(18,22,42,0.78);color:#fff;padding:7px 14px;border-radius:8px;font-size:12px;z-index:20;display:none;pointer-events:none;white-space:nowrap;';
appEl.appendChild(playHint);

function updateQButtons(): void {
  qWrap.querySelectorAll('button').forEach((b) => {
    const active = b.dataset.q === post.quality;
    b.style.background = active ? '#e9a93b' : 'rgba(255,255,255,0.12)';
    b.style.color = active ? '#1b2033' : '#fff';
    b.style.fontWeight = active ? '700' : '400';
  });
}
updateQButtons();

// --- QA Shot Bookmarks & URL parameters (no effect when URL params are absent) ---
let qaFreeze = false;
let qaFixedTime = 0;
let qaReady = false;
let perfMeasuring = false;

function setAllOverlaysHidden(hidden: boolean): void {
  for (const child of Array.from(appEl.children)) {
    if (child === renderer.domElement) continue;
    (child as HTMLElement).style.visibility = hidden ? 'hidden' : '';
  }
}

async function jumpToShot(
  shotOrId: string | ShotBookmark,
  opts?: { tier?: QualityTier; tod?: TimeOfDay | null; freeze?: boolean; hideOverlays?: boolean },
): Promise<boolean> {
  const shot = typeof shotOrId === 'string' ? getShotBookmark(shotOrId) : shotOrId;
  if (!shot) return false;

  // Phase 7D: fixed-time moving-island bookmarks (`S2`, `S2_eye`) freeze worldClock at `shot.islandTimeSeconds`
  // before resolving island-relative camera/target coordinates so every capture is 100% deterministic.
  if (shot.islandTimeSeconds !== undefined) {
    freezeWorldTime(true);
    setWorldTime(shot.islandTimeSeconds);
    if (meshLandmarks.dynamicCount > 0) {
      meshLandmarks.updateDynamic(seed, shot.islandTimeSeconds, colliderGrid, true);
    }
  }

  // Compute horizontal XZ without touching 4 m terrain tiles, then preload tiles before final Y resolve
  const xz = resolveShotXZ(shot, seed);
  await Promise.all([
    tileLoader.ensureTilesInRadius(xz.camX, xz.camZ, 2800),
    tileLoader.ensureTilesInRadius(xz.tgtX, xz.tgtZ, 600),
  ]);
  colliderGrid.addColliders(buildWorldColliders(seed, true));
  regionLandmarks.syncLoadedTiles();
  townsAndRoads.syncLoadedTiles();

  const pose = resolveShotPose(shot, seed);
  activeBookmarkName = shot.label;

  const tier = opts?.tier ?? shot.qualityTier;
  if (tier === 'low' || tier === 'medium' || tier === 'high') {
    post.setQuality(tier);
    updateQButtons();
  }
  sky.applyTimeOfDay(opts?.tod ?? shot.timeOfDay);

  setCameraMode('fly');
  combatFeel.clearCameraShake();
  transition.active = false;
  camera.fov = shot.fov;
  camera.updateProjectionMatrix();
  camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
  controls.target.set(pose.target[0], pose.target[1], pose.target[2]);
  camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
  flyEuler.setFromQuaternion(camera.quaternion, 'YXZ');
  focusTarget.set(pose.target[0], pose.target[1], pose.target[2]);

  // Load every terrain chunk within VISIBLE (2700 m) and build nearby towns synchronously
  const shotTime = shot.islandTimeSeconds ?? (opts?.freeze ? shot.fixedClockSeconds : clock.elapsedTime);
  terrain.warm(camera.position, 2700);
  farHorizon.update(camera.position);
  groundClutter.forceRebuild(camera.position);
  biomeProps.forceRebuild(camera.position);
  foliageAssets.windUniforms.uWindTime.value = shotTime;
  foliageAssets.windUniforms.uSunDir.value.copy(sky.sunDir);
  townsAndRoads.update(camera.position, sky.nightFactor, activeSpillLightLimit(), shotTime);
  regionLandmarks.update(sky.nightFactor, shotTime, Math.max(caveDark, seaDark()));
  updateHubVisibility();
  npcs.updateVisibility(camera.position);
  vegAndProps.updateShadowCulling(camera.position);
  regionLandmarks.updateVisibility(camera.position, qualityManager.profile.landmarkCullDist);
  meshLandmarkStreamer.update(camera.position, shotTime, sky.keyLightDir, sky.nightFactor);
  while (meshLandmarkStreamer.isLoading()) {
    await new Promise((r) => setTimeout(r, 20));
    meshLandmarkStreamer.update(camera.position, shotTime, sky.keyLightDir, sky.nightFactor);
  }
  materialPatcher.patchObject(scene);
  sunCascade.updateFrustums();
  sunCascade.update();

  if (opts?.freeze || shot.islandTimeSeconds !== undefined) {
    qaFreeze = true;
    qaFixedTime = shotTime;
    // Snap region atmosphere immediately (dt=10 -> lerp factor k=1)
    updateRegionAtmosphere(10, qaFixedTime);
    sky.update(qaFixedTime, focusTarget, camera.position);
    aerialPerspective.update(camera.position, qaFixedTime);
    updateUndersea(0, qaFixedTime);
    updateOpticsUniforms(qaFixedTime);
    sunCascade.update();
    foliageAssets.windUniforms.uWindTime.value = qaFixedTime;
    foliageAssets.windUniforms.uSunDir.value.copy(sky.sunDir);
    water.update(qaFixedTime, sky, scene);
    meshLandmarkStreamer.update(camera.position, qaFixedTime, sky.keyLightDir, sky.nightFactor);
    if (hubGroup.visible) {
      landmarks.update(qaFixedTime, sky.nightFactor);
      vegAndProps.update(qaFixedTime, sky.nightFactor, camera.position, activeSpillLightLimit());
      atmosphere.update(qaFixedTime);
    }
    buildingKit.windowMaterial.emissiveIntensity = 0.08 + sky.nightFactor * 2.4;
  }

  if (opts?.hideOverlays !== undefined) {
    setAllOverlaysHidden(opts.hideOverlays);
  }
  return true;
}

// Expose debug handle for automated checks
(window as unknown as Record<string, unknown>).__HUB_CITY__ = {
  setQuality: (q: QualityTier) => {
    post.setQuality(q);
    updateQButtons();
  },
  setToneMapping: (m: ToneMappingMode) => post.setToneMapping(m),
  setEffects: (opts: EffectOverrides & { rim?: boolean; spill?: boolean }) => {
    if (opts.rim !== undefined) rimOverride = opts.rim;
    if (opts.spill !== undefined) spillOverride = opts.spill;
    post.setEffectOverrides(opts);
    syncExtraEffectToggles();
    townsAndRoads.update(camera.position, sky.nightFactor, activeSpillLightLimit(), qaFreeze ? qaFixedTime : clock.elapsedTime);
    regionLandmarks.update(sky.nightFactor, qaFreeze ? qaFixedTime : clock.elapsedTime, Math.max(caveDark, seaDark()));
    if (hubGroup.visible) {
      vegAndProps.update(qaFreeze ? qaFixedTime : clock.elapsedTime, sky.nightFactor, camera.position, activeSpillLightLimit());
    }
  },
  getActiveEffects: () => ({
    ...post.getActiveEffects(),
    rim: rimOverride ?? qualityManager.profile.rimEnabled,
    spill: activeSpillLightLimit() > 0,
  }),
  setToD: (t: TimeOfDay) => sky.applyTimeOfDay(t),
  setStructuresVisible: (on: boolean) => {
    regionLandmarks.group.visible = on;
  },
  setCameraMode,
  meshLandmarks: {
    stats: () => meshLandmarkStreamer.stats(camera.position),
    update: () => meshLandmarkStreamer.update(camera.position, qaFreeze ? qaFixedTime : worldTime(), sky.keyLightDir, sky.nightFactor),
    isLoading: () => meshLandmarkStreamer.isLoading(),
    forceLevel: (id: string, level: number | 'imposter' | null) => meshLandmarkStreamer.forceLevel(id, level),
    imposterAtlases: (id: string) => meshLandmarkStreamer.imposterAtlases(id),
  },
  island: {
    pose: (t?: number) => (t !== undefined ? islandPose(seed, t) : (meshLandmarks.poseOf(FLOATING_ISLAND_ID) ?? islandPose(seed, worldTime()))),
    freeze: (on: boolean) => {
      freezeWorldTime(on);
      if (!on) qaFreeze = false;
    },
    setTime: (t: number) => {
      setWorldTime(t);
      qaFixedTime = t;
      if (meshLandmarks.dynamicCount > 0) {
        meshLandmarks.updateDynamic(seed, t, colliderGrid, true);
        meshLandmarkStreamer.update(camera.position, t, sky.keyLightDir, sky.nightFactor);
      }
    },
    isFrozen: () => isWorldTimeFrozen(),
    worldTime: () => worldTime(),
    stats: () => meshLandmarkStreamer.stats(camera.position).find((s) => s.id === FLOATING_ISLAND_ID) ?? null,
    cloudState: () => meshLandmarkStreamer.cloudState(),
    readCloudCoverage: () => meshLandmarkStreamer.manaCloud?.readCenterCloudCoverage(renderer) ?? { meanOpacity: 0, maxOpacity: 0, minTransmittance: 1 },
    inspectMeshes: () => meshLandmarkStreamer.inspectMeshes(FLOATING_ISLAND_ID),
    inspectLighting: () => ({
      tod: sky.currentToD,
      sunDir: sky.sunDir.toArray(),
      keyLightDir: sky.keyLightDir.toArray(),
      uTerrainShadowStrength: materialPatcher.csmUniforms.uTerrainShadowStrength.value,
      uIslandShadowOrigin: materialPatcher.csmUniforms.uIslandShadowOrigin.value.toArray(),
      uIslandShadowStrength: materialPatcher.csmUniforms.uIslandShadowStrength.value,
      cascades: sunCascade.lights.map((l, i) => ({
        i,
        pos: l.position.toArray(),
        near: l.shadow.camera.near,
        far: l.shadow.camera.far,
        left: l.shadow.camera.left,
        right: l.shadow.camera.right,
        intensity: l.intensity,
        bias: l.shadow.bias,
        normalBias: l.shadow.normalBias,
      })),
      camPos: camera.position.toArray(),
      renderTris: renderer.info.render.triangles,
      renderCalls: renderer.info.render.calls,
    }),
    setCustomSun: (elevDeg: number, azimDeg: number, sunHex = 0xfff2dc, sunInt = 3.2) => {
      const e = (elevDeg * Math.PI) / 180;
      const a = (azimDeg * Math.PI) / 180;
      const d = new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)).normalize();
      sky.sunDir.copy(d);
      sky.keyLightDir.copy(d);
      sunCascade.setSun(d, sunHex, sunInt);
      sunCascade.update();
    },
    setCloudRuneFlash: (on: boolean) => {
      if (meshLandmarkStreamer.manaCloud) meshLandmarkStreamer.manaCloud.runeFlashEnabled = on;
    },
    setAmbientClouds: (on: boolean) => {
      meshLandmarkStreamer.debugMask.ambientClouds = on;
      if (meshLandmarkStreamer.manaCloud) meshLandmarkStreamer.manaCloud.ambientCloudsEnabled = on;
      meshLandmarkStreamer.update(camera.position, qaFreeze ? qaFixedTime : worldTime(), sky.keyLightDir, sky.nightFactor);
    },
    setDebugMask: (mask: Partial<typeof meshLandmarkStreamer.debugMask>) => {
      Object.assign(meshLandmarkStreamer.debugMask, mask);
      meshLandmarkStreamer.update(camera.position, qaFreeze ? qaFixedTime : worldTime(), sky.keyLightDir, sky.nightFactor);
    },
    getDebugMask: () => ({ ...meshLandmarkStreamer.debugMask }),
    teleportOnto: async (lx = 0, lz = 285) => {
      const p = meshLandmarks.poseOf(FLOATING_ISLAND_ID) ?? islandPose(seed, worldTime());
      const w = landmarkToWorld(p, lx, 60, lz);
      await tileLoader.ensureTilesInRadius(w.x, w.z, 2800);
      terrain.warm(new THREE.Vector3(w.x, w.y, w.z), 2700);
      if (camMode !== 'play') setCameraMode('play');
      player.spawnAt(w.x, w.z, p.rotationY + Math.PI);
      player.snapToLayer(w.y);
      player.updateCamera(camera);
      meshLandmarkStreamer.update(camera.position, qaFreeze ? qaFixedTime : worldTime(), sky.keyLightDir, sky.nightFactor);
      return { x: player.x, y: player.y, z: player.z, pose: p };
    },
  },
  combat: {
    player,
    npcs: npcs.npcs,
    monsters: monsters.monsters,
    fx: combatFx,
    feel: combatFeel,
    attack: () => {
      player.pressAttack();
      player.releaseAttack();
    },
    teleportToRegion,
    raceStart: RACE_START_REGION,
    pressSpell: (slot: number) => player.pressSpell(slot),
    releaseSpell: (slot: number) => player.releaseSpell(slot),
    setFeelEnabled: (v: boolean) => {
      combatFeel.setEnabled(v);
      updateFeelControls();
      refreshProgressDebug();
    },
    setShakeScale: (v: number) => {
      combatFeel.setShakeScale(v);
      updateFeelControls();
      refreshProgressDebug();
    },
    getFeelState: () => combatFeel.getDebugState(),
    getFxPoolStats: () => combatFx.getPoolStats(),
    spawnQaMonster: (defId: string, x: number, z: number, yaw = 0, hpOverride?: number) =>
      monsters.spawnQaMonster(defId, x, z, yaw, hpOverride),
    clearMonsters: () => monsters.clear(),
    /** Advances one deterministic combat + camera + feel + fx + render frame (for QA shots & benchmarks). */
    stepCombatFrame: (dtSec = 1 / 60, draw = true) => {
      const now = clock.elapsedTime + dtSec;
      const isNight = sky.nightFactor > 0.5;
      player.spells.lightScale = 0.3 + 0.7 * sky.nightFactor;
      npcs.update(dtSec, now, camera, player);
      townPeople.update(dtSec, now, camera, player, true, isNight);
      const worldEvs = worldSim.step(
        { [player.id]: player.collectInputFrame(keysDown) },
        dtSec,
        buildWorldStepOptions(isNight),
      );
      dispatchWorldEvents(worldEvs, now);
      player.updateVisuals(dtSec, now, keysDown);
      monsters.updatePresentation(dtSec, now, camera, camMode === 'play');
      updateCamera(dtSec);
      combatFeel.update(dtSec, camera, camMode === 'play' && !qaFreeze && !transition.active);
      combatFx.update(dtSec * combatFeel.fxTimeScale, camera);
      if (!draw) return;
      sunCascade.update();
      post.render();
    },
  },
  /** Slides the free camera, for measuring how smoothly the world streams in. */
  qaCamera: {
    move: (dx: number, dz: number) => {
      camera.position.x += dx;
      camera.position.z += dz;
      camera.position.y = getWalkableSurfaceHeight(camera.position.x, camera.position.z, seed) + 22;
    },
  },
  /** Local coordinates of the Wild Maze's plan to world ones (QA shots). */
  dungeon: {
    world: (lx: number, lz: number) => {
      const { site, ry } = BOSS_ARENAS[0].plan.site;
      return toWorld({ x: site.x, y: 0, z: site.z, ry }, lx, lz);
    },
  },
  flyToBookmark,
  jumpToWorld: async (
    x: number,
    y: number,
    z: number,
    tx: number,
    ty: number,
    tz: number,
    fov?: number,
  ) => {
    setCameraMode('fly');
    await tileLoader.ensureTilesInRadius(x, z, 2900);
    await tileLoader.ensureTilesInRadius(tx, tz, 1200);
    townsAndRoads.syncLoadedTiles();
    if (fov !== undefined) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    camera.position.set(x, y, z);
    controls.target.set(tx, ty, tz);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld(true);
    focusTarget.copy(controls.target);
    terrain.warm(camera.position, 2700);
    farHorizon.update(camera.position);
    meshLandmarkStreamer.update(camera.position, qaFreeze ? qaFixedTime : worldTime(), sky.keyLightDir, sky.nightFactor);
    groundClutter.forceRebuild(camera.position);
    biomeProps.forceRebuild(camera.position);
    foliageAssets.windUniforms.uWindTime.value = qaFreeze ? qaFixedTime : clock.elapsedTime;
    foliageAssets.windUniforms.uSunDir.value.copy(sky.sunDir);
    townsAndRoads.update(camera.position, sky.nightFactor, activeSpillLightLimit(), qaFreeze ? qaFixedTime : clock.elapsedTime);
    regionLandmarks.update(sky.nightFactor, qaFreeze ? qaFixedTime : clock.elapsedTime, Math.max(caveDark, seaDark()));
    updateHubVisibility();
    npcs.updateVisibility(camera.position);
    regionLandmarks.updateVisibility(camera.position, qualityManager.profile.landmarkCullDist);
    updateCaveAir(1e3);
    materialPatcher.patchObject(scene);
    sunCascade.updateFrustums();
    sunCascade.update();
    updateOpticsUniforms(qaFreeze ? qaFixedTime : clock.elapsedTime);
    return { groundAtCam: getWalkableSurfaceHeight(x, z, seed) };
  },
  jumpToPoint: async (
    x: number,
    z: number,
    groundOffset: number,
    tx: number,
    tz: number,
    targetOffset: number,
  ) => {
    await tileLoader.ensureTilesInRadius(x, z, 2900);
    await tileLoader.ensureTilesInRadius(tx, tz, 800);
    regionLandmarks.syncLoadedTiles();
    townsAndRoads.syncLoadedTiles();
    const gy = getWalkableSurfaceHeight(x, z, seed);
    const tgy = getWalkableSurfaceHeight(tx, tz, seed);
    camera.position.set(x, gy + groundOffset, z);
    controls.target.set(tx, tgy + targetOffset, tz);
    camera.lookAt(controls.target);
    focusTarget.copy(controls.target);
    controls.update();
    terrain.warm(camera.position, 2700);
    farHorizon.update(camera.position);
    groundClutter.forceRebuild(camera.position);
    biomeProps.forceRebuild(camera.position);
    foliageAssets.windUniforms.uWindTime.value = qaFreeze ? qaFixedTime : clock.elapsedTime;
    foliageAssets.windUniforms.uSunDir.value.copy(sky.sunDir);
    townsAndRoads.update(camera.position, sky.nightFactor, activeSpillLightLimit(), qaFreeze ? qaFixedTime : clock.elapsedTime);
    regionLandmarks.update(sky.nightFactor, qaFreeze ? qaFixedTime : clock.elapsedTime, Math.max(caveDark, seaDark()));
    updateHubVisibility();
    npcs.updateVisibility(camera.position);
    regionLandmarks.updateVisibility(camera.position, qualityManager.profile.landmarkCullDist);
    updateCaveAir(1e3);
    materialPatcher.patchObject(scene);
    sunCascade.updateFrustums();
    sunCascade.update();
    updateOpticsUniforms(qaFreeze ? qaFixedTime : clock.elapsedTime);
  },
  jumpToSeabedPoint: async (
    x: number,
    z: number,
    seabedOffset: number,
    tx: number,
    tz: number,
    targetOffset: number,
  ) => {
    await tileLoader.ensureTilesInRadius(x, z, 2900);
    await tileLoader.ensureTilesInRadius(tx, tz, 800);
    regionLandmarks.syncLoadedTiles();
    townsAndRoads.syncLoadedTiles();
    const gy = getTerrainHeight(x, z, seed);
    const tgy = getTerrainHeight(tx, tz, seed);
    camera.position.set(x, gy + seabedOffset, z);
    controls.target.set(tx, tgy + targetOffset, tz);
    camera.lookAt(controls.target);
    focusTarget.copy(controls.target);
    controls.update();
    terrain.warm(camera.position, 2700);
    farHorizon.update(camera.position);
    groundClutter.forceRebuild(camera.position);
    biomeProps.forceRebuild(camera.position);
    foliageAssets.windUniforms.uWindTime.value = qaFreeze ? qaFixedTime : clock.elapsedTime;
    foliageAssets.windUniforms.uSunDir.value.copy(sky.sunDir);
    townsAndRoads.update(camera.position, sky.nightFactor, activeSpillLightLimit(), qaFreeze ? qaFixedTime : clock.elapsedTime);
    regionLandmarks.update(sky.nightFactor, qaFreeze ? qaFixedTime : clock.elapsedTime, Math.max(caveDark, seaDark()));
    updateHubVisibility();
    npcs.updateVisibility(camera.position);
    regionLandmarks.updateVisibility(camera.position, qualityManager.profile.landmarkCullDist);
    updateCaveAir(1e3);
    materialPatcher.patchObject(scene);
    sunCascade.updateFrustums();
    sunCascade.update();
    updateOpticsUniforms(qaFreeze ? qaFixedTime : clock.elapsedTime);
  },
  setSanitizerEnabled: (v: boolean) => post.setSanitizerEnabled(v),
  setRenderPaused: (v: boolean) => { perfMeasuring = v; },
  profilePassesDetailed: async (frames = 12) => {
    perfMeasuring = true;
    try {
      for (let k = 0; k < 4; k++) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        post.render();
      }
      return await post.profilePassesDetailed(frames);
    } finally {
      perfMeasuring = false;
    }
  },
  profileMediumBreakdown: async () => {
    perfMeasuring = true;
    try {
      const warmup = async () => {
        for (let k = 0; k < 4; k++) {
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
          post.render();
        }
      };
      await warmup();
      const base = await post.profilePasses(8);
      // Measure NaN sanitizer cost by comparing sceneCopy with sanitizer OFF
      post.setSanitizerEnabled(false);
      await warmup();
      const noSan = await post.profilePasses(6);
      post.setSanitizerEnabled(true);
      // Measure shadow pass cost
      const prevShadows = renderer.shadowMap.enabled;
      renderer.shadowMap.enabled = false;
      await warmup();
      const noShad = await post.profilePasses(6);
      renderer.shadowMap.enabled = prevShadows;
      // Measure terrain shader cost (near + far horizon)
      terrain.setPartVisibility({ terrain: false });
      farHorizon.group.visible = false;
      await warmup();
      const noTerr = await post.profilePasses(6);
      terrain.setPartVisibility({ terrain: true });
      farHorizon.group.visible = true;
      // Measure scatter cost (BiomePropStreamer + GroundClutter)
      const prevClutterVis = groundClutter.group.visible;
      const prevBiomePropsVis = biomeProps.group.visible;
      groundClutter.group.visible = false;
      biomeProps.group.visible = false;
      await warmup();
      const noScat = await post.profilePasses(6);
      groundClutter.group.visible = prevClutterVis;
      biomeProps.group.visible = prevBiomePropsVis;
      await warmup();
      return {
        passes: base,
        sceneCopyPlainMs: noSan.sceneCopy,
        sanitizerDeltaMs: Number((base.sceneCopy - noSan.sceneCopy).toFixed(3)),
        shadowsDeltaMs: Number(Math.max(0, base.sceneRender - noShad.sceneRender).toFixed(3)),
        terrainDeltaMs: Number(Math.max(0, base.sceneRender - noTerr.sceneRender).toFixed(3)),
        scatterDeltaMs: Number(Math.max(0, base.sceneRender - noScat.sceneRender).toFixed(3)),
      };
    } finally {
      perfMeasuring = false;
    }
  },
  shots: SHOT_BOOKMARKS,
  jumpToShot,
  getShotPose: (id: string) => {
    const shot = getShotBookmark(id);
    return shot ? resolveShotPose(shot, seed) : null;
  },
  getGpuInfo: () => getGpuInfo(renderer),
  getTerrainLoadStats: () => tileLoader.getStats(),
  getPbrStats: () => ({
    ready: pbrTerrain.uniforms.uPbrReady.value > 0.5,
    loadTimeMs: Number(pbrTerrain.loadTimeMs.toFixed(1)),
    gpuFormat: pbrTerrain.gpuFormatName,
    gpuArrayVramMB: pbrTerrain.gpuArrayVramMB,
    activeStones: groundClutter.stoneCount,
    manifest: pbrTerrain.manifest,
  }),
  getTownStats: () => townsAndRoads.getStats(),
  foliageGroup: biomeProps.group,
  /** Walks the prop streamer along a line in `stepM` steps (one per frame) and returns its CPU cost per frame in ms. */
  profileFoliageWalk: (x0: number, z0: number, x1: number, z1: number, stepM: number) => {
    const p = camera.position.clone();
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / stepM);
    biomeProps.forceRebuild(p.set(x0, p.y, z0));
    const ms: number[] = [];
    for (let i = 1; i <= n; i++) {
      p.set(x0 + ((x1 - x0) * i) / n, p.y, z0 + ((z1 - z0) * i) / n);
      const t = performance.now();
      biomeProps.update(p);
      ms.push(performance.now() - t);
    }
    biomeProps.forceRebuild(camera.position);
    ms.sort((a, b) => a - b);
    const at = (q: number) => Number(ms[Math.floor(q * (ms.length - 1))].toFixed(2));
    return { frames: n, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
  },
  /** QA only: moves the frozen camera like a walking player, with the regular per-frame prop streaming. */
  dollyTo: (x: number, z: number, groundOffset: number) => {
    const y = getWalkableSurfaceHeight(x, z, seed) + groundOffset;
    const look = controls.target.clone().sub(camera.position);
    camera.position.set(x, y, z);
    controls.target.copy(camera.position).add(look);
    focusTarget.copy(controls.target);
    controls.update();
    terrain.warm(camera.position, 900);
    biomeProps.update(camera.position);
    biomeProps.flushRefill();
    sunCascade.update();
  },
  getWaterCopies: () => waterGrab.copies,
  /** QA only: clock of the frozen frame, to compare consecutive animation frames. */
  setFrozenTime: (t: number) => { qaFixedTime = t; },
  setTreeMask: (on: boolean) => biomeProps.setQaTreeMask(on),
  setTreeNearLodDist: (dist: number | null) => {
    biomeProps.setQaNearLodDist(dist);
    biomeProps.forceRebuild(camera.position);
  },
  getFoliageStats: () => ({
    ...foliageAssets.getTextureStats(),
    ...biomeProps.getStats(),
  }),
  measurePerf: async (opts?: {
    rafSampleFrames?: number;
    gpuSampleRuns?: number;
    gpuSampleFramesPerRun?: number;
    warmupFrames?: number;
  }) => {
    // Pause main animate() rAF render loop while perfProbe drives its own rAF timing so frames are NEVER double-rendered!
    perfMeasuring = true;
    try {
      return await measureFramePerformance(renderer, scene, () => post.render(), opts);
    } finally {
      perfMeasuring = false;
    }
  },
  isReady: () => qaReady,
  toggleWireframe,
  toggleHud,
  capturePngScreenshot,
  getState: () => ({
    mode: camMode,
    flySpeed: Number(flySpeed.toFixed(1)),
    wireframe: wireframeEnabled,
    hudVisible,
    transitionActive: transition.active,
    lastCaptureSize,
    bookmark: activeBookmarkName,
    quality: post.quality,
    toneMapping: post.getToneMapping(),
    tod: sky.currentToD,
    hubVisible: hubGroup.visible,
    shadowCascades: sunCascade.lights.length,
    loadedChunks: terrain.loadedChunks,
    frozen: qaFreeze,
    cameraPos: camera.position.toArray().map((n) => Number(n.toFixed(2))),
    targetPos: controls.target.toArray().map((n) => Number(n.toFixed(2))),
    focusTarget: focusTarget.toArray().map((n) => Number(n.toFixed(2))),
    calls: post.lastSceneCalls,
    tris: post.lastSceneTris,
  }),
};

const clock = new THREE.Clock();
const focusTarget = new THREE.Vector3(bm1.target.x, bm1.target.y, bm1.target.z);
const flyForward = new THREE.Vector3();
const flyRight = new THREE.Vector3();
const flyMove = new THREE.Vector3();

let fpsFrames = 0;
let fpsAccum = 0;
let currentFps = 60;

/** Eased darkness of the place the camera is in: 0 outdoors, 1 deep in a cave. */
let caveDark = 0;
/** Air of the natural cave the camera is or was last in; null while the camera is in any other place. */
let caveMood: Mood | null = null;
/** Light, haze and dust around a camera in a cave; a large `dt` skips the smoothing. */
function updateCaveAir(dt: number): void {
  const target = regionLandmarks.depthInCave(camera.position);
  caveDark += (target - caveDark) * Math.min(1, dt * 3.5);
  if (Math.abs(target - caveDark) < 0.004) caveDark = target;
  const now = regionLandmarks.moodInCave(camera.position);
  if (now) {
    const k = caveMood ? Math.min(1, dt * 1.8) : 1;
    caveMood ??= emptyMood();
    for (const c of ['ambient', 'fog'] as const) caveMood[c].lerp(now[c], k);
    caveMood.density += (now.density - caveMood.density) * k;
  } else if (caveDark === 0 || target > 0) caveMood = null;
  sky.setIndoor(caveDark, caveMood?.ambient ?? null);
  aerialPerspective.setCave(caveMood ? caveDark : 0, caveMood?.fog ?? NO_AIR, caveMood?.density ?? 0);
  caveDust.update(camera.position, caveMood ? caveDark : 0, caveMood?.ambient ?? NO_AIR, qaFreeze ? qaFixedTime : clock.elapsedTime);
}
const NO_AIR = new THREE.Color(0);

/**
 * Renders a frame. Deep in a winding cave the outside world is neither drawn nor put in the shadow maps: rock hides all
 * of it and keeps the sun out. Everything is put back right after, so nobody else has to know.
 */
function renderFrame(): void {
  if (caveDark < 1 || !regionLandmarks.outOfDaylight(camera.position)) {
    post.render();
    return;
  }
  const hidden = [terrain.group, farHorizon.group, groundClutter.group, biomeProps.group, meshLandmarkStreamer.group, hubGroup, ...townsAndRoads.scenery].filter((o) => o.visible);
  const suns = sunCascade.lights.map((l) => l.intensity);
  const shadows = renderer.shadowMap.autoUpdate;
  for (const o of hidden) o.visible = false;
  for (const l of sunCascade.lights) l.intensity = 0;
  renderer.shadowMap.autoUpdate = false;
  post.render();
  for (const o of hidden) o.visible = true;
  sunCascade.lights.forEach((l, i) => (l.intensity = suns[i]));
  renderer.shadowMap.autoUpdate = shadows;
}

function updateCamera(dt: number): void {
  const safeDt = Math.min(dt, 0.1);

  if (transition.active) {
    transition.elapsed += safeDt;
    const rawT = Math.min(transition.elapsed / transition.duration, 1);
    const t = easeInOutCubic(rawT);

    camera.position.lerpVectors(transition.startPos, transition.endPos, t);
    controls.target.lerpVectors(transition.startTarget, transition.endTarget, t);

    const newFov = THREE.MathUtils.lerp(transition.startFov, transition.endFov, t);
    if (Math.abs(newFov - camera.fov) > 0.01) {
      camera.fov = newFov;
      camera.updateProjectionMatrix();
    }

    if (camMode === 'fly') {
      camera.lookAt(controls.target);
      flyEuler.setFromQuaternion(camera.quaternion, 'YXZ');
    } else {
      controls.update();
    }
    clampCameraAboveGround(0.85);

    if (rawT >= 1) {
      transition.active = false;
    }
  } else if (camMode === 'orbit') {
    controls.update();
    clampCameraAboveGround(0.85);
  } else if (camMode === 'play') {
    player.updateCamera(camera);
  } else {
    // Free-fly movement: WASD + Q/E up-down + Shift x3
    const speedMult = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight') ? 3.0 : 1.0;
    const moveStep = flySpeed * speedMult * safeDt;

    flyForward.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    flyRight.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    flyMove.set(0, 0, 0);

    if (keysDown.has('KeyW')) flyMove.add(flyForward);
    if (keysDown.has('KeyS')) flyMove.sub(flyForward);
    if (keysDown.has('KeyD')) flyMove.add(flyRight);
    if (keysDown.has('KeyA')) flyMove.sub(flyRight);
    if (keysDown.has('KeyE')) flyMove.y += 1;
    if (keysDown.has('KeyQ')) flyMove.y -= 1;

    if (flyMove.lengthSq() > 0) {
      flyMove.normalize().multiplyScalar(moveStep);
      camera.position.add(flyMove);
    }
    clampCameraAboveGround(0.6);
  }

  // Keep SkyAndLighting focus target accurate for shadow cascade placement in both modes
  if (camMode === 'orbit') {
    focusTarget.copy(controls.target);
  } else if (camMode === 'play') {
    focusTarget.set(player.position.x, player.position.y, player.position.z);
  } else {
    flyForward.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    focusTarget.copy(camera.position).addScaledVector(flyForward, 35);
    const gFocus = getWalkableSurfaceHeight(focusTarget.x, focusTarget.z, seed);
    focusTarget.y = THREE.MathUtils.clamp(focusTarget.y, gFocus, gFocus + 45);
  }
}

// --- World map, region banner, fast travel, per-region atmosphere ---
const regionBanner = new RegionBanner(appEl);

async function teleportToRegion(id: RegionId): Promise<void> {
  // Always load destination gameplay tiles BEFORE findRegionSpawn / player.spawnAt (never fall back to macro)
  const center = regionCenter(id);
  await tileLoader.ensureTilesInRadius(center.x, center.z, 3200);
  const sp = findRegionSpawn(id, seed);
  await tileLoader.ensureTilesInRadius(sp.x, sp.z, 3200);
  colliderGrid.addColliders(buildWorldColliders(seed, true));
  regionLandmarks.syncLoadedTiles();
  townsAndRoads.syncLoadedTiles();

  const target = new THREE.Vector3(sp.x, 0, sp.z);
  terrain.warm(target, 640);
  monsters.clear();
  if (camMode === 'play') {
    player.spawnAt(sp.x, sp.z, sp.yaw);
  } else {
    const g = getWalkableSurfaceHeight(sp.x, sp.z, seed);
    transition.active = false;
    camera.position.set(sp.x - Math.sin(sp.yaw) * 90, g + 55, sp.z - Math.cos(sp.yaw) * 90);
    controls.target.set(sp.x, g + 4, sp.z);
    camera.lookAt(controls.target);
    flyEuler.setFromQuaternion(camera.quaternion, 'YXZ');
    controls.update();
  }
  // dying in a region respawns you at the last place you travelled to
  player.respawn.x = sp.x;
  player.respawn.z = sp.z;
  player.respawn.yaw = sp.yaw;
}

const worldMap = new WorldMapUI(appEl, {
  onTeleport: (id) => {
    if (isOnlineMode) {
      combatFx.spawnText('Không dịch chuyển tự do ở chế độ online', new THREE.Vector3(player.position.x, player.position.y + 2.4, player.position.z), 'normal');
      return;
    }
    void teleportToRegion(id);
  },
  getViewer: () => {
    if (camMode === 'play') return { x: player.position.x, z: player.position.z, yaw: player.yaw };
    flyForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const pos = camMode === 'orbit' ? controls.target : camera.position;
    return { x: pos.x, z: pos.z, yaw: Math.atan2(flyForward.x, flyForward.z) };
  },
});

const atmoTint = new THREE.Color(0xffffff);
const atmoTarget = new THREE.Color(0xffffff);
let atmoStrength = 0;
let atmoDensity = 1;
let currentRegion: RegionId | null = '1';
let currentNation = '';

/** True ONLY when the player in play mode is standing on (or jumping above) Nghịch Thiên thành. */
function isPlayerOnFloatingIsland(): boolean {
  if (camMode !== 'play') return false;
  if (player.currentLandmarkId === FLOATING_ISLAND_ID) return true;
  const p = meshLandmarks.poseOf(FLOATING_ISLAND_ID);
  const cs = meshLandmarkStreamer.cloudState();
  return Boolean(p && cs?.revealed && player.position.y > p.y - 120);
}

function updateRegionAtmosphere(dt: number, elapsed: number): void {
  const onIsland = isPlayerOnFloatingIsland();
  const vx = camMode === 'play' ? player.position.x : camMode === 'orbit' ? controls.target.x : camera.position.x;
  const vz = camMode === 'play' ? player.position.z : camMode === 'orbit' ? controls.target.z : camera.position.z;
  const hasTile = terrainData.hasTileAtWorld(vx, vz);
  // a dungeon is its own region under the one on the map
  const below = camMode === 'play' ? dungeonRegionAt(vx, vz) : null;
  currentRegion = below ?? (hasTile ? getRegionAt(vx, vz, seed) : getMacroRegionAt(vx, vz, seed));
  const a = onIsland
    ? { color: 0xe6eef8, strength: 0.06, densityMul: 0.85 }
    : currentRegion
      ? REGIONS[currentRegion].atmosphere
      : { color: 0xdceaf5, strength: 0.15, densityMul: 1 };
  atmoTarget.setHex(a.color);
  const k = Math.min(1, dt * 0.9);
  atmoTint.lerp(atmoTarget, k);
  atmoStrength += (a.strength - atmoStrength) * k;
  atmoDensity += (a.densityMul - atmoDensity) * k;
  sky.applyRegionAtmosphere(atmoTint, atmoStrength, atmoDensity);
  currentNation = hasTile ? nationAt(vx, vz, seed) : nationAtMacro(vx, vz, seed);
  if (onIsland) {
    regionBanner.update(currentRegion, elapsed, currentNation, {
      id: FLOATING_ISLAND_ID,
      title: 'Nghịch Thiên thành',
      subtitle: 'Thánh địa trên mây — Ma lực: Cực đại',
      owner: 'Đảo bay tự do',
    });
  } else if (inAirDome(vx, camMode === 'play' ? player.position.y : camera.position.y, vz)) {
    regionBanner.update(currentRegion, elapsed, currentNation, {
      id: 'site_sea_palace',
      title: 'Cung điện Lam Ngọc',
      subtitle: 'Dưới vòm khí của Hội đồng triều — Ma lực: Cao',
      owner: 'Hải quốc Lam Ngọc',
    });
  } else {
    regionBanner.update(currentRegion, elapsed, currentNation, null);
  }
}

// --- Mini map (top-left) ---
const miniMap = new MiniMap(appEl, seed, [...layout.buildings, ...TOWNS.flatMap((t) => townFootprintsForMiniMap(t, seed))], {
  viewer: () => worldMap.viewer(),
  markers: () => {
    const out: MiniMapMarker[] = [];
    if (onlineWorldView) {
      for (const mk of onlineWorldView.getMiniMapMarkers()) out.push(mk);
    } else {
      for (const m of monsters.monsters) if (m.alive) out.push({ x: m.x, z: m.z, kind: m.isBoss ? 'boss' : 'monster' });
      for (const b of droppedBags.positions) out.push({ x: b.x, z: b.z, kind: 'bag' });
    }
    for (const n of npcs.npcs) if (n.alive) out.push({ x: n.x, z: n.z, kind: 'npc' });
    for (const n of townPeople.npcs) if (n.alive) out.push({ x: n.x, z: n.z, kind: 'npc' });
    return out;
  },
  islandView: () => {
    if (!isPlayerOnFloatingIsland()) return null;
    const pose = meshLandmarks.poseOf(FLOATING_ISLAND_ID);
    const layers = meshLandmarks.walkLayersOf(FLOATING_ISLAND_ID);
    if (!pose || !layers || layers.length === 0) return null;
    return {
      id: FLOATING_ISLAND_ID,
      name: 'Nghịch Thiên thành',
      subtitle: 'Thánh địa trên mây',
      pose,
      layers,
    };
  },
});

function updateHubVisibility(): void {
  const distToHub = Math.hypot(camera.position.x, camera.position.z);
  if (hubGroup.visible && distToHub > 2450) {
    hubGroup.visible = false;
  } else if (!hubGroup.visible && distToHub < 2250) {
    hubGroup.visible = true;
  }
}

/** 1 for a camera deep under water, where lamps burn at any hour. */
function seaDark(): number {
  return aerialPerspective.underwater ? THREE.MathUtils.clamp((aerialPerspective.waterLevel - camera.position.y - 15) / 30, 0, 1) : 0;
}

const splashVeil = document.createElement('div');
splashVeil.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:13;opacity:0;background:radial-gradient(ellipse at 50% 60%, rgba(190,236,246,0.25), rgba(120,205,228,0.75));';
appEl.appendChild(splashVeil);
let wasUnderwater = false;
let splashLeft = 0;
const mouthAt = new THREE.Vector3();
function updateUndersea(dt: number, elapsed: number): void {
  const { underwater, waterLevel } = aerialPerspective;
  const playing = camMode === 'play' && player.alive;
  const submerged = playing && player.swimming && waterOver(player.x, player.y, player.z) > SWIM.mouth;
  if (submerged) mouthAt.set(player.x + Math.sin(player.yaw) * 0.5, player.y + 1.2, player.z + Math.cos(player.yaw) * 0.5);
  undersea.update(dt, elapsed, camera, underwater, waterLevel, renderer.domElement.height, submerged ? mouthAt : null);
  underseaLife.update(elapsed, camera.position, underwater);
  const depth = underwater ? waterLevel - camera.position.y : 0;
  sunCascade.setShadowless(depth > 45, renderer);
  terrain.limitView(camera.position, depth > 6 ? 520 : Infinity);
  if (dt <= 0) return;
  if (underwater !== wasUnderwater) {
    wasUnderwater = underwater;
    if (camMode === 'play' && !transition.active) splashLeft = 0.45;
  }
  if (splashLeft > 0) {
    splashLeft = Math.max(0, splashLeft - dt);
    splashVeil.style.opacity = String((splashLeft / 0.45) ** 2 * 0.85);
  }
  const ears = underwater ? waterLevel - camera.position.y : 0;
  underwaterAudio.update(elapsed, camMode === 'play' ? ears : 0, underwater && waterOver(camera.position.x, camera.position.y, camera.position.z) <= 0);
}

const aoTintTmp = new THREE.Color();
function updateOpticsUniforms(elapsed: number): void {
  const focusDist = camera.position.distanceTo(focusTarget);
  const { underwater } = aerialPerspective;
  aoTintTmp.setHex(sky.nightFactor > 0.4 ? 0x16122c : 0x1d2438);
  post.updateOptics(elapsed, focusDist, underwater, aoTintTmp);
}

// Initial scene material patching for CSM + aerial perspective + sky rim light
materialPatcher.patchObject(scene);

// The point light count is held at the most the tier can show (all spill lights on): switching a spill light
// on or off no longer recompiles every lit shader, which stalled the frame for seconds on ANGLE / D3D11.
// One step only, so the loading compile covers it; the fillers cost a few empty light loops per pixel.
const lightBudget = new PointLightBudget(scene);
lightBudget.track(scene);
function pointLightSteps(): number[] {
  const limit = activeSpillLightLimit();
  const pools = townsAndRoads.spillLightCount + vegAndProps.spillLightCount;
  const base = lightBudget.trackedCount - pools;
  return [base + Math.min(townsAndRoads.spillLightCount, limit) + Math.min(vegAndProps.spillLightCount, limit)];
}
/** Stand-ins for materials made later in play (monster bodies, people, loot, combat effects), so their programs exist before they spawn. */
function shaderWarmupMeshes(): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.BoxGeometry(0.01, 0.01, 0.01);
  const mats: THREE.Material[] = [
    new THREE.MeshStandardMaterial(),
    new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }),
    new THREE.MeshBasicMaterial(),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false }),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }),
  ];
  for (const m of mats) {
    for (const receiveShadow of [false, true]) {
      const mesh = new THREE.Mesh(geo, m);
      mesh.receiveShadow = receiveShadow;
      g.add(mesh);
    }
  }
  return g;
}
let lightStepsKey = '';
function syncLightBudgetSteps(): void {
  const steps = pointLightSteps();
  const key = steps.join(',');
  if (key === lightStepsKey) return;
  lightStepsKey = key;
  lightBudget.setSteps(steps);
}
post.beforeRender = () => {
  syncLightBudgetSteps();
  lightBudget.update();
};

// --- Online mode (?server=<ws-url>): 30 Hz input, local prediction, reconciliation, remote view ---
let onlineBanner: HTMLDivElement | null = null;
let onlineBannerMsg: HTMLSpanElement | null = null;
let onlineReconnectBtn: HTMLButtonElement | null = null;
function updateOnlineBanner(status: OnlineStatus, detail: string): void {
  if (!onlineBanner) {
    onlineBanner = document.createElement('div');
    onlineBanner.style.cssText =
      'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:35;display:flex;align-items:center;gap:12px;' +
      "padding:10px 18px;border-radius:8px;font:600 13px 'Segoe UI',system-ui,sans-serif;" +
      'background:rgba(15,20,32,0.9);border:1px solid rgba(255,255,255,0.25);color:#fff;box-shadow:0 6px 20px rgba(0,0,0,0.5);';
    onlineBannerMsg = document.createElement('span');
    onlineReconnectBtn = document.createElement('button');
    onlineReconnectBtn.textContent = 'Kết nối lại';
    onlineReconnectBtn.style.cssText =
      'padding:4px 10px;border-radius:5px;border:1px solid rgba(255,255,255,0.35);background:rgba(255,255,255,0.14);color:#fff;cursor:pointer;font:600 12px inherit;display:none;';
    onlineReconnectBtn.addEventListener('click', () => window.location.reload());
    onlineBanner.append(onlineBannerMsg, onlineReconnectBtn);
    appEl.appendChild(onlineBanner);
  }
  if (status === 'connected') {
    onlineBanner.style.display = 'none';
  } else {
    const failed = status === 'disconnected' || status === 'error';
    onlineBanner.style.display = 'flex';
    onlineBanner.style.borderColor = failed ? 'rgba(255,95,85,0.85)' : 'rgba(255,210,122,0.55)';
    onlineBanner.style.background = failed ? 'rgba(82,18,18,0.94)' : 'rgba(15,20,32,0.9)';
    if (onlineBannerMsg) onlineBannerMsg.textContent = detail;
    if (onlineReconnectBtn) onlineReconnectBtn.style.display = failed ? 'inline-block' : 'none';
  }
}

const onlineState = isOnlineMode ? new OnlineState() : null;
const onlineWorldView: OnlineWorldView | null = onlineState
  ? new OnlineWorldView(appEl, combatFx, combatFeel, onlineState, {
      onSelfExpGained: (ev) => {
        inventory.addExp(ev.amount);
        progressHud.update(player.progress);
        if (ev.gainedLevels > 0) progressHud.showLevelUp(ev.level);
        refreshProgressDebug();
      },
      onSelfLoot: (loot) => {
        inventory.add(loot);
      },
      onSelfDamageStat: (dealt, killed, isDot) => {
        if (!isDot) player.stats.hits++;
        player.stats.totalDamage += dealt;
        if (killed) player.stats.kills++;
      },
    })
  : null;
if (onlineWorldView) {
  scene.add(onlineWorldView.group);
  onlineWorldView.spells = player.spells;
}

let onlineSession: OnlineSession | null = null;
let onlineHud: OnlineHud | null = null;
let onlineItems: OnlineItemsPanel | null = null;
/** Where terrain was last loaded around the player; a jump far from it (ferry, respawn) loads again. */
const loadedArea = { x: Infinity, z: Infinity };

function loadAreaAroundPlayer(x: number, z: number, then?: () => void): void {
  loadedArea.x = x;
  loadedArea.z = z;
  void tileLoader.ensureTilesInRadius(x, z, 2400).then(() => {
    regionLandmarks.syncLoadedTiles();
    townsAndRoads.syncLoadedTiles();
    terrain.warm(new THREE.Vector3(x, 0, z), 640);
    then?.();
  });
}

function startOnline(serverUrl: string, choice: EntryChoice): void {
  const state = onlineState!;
  const session = new OnlineSession({
    serverUrl: choice.kind === 'character' ? choice.serverUrl : serverUrl,
    name: choice.kind === 'guest' ? choice.name : undefined,
    credentials: choice.kind === 'character' ? { token: choice.token, characterId: choice.characterId } : null,
    playerSim,
    colliders: gatedColliders,
    emulation: import.meta.env.DEV ? { rttMs: devNetRttMs, jitterMs: devNetJitterMs } : { rttMs: 0, jitterMs: 0 },
    onStatusChange: (status, detail) => updateOnlineBanner(status, detail),
    onJoined: (ev) => {
      if (!isWorldTimeFrozen()) setWorldTime(ev.worldTime);
    },
    onFirstSelfSnapshot: (snap) => {
      const s = snap.selfState;
      if (!s) return;
      const loadout = loadSavedLoadout();
      if (loadout && loadout.join() !== s.caster.loadout.join()) onlineSession?.act({ kind: 'setLoadout', spells: loadout });
      loadAreaAroundPlayer(s.x, s.z, () => {
        player.showFromSim();
        setCameraMode('play');
      });
    },
  });
  session.pvp = (attackerId, targetId) => state.mayFight(attackerId, targetId, session.latestSnapshot, clock.elapsedTime);
  onlineSession = session;
  onlineHud = new OnlineHud(appEl, session, state, (x, z) => bossPresence.chestNear(x, z));
  onlineItems = new OnlineItemsPanel(appEl, state, (action) => session.act(action), () => pvpModeAt(playerSim.x, playerSim.y, playerSim.z) === 'none');
  session.connect();
  window.addEventListener('beforeunload', () => session.disconnect());
}

if (urlServerParam) {
  const serverUrl = normalizeServerUrl(urlServerParam);
  // `?name=` goes straight in as a guest.
  if (urlNameParam) startOnline(serverUrl, { kind: 'guest', name: urlNameParam });
  else new LoginPanel(appEl, serverUrl, (choice) => startOnline(serverUrl, choice));
}

/** Feeds server events to everything that shows them. */
function updateOnlineUi(session: OnlineSession, dt: number, elapsed: number): void {
  const events = session.drainEvents();
  const state = onlineState!;
  let itemsChanged = false;
  for (const ev of events) {
    state.apply(ev, elapsed);
    onlineHud?.onEvent(ev);
    if (ev.kind === 'chestAppeared') bossPresence.addChest({ id: ev.chestId, x: ev.x, y: ev.y, z: ev.z });
    if (ev.kind === 'chestGone') bossPresence.removeChest(ev.chestId, true);
    if (ev.kind === 'inventory') inventory.replace(ev.items.filter((i) => i.loc === 'bag'));
    if (ev.kind === 'inventory' || ev.kind === 'trade' || ev.kind === 'tradeEnded' || ev.kind === 'joined') itemsChanged = true;
    // The trade window needs the mouse.
    if (ev.kind === 'trade' && document.pointerLockElement) document.exitPointerLock();
  }
  if (itemsChanged) onlineItems?.refresh();
  onlineWorldView?.update(dt, elapsed, camera, session, events);
  onlineHud?.update(elapsed, camMode === 'play' && hudVisible);
  if (session.status === 'connected' && playerSim.spawned && Math.hypot(playerSim.x - loadedArea.x, playerSim.z - loadedArea.z) > 1200) {
    loadAreaAroundPlayer(playerSim.x, playerSim.z);
  }
  if (!urlTodParam) followServerSky();
}

const SKY_BY_HOUR: ReadonlyArray<readonly [fromHour: number, preset: TimeOfDay]> = [
  [0, 'dusk'],
  [5, 'dawn'],
  [8, 'noon'],
  [16, 'golden_hour'],
  [18.5, 'sunset'],
  [20, 'dusk'],
];
let serverSky: TimeOfDay | null = null;

/** Changes the sky with the server's hour. F1 still previews another one until the next change. */
function followServerSky(): void {
  if (onlineSession?.status !== 'connected') return;
  const hour = hourAt(worldTime());
  let preset = SKY_BY_HOUR[0][1];
  for (const [from, p] of SKY_BY_HOUR) if (hour >= from) preset = p;
  if (preset === serverSky) return;
  serverSky = preset;
  sky.applyTimeOfDay(preset);
}

/** Closed boss rooms right now; online they also decide which gates the prediction runs into. */
function bossFights(): readonly BossFightView[] {
  if (onlineWorldView) {
    const fights = onlineWorldView.bossFights;
    gatedColliders.closed.clear();
    for (const f of fights) gatedColliders.closed.add(f.arena);
    return fights;
  }
  return [...gatedColliders.closed].flatMap((arena) => {
    const m = worldSim.monsters.monsters.find((o) => o.alive && o.arena === BOSS_ARENAS[arena]);
    return m ? [{ arena, defId: m.def.id, level: m.level, hp: m.vitals.hp, maxHp: m.vitals.maxHp }] : [];
  });
}

function openNearbyChest(): boolean {
  const id = bossPresence.chestNear(player.position.x, player.position.z);
  if (!id) return false;
  const { x, y, z, alive } = playerSim;
  const r = worldSim.monsters.openChest(player.id, id, { x, y, z, alive });
  if ('refused' in r) {
    combatFx.spawnText(r.refused, new THREE.Vector3(x, y + 2.4, z), 'normal');
    return true;
  }
  bossPresence.removeChest(id, true);
  inventory.add(r.loot);
  r.loot.forEach((l, i) => combatFx.spawnText(lootLabel(l), new THREE.Vector3(x, y + 2.4 + 0.45 * i, z), 'heavy'));
  return true;
}

function animate(): void {
  requestAnimationFrame(animate);
  if (perfMeasuring) return;
  if (qaFreeze) {
    // Deterministic QA capture loop (only active when ?freeze=1 is explicitly passed)
    updateHubVisibility();
    npcs.updateVisibility(camera.position);
    vegAndProps.updateShadowCulling(camera.position);
    regionLandmarks.updateVisibility(camera.position, qualityManager.profile.landmarkCullDist);
    farHorizon.update(camera.position);
    if (meshLandmarks.dynamicCount > 0) {
      meshLandmarks.updateDynamic(seed, qaFixedTime, colliderGrid, true);
    }
    meshLandmarkStreamer.update(camera.position, qaFixedTime, sky.keyLightDir, sky.nightFactor);
    townsAndRoads.update(camera.position, sky.nightFactor, activeSpillLightLimit(), qaFixedTime);
    regionLandmarks.update(sky.nightFactor, qaFixedTime, Math.max(caveDark, seaDark()));
    updateRegionAtmosphere(10, qaFixedTime);
    sky.update(qaFixedTime, focusTarget, camera.position);
    aerialPerspective.update(camera.position, qaFixedTime);
    updateUndersea(0, qaFixedTime);
    updateOpticsUniforms(qaFixedTime);
    sunCascade.update();
    foliageAssets.windUniforms.uWindTime.value = qaFixedTime;
    foliageAssets.windUniforms.uSunDir.value.copy(sky.sunDir);
    water.update(qaFixedTime, sky, scene);
    if (hubGroup.visible) {
      landmarks.update(qaFixedTime, sky.nightFactor);
      vegAndProps.update(qaFixedTime, sky.nightFactor, camera.position, activeSpillLightLimit());
      atmosphere.update(qaFixedTime);
    }
    buildingKit.windowMaterial.emissiveIntensity = 0.08 + sky.nightFactor * 2.4;
    post.render();
    return;
  }
  const dt = clock.getDelta();
  const elapsed = clock.elapsedTime;
  fpsFrames++;
  fpsAccum += dt;
  if (fpsAccum >= 0.5) {
    currentFps = Math.round(fpsFrames / fpsAccum);
    fpsFrames = 0;
    fpsAccum = 0;
  }

  const safeDt = Math.min(dt, 0.1);
  if (meshLandmarks.dynamicCount > 0) {
    meshLandmarks.updateDynamic(seed, worldTime(), colliderGrid);
    player.carryOnMovingLandmarks(safeDt);
  }
  const isNight = sky.nightFactor > 0.5;
  player.spells.lightScale = 0.3 + 0.7 * sky.nightFactor;
  if (onlineSession) {
    // Online mode: NPCs are ambient scenery only (no combat); player runs 30 Hz prediction + reconciliation
    const dummyNpcTarget = {
      x: 1e9,
      y: 0,
      z: 1e9,
      radius: 0.4,
      alive: false,
      defense: 0,
      receiveHit: () => false,
    };
    npcs.update(safeDt, elapsed, camera, dummyNpcTarget);
    townPeople.update(safeDt, elapsed, camera, dummyNpcTarget, true, isNight);
    onlineSession.update(safeDt, () => player.collectInputFrame(keysDown));
    player.updateVisuals(
      safeDt,
      elapsed,
      keysDown,
      onlineSession.visualOffsetX,
      onlineSession.visualOffsetY,
      onlineSession.visualOffsetZ,
    );
    updateOnlineUi(onlineSession, safeDt, elapsed);
  } else {
    npcs.update(safeDt, elapsed, camera, player);
    townPeople.update(safeDt, elapsed, camera, player, true, isNight);
    const worldEvs = worldSim.advance(
      safeDt,
      () => ({ [player.id]: player.collectInputFrame(keysDown) }),
      buildWorldStepOptions(isNight),
    );
    dispatchWorldEvents(worldEvs, elapsed);
    player.updateVisuals(safeDt, elapsed, keysDown);
    monsters.updatePresentation(safeDt, elapsed, camera, camMode === 'play');
    if (camMode === 'play' && player.alive) {
      const back = droppedBags.pickup(player.position.x, player.position.z, elapsed);
      if (back.length) {
        inventory.add(back);
        combatFx.spawnText('Đã nhặt lại túi đồ', new THREE.Vector3(player.position.x, player.position.y + 2.4, player.position.z), 'heavy');
      }
    }
  }
  bossPresence.update(safeDt, elapsed, bossFights(), player.position, camMode === 'play' && hudVisible);
  updateCamera(dt);
  combatFeel.update(safeDt, camera, camMode === 'play' && !qaFreeze && !transition.active);
  combatFx.update(safeDt * combatFeel.fxTimeScale, camera);

  tileLoader.ensureTilesInBackground(camera.position.x, camera.position.z, 2900);
  terrain.update(camera.position);
  farHorizon.update(camera.position, 3);
  meshLandmarkStreamer.update(camera.position, worldTime(), sky.keyLightDir, sky.nightFactor);
  groundClutter.update(camera.position);
  biomeProps.update(camera.position);
  foliageAssets.windUniforms.uWindTime.value = elapsed;
  foliageAssets.windUniforms.uSunDir.value.copy(sky.sunDir);
  const builtTown = townsAndRoads.update(camera.position, sky.nightFactor, activeSpillLightLimit(), elapsed);
  regionLandmarks.update(sky.nightFactor, elapsed, Math.max(caveDark, seaDark()));
  updateCaveAir(safeDt);
  if (builtTown) {
    materialPatcher.patchObject(townsAndRoads.group);
  }
  updateHubVisibility();
  regionLandmarks.updateVisibility(camera.position, qualityManager.profile.landmarkCullDist);
  updateRegionAtmosphere(safeDt, elapsed);
  worldMap.update();
  miniMap.update(safeDt);
  sky.update(elapsed, focusTarget, camera.position);
  aerialPerspective.update(camera.position, elapsed);
  updateUndersea(safeDt, elapsed);
  updateOpticsUniforms(elapsed);
  sunCascade.update();
  water.update(elapsed, sky, scene);
  if (hubGroup.visible) {
    vegAndProps.updateShadowCulling(camera.position);
    landmarks.update(elapsed, sky.nightFactor);
    vegAndProps.update(elapsed, sky.nightFactor, camera.position, activeSpillLightLimit());
    atmosphere.update(elapsed);
  }
  buildingKit.windowMaterial.emissiveIntensity = 0.08 + sky.nightFactor * 2.4;
  renderFrame();

  const modeTag = camMode === 'fly' ? `FLY (${Math.round(flySpeed)}m/s)` : camMode === 'play' ? 'PLAY' : 'ORBIT';
  const wireTag = wireframeEnabled ? ' | WIRE' : '';
  let playTag = '';
  if (camMode === 'play') {
    const zone = queryZoneAt(player.position.x, player.position.y, player.position.z, zones);
    const s = player.stats;
    const placeLabel = isPlayerOnFloatingIsland()
      ? 'Nghịch Thiên thành'
      : (zone?.hudLabel ?? (currentRegion ? REGIONS[currentRegion].name : 'Biển cả'));
    const monsterCountHud = onlineWorldView
      ? onlineWorldView.monsterCount
      : monsters.monsters.filter((m) => m.alive).length;
    const emul = onlineSession?.currentEmulation;
    const emulTag =
      import.meta.env.DEV && onlineSession && emul && (emul.rttMs > 0 || emul.jitterMs > 0)
        ? ` | Net ${emul.rttMs}ms±${emul.jitterMs}ms (err p95=${onlineSession.getPredictionMetrics().p95ErrorM.toFixed(2)}m)`
        : '';
    const onlineTag = onlineSession
      ? ` | ONLINE (${onlineSession.playerId ?? '...'}, +${onlineWorldView?.remotePlayerCount ?? 0} người)${emulTag}`
      : '';
    playTag = ` | ${placeLabel}${onlineTag} | Combo: ${player.comboStep}/3 | Hit: ${s.hits} | Dmg: ${Math.round(s.totalDamage)} | KO: ${s.kills} | EXP: ${inventory.exp} | Quái: ${monsterCountHud}`;
    progressHud.update(player.progress);
    hpBar.fill.style.width = `${(player.vitals.hp / player.vitals.maxHp) * 100}%`;
    hpBar.label.textContent = `HP ${Math.ceil(player.vitals.hp)} / ${player.vitals.maxHp}`;
    stBar.fill.style.width = `${(player.stamina / 100) * 100}%`;
    stBar.label.textContent = `Thể lực ${Math.floor(player.stamina)}`;
    // breath shows while it matters: under water, until it is full again
    const gills = playerSim.effects.gillsLeft;
    const holding = player.breath < SWIM.breath || (player.swimming && waterOver(player.x, player.y, player.z) > SWIM.mouth);
    breathWrap.style.display = holding ? 'block' : 'none';
    if (holding) {
      breathBar.fill.style.width = `${gills > 0 ? 100 : (player.breath / SWIM.breath) * 100}%`;
      breathBar.fill.style.background = gills <= 0 && player.breath < 15 ? '#e8833a' : '#5fd0e8';
      breathBar.label.textContent = gills > 0 ? `Thở dưới nước ${Math.floor(gills / 60)}:${String(Math.floor(gills % 60)).padStart(2, '0')}` : player.breath > 0 ? `Hơi thở ${Math.ceil(player.breath)}s` : 'Hết hơi!';
    }
    const caster = player.caster;
    mpBar.fill.style.width = `${(caster.mana / caster.maxMana) * 100}%`;
    mpBar.label.textContent = `Ma năng ${Math.floor(caster.mana)} / ${caster.maxMana}`;
    spellBook.refresh();
    slotEls.forEach((el, i) => {
      const sp = caster.slots[i];
      const { form, effects } = player.sim;
      const formLeft = sp?.shift?.kind === form ? ` ${Math.ceil(effects.formLeft)}s${form === 'scout' ? ' (bấm để hủy)' : ''}` : '';
      const label = sp ? (getSpellPresentation(sp.id)?.name ?? sp.id) + formLeft : '—';
      if (el.name.textContent !== label) el.name.textContent = label;
      el.cd.style.height = `${caster.cooldownFraction(i) * 100}%`;
      const active = caster.castingSlot === i;
      const noMana = !!sp && (sp.activation === 'instant' || sp.activation === 'cast') && caster.mana < spellManaCostAtTier(sp);
      el.box.style.borderColor = active ? (caster.castReady ? '#6dff9b' : '#ffb347') : 'rgba(255,255,255,0.25)';
      el.box.style.opacity = sp ? (noMana ? '0.45' : '1') : '0.4';
    });
    const chanting = caster.chantingSpell;
    if (chanting) {
      const chantName = getSpellPresentation(chanting.id)?.name ?? chanting.id;
      castBarWrap.style.display = 'flex';
      castBarFill.style.width = `${caster.castProgress * 100}%`;
      castBarFill.style.background = caster.castReady ? '#6dff9b' : '#ff8a2a';
      castBarLabel.textContent = caster.castReady
        ? `${chantName} — Thả phím để phóng`
        : `${chantName} (${caster.castTimeLeft.toFixed(1)}s)`;
    } else {
      castBarWrap.style.display = 'none';
    }
    const locked = document.pointerLockElement === renderer.domElement;
    playHint.textContent = locked
      ? `${player.swimming ? 'WASD: Bơi theo hướng nhìn | Shift: Bơi nhanh | Space: Lên | C: Lặn xuống' : 'WASD: Di chuyển | Shift: Chạy | Space: Nhảy'} | Chuột trái / J: Đánh (3 đòn) | Chuột phải / K: Né | ${activeSpellKeyLabels}: Phép | B: Sách phép | Lăn chuột: Zoom | I: Túi đồ${onlineSession ? ' | X: Tương tác | Enter: Trò chuyện' : ''} | H: Debug | P: Thoát | Esc: Nhả chuột`
      : 'Click vào màn hình để khóa chuột và điều khiển camera | P: Thoát chế độ chơi';
  }
  hudStats.textContent =
    `FPS: ${currentFps} | Calls: ${post.lastSceneCalls} | Tris: ${post.lastSceneTris} | ` +
    `${modeTag}${wireTag}${playTag} | 1-9: Cam | Tab: Orbit/Fly | P: Play | M: Bản đồ | F1: ToD | F2: Wire | F3: HUD | F4: PNG`;
}

// Apply URL parameters ONLY if explicitly provided (no effect during normal gameplay)
if (urlShotId) {
  await jumpToShot(urlShotId, {
    tier: urlTierParam ?? undefined,
    tod: urlTodParam,
    freeze: urlFreezeParam,
    hideOverlays: urlHideHudParam,
  });
} else {
  if (urlTierParam === 'low' || urlTierParam === 'medium' || urlTierParam === 'high') {
    post.setQuality(urlTierParam);
    updateQButtons();
  }
  if (urlTodParam) {
    sky.applyTimeOfDay(urlTodParam);
  }
  if (urlBookmarkParam && Number.isFinite(urlBookmarkParam)) {
    const bm = spawns.bookmarks.find((b) => b.index === urlBookmarkParam);
    if (bm) {
      activeBookmarkName = bm.name;
      camera.fov = bm.fov ?? 46;
      camera.updateProjectionMatrix();
      camera.position.set(bm.position.x, bm.position.y, bm.position.z);
      controls.target.set(bm.target.x, bm.target.y, bm.target.z);
      camera.lookAt(controls.target);
      controls.update();
      focusTarget.copy(controls.target);
      terrain.warm(camera.position, 2700);
      farHorizon.update(camera.position);
      townsAndRoads.update(camera.position, sky.nightFactor, activeSpillLightLimit(), urlFreezeParam ? 0 : clock.elapsedTime);
      regionLandmarks.update(sky.nightFactor, urlFreezeParam ? 0 : clock.elapsedTime, Math.max(caveDark, seaDark()));
      updateHubVisibility();
      npcs.updateVisibility(camera.position);
      vegAndProps.updateShadowCulling(camera.position);
      regionLandmarks.updateVisibility(camera.position, qualityManager.profile.landmarkCullDist);
      updateCaveAir(1e3);
      materialPatcher.patchObject(scene);
      sunCascade.updateFrustums();
      sunCascade.update();
      updateOpticsUniforms(0);
    }
  }
  if (urlFreezeParam) {
    qaFreeze = true;
    qaFixedTime = 0;
  }
  if (urlHideHudParam) {
    setAllOverlaysHidden(true);
  }
}
await Promise.all([pbrLoadPromise, foliageLoadPromise]);
meshLandmarkStreamer.syncFoliageTextures();
// Compile every program now (behind the loading wait) rather than on the first frame that needs it
syncLightBudgetSteps();
await lightBudget.precompile(renderer, camera, post.sceneTarget, shaderWarmupMeshes());
qaReady = true;

animate();
