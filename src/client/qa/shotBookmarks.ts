/**
 * Fixed camera bookmarks for Phase 0 baseline & Phase 1-10 visual regression checks.
 *
 * Renderer-agnostic: depends only on pure `@shared` terrain queries and constants so it
 * survives the full rendering & terrain rebuild without changes to bookmark semantics.
 * Ground-based heights are stored as offsets from terrain or water level, while floating
 * airborne landmarks (S2 Nghịch Thiên thành) use a fixed `absolute` world altitude (1100 m).
 */
import { DEFAULT_SEED } from '@shared/constants';
import type { RegionId } from '@shared/regions';
import { getTerrainHeight } from '@shared/terrainMath';
import { SEA_LEVEL } from '@shared/worldTerrain';
import { V2_SHOT_ANCHORS } from '@shared/worldShapeV2';

export type ShotId = 'S1' | 'S1_19' | 'S2' | 'S3';
export type ShotHeightMode = 'groundOffset' | 'waterOffset' | 'absolute';
export type ShotTimeOfDay = 'golden_hour' | 'noon' | 'sunset' | 'twilight' | 'dusk' | 'dawn';
export type ShotQualityTier = 'low' | 'medium' | 'high';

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
    label: 'S2 — Nghịch Thiên Thành (Bình minh)',
    description:
      'Nhìn từ xa (~2,03 km) lúc bình minh (preset `dawn` thật từ Pha 2A) về vị trí đảo bay Nghịch Thiên thành tại cao độ tuyệt đối cố định y = 1100 m với bầu trời thoáng xung quanh.',
    region: '1',
    position: {
      x: V2_SHOT_ANCHORS.s2Cam.x,
      z: V2_SHOT_ANCHORS.s2Cam.z,
      heightMode: 'groundOffset',
      heightOffset: V2_SHOT_ANCHORS.s2Cam.groundOffset,
    },
    target: {
      x: V2_SHOT_ANCHORS.s2Island.x,
      z: V2_SHOT_ANCHORS.s2Island.z,
      heightMode: 'absolute',
      heightOffset: V2_SHOT_ANCHORS.s2Island.absY,
    },
    fov: 48,
    timeOfDay: 'dawn',
    fallbackTimeOfDay: 'dawn',
    seed: DEFAULT_SEED,
    qualityTier: 'high',
    fixedClockSeconds: 0,
    provisionalLandmark: {
      name: 'Nghịch Thiên Thành (đảo bay — dự kiến Pha 7)',
      region: '5',
      centerX: V2_SHOT_ANCHORS.s2Island.x,
      centerZ: V2_SHOT_ANCHORS.s2Island.z,
      heightOffsetFromGround: 750.0,
      fixedAbsoluteY: V2_SHOT_ANCHORS.s2Island.absY,
      approxWidthMeters: 400,
      approxHeightMeters: 250,
      note: 'Cao độ tuyệt đối cố định y = 1100 m trên thung lũng [5]/[4] (~345 m nền -> thoáng ~755 m bầu trời); khoảng cách camera S2 ~2,03 km nên toàn bộ khối đảo 400 m nằm gọn trong khung hình.',
    },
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

export function resolveShotPose(shot: ShotBookmark, seed = shot.seed): ResolvedShotPose {
  const cam = resolvePointY(shot.position, seed);
  const tgt = resolvePointY(shot.target, seed);
  const dx = shot.target.x - shot.position.x;
  const dy = tgt.y - cam.y;
  const dz = shot.target.z - shot.position.z;
  const dist = Math.hypot(dx, dy, dz) || 1;
  const horiz = Math.hypot(dx, dz) || 1;
  const pitchDeg = (Math.atan2(dy, horiz) * 180) / Math.PI;
  return {
    position: [shot.position.x, cam.y, shot.position.z],
    target: [shot.target.x, tgt.y, shot.target.z],
    lookDirection: [dx / dist, dy / dist, dz / dist],
    distance: dist,
    pitchDeg,
    cameraGroundY: cam.groundY,
    targetGroundY: tgt.groundY,
    cameraDepthBelowWater: SEA_LEVEL - cam.y,
  };
}
