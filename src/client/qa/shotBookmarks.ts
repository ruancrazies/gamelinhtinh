/**
 * Fixed camera bookmarks for Phase 0 baseline & Phase 1-10 visual regression checks.
 *
 * Renderer-agnostic: depends only on pure `@shared` terrain queries and constants so it
 * survives the full rendering & terrain rebuild without changes to bookmark semantics.
 * Ground-based heights are stored as offsets from terrain or water level, while floating
 * airborne landmarks (S2 Nghịch Thiên thành) use a fixed `absolute` world altitude (1100 m).
 */
import { DEFAULT_SEED } from '@shared/constants';
import { islandPose } from '@shared/floatingIsland';
import { landmarkToWorld } from '@shared/meshLandmarks';
import type { RegionId } from '@shared/regions';
import { getTerrainHeight } from '@shared/terrainMath';
import { SEA_LEVEL } from '@shared/worldTerrain';
import { V2_SHOT_ANCHORS } from '@shared/worldShapeV2';

export type ShotId = 'S1' | 'S1_19' | 'S2' | 'S2_eye' | 'S3';
export type ShotHeightMode = 'groundOffset' | 'waterOffset' | 'absolute';
export type ShotTimeOfDay = 'golden_hour' | 'noon' | 'sunset' | 'twilight' | 'dusk' | 'dawn';
export type ShotQualityTier = 'low' | 'medium' | 'high';

/** Fixed deterministic worldTime (seconds) used by `S2` & `S2_eye` bookmarks so Nghịch Thiên thành sits above Thiết Sơn `[4]` foothills seen from open Thảo Nguyên `[11]` at median clearance (~1,177 m). */
export const S2_FIXED_ISLAND_TIME = 80160;

export interface ShotPointSpec {
  x: number;
  z: number;
  heightMode: ShotHeightMode;
  /**
   * Offset in metres above terrain (`groundOffset`), relative to `SEA_LEVEL` (`waterOffset`,
   * negative = underwater), or fixed world Y (`absolute`, e.g. floating island altitude).
   */
  heightOffset: number;
}

export interface ProvisionalLandmarkSpec {
  name: string;
  region: RegionId;
  centerX: number;
  centerZ: number;
  /** Fixed absolute altitude (when `fixedAbsoluteY` is set) or offset above terrain. */
  heightOffsetFromGround: number;
  fixedAbsoluteY?: number;
  /** Approximate horizontal footprint width in metres (used to verify camera framing). */
  approxWidthMeters: number;
  /** Optional approximate vertical extent in metres. */
  approxHeightMeters?: number;
  note: string;
}

export interface ShotBookmark {
  id: ShotId;
  label: string;
  description: string;
  region: RegionId;
  position: ShotPointSpec;
  target: ShotPointSpec;
  fov: number;
  /** Desired logical time of day (all 6 presets including `twilight` and `dawn` supported). */
  timeOfDay: ShotTimeOfDay;
  /** Fallback preset kept for backwards compatibility with legacy renderers. */
  fallbackTimeOfDay: 'golden_hour' | 'noon' | 'sunset' | 'twilight' | 'dusk' | 'dawn';
  seed: number;
  qualityTier: ShotQualityTier;
  /** Fixed simulation clock (seconds) used when QA determinism freeze is active. */
  fixedClockSeconds: number;
  /**
   * Optional fixed `worldTime()` (seconds) for moving-island bookmarks (`S2`, `S2_eye`).
   * Jumping to this bookmark freezes `worldClock` at this exact instant so the shot is 100% repeatable.
   */
  islandTimeSeconds?: number;
  /** Optional camera position in island-local space (used when `islandTimeSeconds` is set, e.g. `S2_eye`). */
  islandLocalPosition?: readonly [number, number, number];
  /** Optional look-at target in island-local space (used when `islandTimeSeconds` is set, e.g. `S2`, `S2_eye`). */
  islandLocalTarget?: readonly [number, number, number];
  /** Optional flag for secondary comparison shots (not scored in SCORECARD.md). */
  isSecondary?: boolean;
  provisionalLandmark?: ProvisionalLandmarkSpec;
}

export interface ResolvedShotPose {
  position: [number, number, number];
  target: [number, number, number];
  lookDirection: [number, number, number];
  distance: number;
  pitchDeg: number;
  cameraGroundY: number;
  targetGroundY: number;
  cameraDepthBelowWater: number;
}

