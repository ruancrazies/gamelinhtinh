/**
 * Shared TypeScript schemas for data-driven Hub City generation and collision.
 * Zero Three.js or DOM dependencies.
 */

export type ElementType = 'Hoa' | 'Thuy' | 'Loi' | 'Phong' | 'Tho';

export type BuildingStyle =
  | 'capital'
  | 'rustic'
  | 'dwarf'
  | 'elf'
  | 'orc'
  | 'goblin';

export type RoofType = 'gable' | 'hip' | 'mansard' | 'shed' | 'conical' | 'dome';

export type ZoneType =
  | 'safe_city'
  | 'duel_arena'
  | 'wild_free_pvp'
  | 'no_build'
  | 'build_plot'
  | 'zone_transfer';

export type RaceType = 'Human' | 'Dwarf' | 'Goblin' | 'Elf' | 'Orc' | 'Ogre' | 'Giant';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BuildingParams {
  id: string;
  district: string;
  style: BuildingStyle;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  width: number;
  depth: number;
  floors: number;
  wallColor: number;
  roofType: RoofType;
  roofColor: number;
  shutterColor: number;
  shutters: boolean;
  balcony: boolean;
  chimney: boolean;
  archDoor: boolean;
  arcade: boolean;
  dormers: boolean;
  awning: boolean;
  awningColor?: number;
  signboard: boolean;
  tower?: boolean;
  seed: number;
  element_tags?: ElementType[];
}

export interface LandmarkSpec {
  id: string;
  kind:
    | 'angel_statue'
    | 'castle_keep'
    | 'clock_tower'
    | 'glass_hall'
    | 'duel_arena'
    | 'windmill'
    | 'rotunda'
    | 'south_gate'
    | 'east_harbor'
    | 'smithy'
    | 'guild_hall'
    | 'guard_barracks'
    | 'vault_bank'
    | 'parterre_garden'
    | 'fountain_lake'
    | 'roundabout_fountain'
    | 'beanstalk';
  x: number;
  y: number;
  z: number;
  rotationY: number;
  radius?: number;
  width?: number;
  depth?: number;
  height?: number;
  label: string;
  element_tags: ElementType[];
}

export interface PropSpec {
  id: string;
  kind:
    | 'market_stall'
    | 'barrel'
    | 'crate'
    | 'haystack'
    | 'brazier'
    | 'torch'
    | 'anvil'
    | 'ore_cart'
    | 'stone_pile'
    | 'water_trough'
    | 'rain_barrel'
    | 'lamp_post'
    | 'bench'
    | 'planter'
    | 'horse_cart_parked'
    | 'scaffolding'
    | 'signpost'
    | 'job_board'
    | 'bounty_board'
    | 'lightning_rod'
    | 'rock_outcrop'
    | 'banner'
    | 'boat'
    | 'crane'
    | 'pergola'
    | 'herb_bed';
  x: number;
  y: number;
  z: number;
  rotationY: number;
  scale?: number;
  label?: string;
  colorVariant?: number;
  element_tags: ElementType[];
}

export interface PlotSpec {
  id: string;
  plotNumber: number;
  kind: 'housing_plot' | 'shop_stall_plot' | 'construction_site';
  x: number;
  y: number;
  z: number;
  rotationY: number;
  width: number;
  depth: number;
  label: string;
  element_tags: ElementType[];
}

export interface BuntingSpec {
  id: string;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  element_tags: ElementType[];
}

export interface TreeSpec {
  id: string;
  x: number;
  y: number;
  z: number;
  variant: 0 | 1 | 2 | 3;
  scale: number;
  isHero?: boolean;
}

export interface DistrictSpec {
  id: string;
  name: string;
  description: string;
  center: Vec3;
  radius: number;
  color: string;
}

export interface WaypointNode {
  id: string;
  x: number;
  y: number;
  z: number;
  neighbors: string[];
  waitHere?: boolean;
}

export interface CityLayoutData {
  seed: number;
  maxPlayersPerZone: number;
  districts: DistrictSpec[];
  buildings: BuildingParams[];
  landmarks: LandmarkSpec[];
  props: PropSpec[];
  plots: PlotSpec[];
  buntings: BuntingSpec[];
  trees: TreeSpec[];
  waypoints: WaypointNode[];
}

export interface ZoneVolume {
  id: string;
  name: string;
  hudLabel: string;
  type: ZoneType;
  pvpMode: 'none' | 'consensual' | 'free';
  priority: number;
  shape: 'box' | 'cylinder';
  x: number;
  y: number;
  z: number;
  width?: number;
  height: number;
  depth?: number;
  radius?: number;
}

export interface ZonesData {
  maxPlayersPerZone: number;
  zones: ZoneVolume[];
}

export interface SpawnPoint {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  rotationY: number;
}

export interface CameraBookmark {
  index: number;
  name: string;
  position: Vec3;
  target: Vec3;
  fov?: number;
}

export interface SpawnsData {
  spawns: SpawnPoint[];
  bookmarks: CameraBookmark[];
}

export interface ColliderBox {
  id: string;
  kind: 'box';
  x: number;
  y: number;
  z: number;
  halfW: number;
  halfH: number;
  halfD: number;
  rotationY: number;
  tag?: string;
}

export interface ColliderCylinder {
  id: string;
  kind: 'cylinder';
  x: number;
  y: number;
  z: number;
  radius: number;
  halfH: number;
  tag?: string;
}

export type ColliderPrimitive = ColliderBox | ColliderCylinder;

export interface CollisionData {
  seed: number;
  colliders: ColliderPrimitive[];
  heightfield: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    step: number;
    cols: number;
    rows: number;
    heights: number[];
  };
}