export const SHOT_BOOKMARKS: readonly ShotBookmark[] = [
  {
    id: 'S1',
    label: 'S1 — Thảo Nguyên Huyết Nguyệt [11]',
    description:
      'Shot S1 chính tại vùng [11] ngay sau hoàng hôn (`twilight`, cao 2 m trên mặt đất), nhìn về Làng Trại Chiến Mã với ánh cửa sổ ấm và hai tầng núi Thiết Sơn [4] tím lạnh phía sau.',
    region: '11',
    position: {
      x: V2_SHOT_ANCHORS.s1Cam.x,
      z: V2_SHOT_ANCHORS.s1Cam.z,
      heightMode: 'groundOffset',
      heightOffset: V2_SHOT_ANCHORS.s1Cam.groundOffset,
    },
    target: {
      x: V2_SHOT_ANCHORS.s1Tgt.x,
      z: V2_SHOT_ANCHORS.s1Tgt.z,
      heightMode: 'groundOffset',
      heightOffset: V2_SHOT_ANCHORS.s1Tgt.groundOffset,
    },
    fov: 46,
    timeOfDay: 'twilight',
    fallbackTimeOfDay: 'twilight',
    seed: DEFAULT_SEED,
    qualityTier: 'high',
    fixedClockSeconds: 0,
  },
  {
    id: 'S1_19',
    label: 'S1 phụ — Sa Mạc Cát Đỏ [19]',
    description: 'Shot phụ (không chấm điểm) đứng trên cồn cát khô đảo Sa Mạc Cát Đỏ [19] lúc hoàng hôn nhìn về Kim Tự Tháp Cát Đỏ.',
    region: '19',
    position: {
      x: 450,
      z: 7600,
      heightMode: 'groundOffset',
      heightOffset: 6.0,
    },
    target: {
      x: 1152,
      z: 8201,
      heightMode: 'groundOffset',
      heightOffset: 24.0,
    },
    fov: 46,
    timeOfDay: 'sunset',
    fallbackTimeOfDay: 'sunset',
    seed: DEFAULT_SEED,
    qualityTier: 'high',
    fixedClockSeconds: 0,
    isSecondary: true,
  },
  {
    id: 'S2',
    label: 'S2 — Nghịch Thiên Thành (Bình minh — mặt đất)',
    description:
      'Góc mặt đất cố định thời điểm (t = 80160 s, freezeWorldTime) từ Thảo Nguyên Huyết Nguyệt [11] nhìn qua dãy núi Thiết Sơn [4] lúc bình minh: thấy đám mây ma lực che phủ Nghịch Thiên thành (cao ~1.177 m trên đỉnh núi) hòa cùng các đám mây tích thường trên bầu trời, tiền cảnh cỏ bụi/sỏi PBR và nhiều lớp núi xa có khí quyển phân tầng.',
    region: '11',
    position: {
      x: 8050,
      z: -1920,
      heightMode: 'groundOffset',
      heightOffset: 4.5,
    },
    target: {
      x: 7748,
      z: -4255,
      heightMode: 'absolute',
      heightOffset: 1500,
    },
    islandTimeSeconds: S2_FIXED_ISLAND_TIME,
    islandLocalTarget: [0, -340, 0],
    fov: 50,
    timeOfDay: 'dawn',
    fallbackTimeOfDay: 'dawn',
    seed: DEFAULT_SEED,
    qualityTier: 'high',
    fixedClockSeconds: S2_FIXED_ISLAND_TIME,
  },
  {
    id: 'S2_eye',
    label: 'S2_eye — Nghịch Thiên Thành (Trong Mắt bão)',
    description:
      'Góc bên trong Mắt bão cố định cùng thời điểm (t = 80160 s, freezeWorldTime) lúc nắng vàng (`golden_hour`): lộ toàn cảnh thành Gothic trắng–vàng từ cầu lớn, Cổng Chính hoa hồng 12 nan, thác chảy ngược tới trọn đỉnh Tháp Chuông & vòng rune, bao quanh bởi tường mây bão 360° dưới bầu trời mở.',
    region: '4',
    position: {
      x: 7748,
      z: -4255,
      heightMode: 'absolute',
      heightOffset: 1795,
    },
    target: {
      x: 7748,
      z: -4255,
      heightMode: 'absolute',
      heightOffset: 1840,
    },
    islandTimeSeconds: S2_FIXED_ISLAND_TIME,
    islandLocalPosition: [180, 74, 305],
    islandLocalTarget: [0, 122, -25],
    fov: 56,
    timeOfDay: 'golden_hour',
    fallbackTimeOfDay: 'golden_hour',
    seed: DEFAULT_SEED,
    qualityTier: 'high',
    fixedClockSeconds: S2_FIXED_ISLAND_TIME,
    isSecondary: true,
  },
  {
    id: 'S3',
    label: 'S3 — Cung Điện Đáy Biển [6]',
    description:
      'Dưới nước vùng [6] Biển Lam Ngọc ở độ sâu 58 m, cách vị trí dự kiến Cung điện đáy biển ~123 m và nhìn hơi chếch xuống rãnh biển ~97 m.',
    region: '6',
    position: {
      x: V2_SHOT_ANCHORS.s3Cam.x,
      z: V2_SHOT_ANCHORS.s3Cam.z,
      heightMode: 'waterOffset',
      heightOffset: V2_SHOT_ANCHORS.s3Cam.waterOffset,
    },
    target: {
      x: V2_SHOT_ANCHORS.s3Palace.x,
      z: V2_SHOT_ANCHORS.s3Palace.z,
      heightMode: 'groundOffset',
      heightOffset: 18.0,
    },
    fov: 52,
    timeOfDay: 'noon',
    fallbackTimeOfDay: 'noon',
    seed: DEFAULT_SEED,
    qualityTier: 'high',
    fixedClockSeconds: 0,
    provisionalLandmark: {
      name: 'Cung Điện Đáy Biển (dự kiến Pha 8)',
      region: '6',
      centerX: V2_SHOT_ANCHORS.s3Palace.x,
      centerZ: V2_SHOT_ANCHORS.s3Palace.z,
      heightOffsetFromGround: 18.0,
      approxWidthMeters: 160,
      approxHeightMeters: 55,
      note: 'Tọa độ rãnh biển bảo lưu vùng [6] (sâu ~97 m dưới SEA_LEVEL = -0,6 m, nằm trong ngưỡng 60–120 m), cách site_coral_towers (-14976, -55) ~1,13 km nên giữ nguyên site_coral_towers trên thềm san hô -12 m.',
    },
  },
];

export function getShotBookmark(id: string): ShotBookmark | undefined {
  return SHOT_BOOKMARKS.find((b) => b.id.toLowerCase() === id.toLowerCase());
}

export function resolvePointY(pt: ShotPointSpec, seed: number): { y: number; groundY: number } {
  const groundY = getTerrainHeight(pt.x, pt.z, seed);
  if (pt.heightMode === 'absolute') {
    return { y: pt.heightOffset, groundY };
  }
  if (pt.heightMode === 'waterOffset') {
    return { y: SEA_LEVEL + pt.heightOffset, groundY };
  }
  return { y: groundY + pt.heightOffset, groundY };
}

/** Computes camera and target horizontal XZ without touching 4 m terrain tiles (safe to call before tile preload). */
export function resolveShotXZ(
  shot: ShotBookmark,
  seed = shot.seed,
): { camX: number; camZ: number; tgtX: number; tgtZ: number } {
  const iPose = shot.islandTimeSeconds !== undefined ? islandPose(seed, shot.islandTimeSeconds) : null;
  let camX = shot.position.x;
  let camZ = shot.position.z;
  if (iPose && shot.islandLocalPosition) {
    const w = landmarkToWorld(iPose, shot.islandLocalPosition[0], shot.islandLocalPosition[1], shot.islandLocalPosition[2]);
    camX = w.x;
    camZ = w.z;
  }
  let tgtX = shot.target.x;
  let tgtZ = shot.target.z;
  if (iPose && shot.islandLocalTarget) {
    const w = landmarkToWorld(iPose, shot.islandLocalTarget[0], shot.islandLocalTarget[1], shot.islandLocalTarget[2]);
    tgtX = w.x;
    tgtZ = w.z;
  }
  return { camX, camZ, tgtX, tgtZ };
}

export function resolveShotPose(shot: ShotBookmark, seed = shot.seed): ResolvedShotPose {
  const iPose = shot.islandTimeSeconds !== undefined ? islandPose(seed, shot.islandTimeSeconds) : null;
  let camX = shot.position.x;
  let camY: number;
  let camZ = shot.position.z;
  let camGroundY: number;
  if (iPose && shot.islandLocalPosition) {
    const w = landmarkToWorld(iPose, shot.islandLocalPosition[0], shot.islandLocalPosition[1], shot.islandLocalPosition[2]);
    camX = w.x;
    camY = w.y;
    camZ = w.z;
    camGroundY = getTerrainHeight(camX, camZ, seed);
  } else {
    const cam = resolvePointY(shot.position, seed);
    camY = cam.y;
    camGroundY = cam.groundY;
  }

  let tgtX = shot.target.x;
  let tgtY: number;
  let tgtZ = shot.target.z;
  let tgtGroundY: number;
  if (iPose && shot.islandLocalTarget) {
    const w = landmarkToWorld(iPose, shot.islandLocalTarget[0], shot.islandLocalTarget[1], shot.islandLocalTarget[2]);
    tgtX = w.x;
    tgtY = w.y;
    tgtZ = w.z;
    tgtGroundY = getTerrainHeight(tgtX, tgtZ, seed);
  } else {
    const tgt = resolvePointY(shot.target, seed);
    tgtY = tgt.y;
    tgtGroundY = tgt.groundY;
  }

  const dx = tgtX - camX;
  const dy = tgtY - camY;
  const dz = tgtZ - camZ;
  const dist = Math.hypot(dx, dy, dz) || 1;
  const horiz = Math.hypot(dx, dz) || 1;
  const pitchDeg = (Math.atan2(dy, horiz) * 180) / Math.PI;
  return {
    position: [camX, camY, camZ],
    target: [tgtX, tgtY, tgtZ],
    lookDirection: [dx / dist, dy / dist, dz / dist],
    distance: dist,
    pitchDeg,
    cameraGroundY: camGroundY,
    targetGroundY: tgtGroundY,
    cameraDepthBelowWater: SEA_LEVEL - camY,
  };
}
