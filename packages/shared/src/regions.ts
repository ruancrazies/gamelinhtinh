/**
 * World regions of the continent Aurelia (GDD Part 2, sections 2, 3, 7, 12).
 * Pure data + tiny helpers — no 'three', no DOM — so a future server can reuse it.
 * Every name is a placeholder from the GDD ("tên tạm").
 */
import type { ElementType } from './types.ts';

export type RegionId =
  | '1' | '2' | '3' | '4' | '5' | '6' | '6b' | '7' | '8' | '9' | '10'
  | '11' | '12' | '13' | '14' | '15' | '16' | '17' | '18' | '19' | '20' | '21';

/** `Di` = Dị nguyên (Huyễn thuật, Nguyền rủa, Tử linh, Tinh thần). */
export type RegionElement = ElementType | 'Di';
export type ManaDensity = 'thap' | 'trung_binh' | 'cao' | 'rat_cao';
export type RegionLayer = 'surface' | 'sea' | 'underground';

export interface RegionDef {
  id: RegionId;
  name: string;
  /** Main races (Vietnamese names as in the GDD). */
  races: string[];
  elements: RegionElement[];
  mana: ManaDensity;
  layer: RegionLayer;
  /** Nation ids (see NATIONS) governing the region; empty = tribes / no state. */
  nations: string[];
  /** One-line flavour used by the map tooltip. */
  blurb: string;
  /** Colour used on the world map and as a fallback ground tint. */
  accent: number;
  /** Monster hazard tier range (GDD 10.2: mana density drives monster strength). */
  monsterTier: [number, number];
  /** Per-region atmosphere: fog tint (0..1 strength) and density multiplier. */
  atmosphere: { color: number; strength: number; densityMul: number };
}

export const MANA_LABEL: Record<ManaDensity, string> = {
  thap: 'Thấp',
  trung_binh: 'Trung bình',
  cao: 'Cao',
  rat_cao: 'Rất cao',
};

export const ELEMENT_LABEL: Record<RegionElement, string> = {
  Hoa: 'Hỏa',
  Thuy: 'Thủy',
  Loi: 'Lôi',
  Phong: 'Phong',
  Tho: 'Thổ',
  Di: 'Dị nguyên',
};

const TIER_BY_MANA: Record<ManaDensity, [number, number]> = {
  thap: [1, 3],
  trung_binh: [2, 5],
  cao: [4, 7],
  rat_cao: [7, 9], // GDD 10.3: "Rất cao" regions host tier 7+ monsters
};

function region(r: Omit<RegionDef, 'monsterTier'> & { monsterTier?: [number, number] }): RegionDef {
  return { ...r, monsterTier: r.monsterTier ?? TIER_BY_MANA[r.mana] };
}

export const REGIONS: Record<RegionId, RegionDef> = {
  '1': region({
    id: '1', name: 'Đồng Bằng Hoàng Kim', races: ['Nhân loại', 'Thú nhân'], elements: ['Tho', 'Thuy'], mana: 'trung_binh',
    layer: 'surface', nations: ['valdoria', 'lumen', 'mercato'], accent: 0xd9c25a,
    blurb: 'Trái tim của loài người: đồng lúa vàng, thành thị và Hub City.',
    atmosphere: { color: 0xffffff, strength: 0, densityMul: 1 },
  }),
  '2': region({
    id: '2', name: 'Rừng Thế Giới Thụ', races: ['Tinh linh'], elements: ['Phong', 'Thuy'], mana: 'cao',
    layer: 'surface', nations: ['sylvaris'], accent: 0x2f9a58,
    blurb: 'Khu rừng cổ quanh Thế Giới Thụ, nơi Tinh linh sinh sống.',
    atmosphere: { color: 0xa6e0c0, strength: 0.35, densityMul: 1.25 },
  }),
  '3': region({
    id: '3', name: 'Vực Hoàng Hôn', races: ['Hắc tinh linh'], elements: ['Tho', 'Di'], mana: 'cao',
    layer: 'underground', nations: [], accent: 0x6a3f8f,
    blurb: 'Hệ hang động khổng lồ dưới Rừng Thế Giới Thụ và Thiết Sơn (tầng ngầm, chưa có).',
    atmosphere: { color: 0x6a4a9a, strength: 0.5, densityMul: 1.5 },
  }),
  '4': region({
    id: '4', name: 'Thiết Sơn', races: ['Người lùn'], elements: ['Hoa', 'Tho'], mana: 'trung_binh',
    layer: 'surface', nations: ['thiet_son'], accent: 0x8a7a6a,
    blurb: 'Dãy núi sắt với những thành phố trong lòng núi của Người lùn.',
    atmosphere: { color: 0xc9b8a8, strength: 0.25, densityMul: 1.1 },
  }),
  '5': region({
    id: '5', name: 'Đỉnh Thiên Trụ', races: ['Người khổng lồ'], elements: ['Loi', 'Phong'], mana: 'rat_cao',
    layer: 'surface', nations: ['thien_tru'], accent: 0x9aa4c0,
    blurb: 'Những đỉnh núi xuyên mây, nơi sấm sét không bao giờ tắt.',
    atmosphere: { color: 0xcfe0ff, strength: 0.3, densityMul: 0.85 },
  }),
  '6': region({
    id: '6', name: 'Biển Lam Ngọc', races: ['Người cá'], elements: ['Thuy'], mana: 'cao',
    layer: 'sea', nations: ['lam_ngoc'], accent: 0x2fb5c9,
    blurb: 'Vùng biển phía tây với các rạn san hô và thành phố dưới đáy biển.',
    atmosphere: { color: 0xbfeaf0, strength: 0.2, densityMul: 1 },
  }),
  '6b': region({
    id: '6b', name: 'Vịnh Đá Ngầm Ca', races: ['Mỹ nhân ngư'], elements: ['Thuy', 'Di'], mana: 'cao',
    layer: 'sea', nations: [], accent: 0x4a8fd6,
    blurb: 'Vịnh đá ngầm phía tây nam, nơi tiếng hát vang lên trên mặt nước.',
    atmosphere: { color: 0xc8d8f0, strength: 0.3, densityMul: 1.3 },
  }),
  '7': region({
    id: '7', name: 'Thảo Nguyên Hoang Dã', races: ['Thú nhân'], elements: ['Phong', 'Tho'], mana: 'thap',
    layer: 'surface', nations: ['nanh_vang'], accent: 0xb7c45a,
    blurb: 'Đồng cỏ bao la của các bộ lạc và Vương quốc Nanh Vàng.',
    atmosphere: { color: 0xf0e4b0, strength: 0.15, densityMul: 0.9 },
  }),
  '8': region({
    id: '8', name: 'Đầm Lầy Vảy Xanh', races: ['Người thằn lằn'], elements: ['Thuy', 'Tho'], mana: 'trung_binh',
    layer: 'surface', nations: [], accent: 0x5b7a3a,
    blurb: 'Đầm lầy ẩm nhiệt đới với đền thờ trên các đảo giữa đầm.',
    atmosphere: { color: 0x9db87a, strength: 0.5, densityMul: 2.0 },
  }),
  '9': region({
    id: '9', name: 'Vách Gió Hú', races: ['Người chim'], elements: ['Phong', 'Loi'], mana: 'trung_binh',
    layer: 'surface', nations: [], accent: 0xb9c8a0,
    blurb: 'Các vách đá cao trong gió, nơi Người chim làm tổ.',
    atmosphere: { color: 0xc8e2ff, strength: 0.2, densityMul: 0.9 },
  }),
  '10': region({
    id: '10', name: 'Vùng Đất Cháy', races: ['Ác ma'], elements: ['Hoa', 'Di'], mana: 'rat_cao',
    layer: 'surface', nations: ['ashkar'], accent: 0xc2442a,
    blurb: 'Vùng núi lửa và đất khô cằn của Triều đình Ashkar.',
    atmosphere: { color: 0xd0503a, strength: 0.55, densityMul: 1.8 },
  }),
  '11': region({
    id: '11', name: 'Thảo Nguyên Huyết Nguyệt', races: ['Orc'], elements: ['Hoa', 'Phong'], mana: 'thap',
    layer: 'surface', nations: ['huyet_nguyet'], accent: 0xb0733d,
    blurb: 'Bình nguyên đỏ của các bộ tộc Orc và chiến mã.',
    atmosphere: { color: 0xe3a58a, strength: 0.3, densityMul: 1.1 },
  }),
  '12': region({
    id: '12', name: 'Cao Nguyên Đá Vụn', races: ['Quỷ khổng lồ (Ogre)'], elements: ['Tho'], mana: 'thap',
    layer: 'surface', nations: ['huyet_nguyet'], accent: 0xa59b8a,
    blurb: 'Cao nguyên đá vụn với hầm mỏ và hang động của Ogre.',
    atmosphere: { color: 0xbdb7b0, strength: 0.25, densityMul: 1 },
  }),
  '13': region({
    id: '13', name: 'Rừng Sương Mù', races: ['Troll'], elements: ['Thuy', 'Tho'], mana: 'trung_binh',
    layer: 'surface', nations: [], accent: 0x3c6b48,
    blurb: 'Rừng ẩm đầy sương, cầu đá và những Troll canh cầu thu phí.',
    atmosphere: { color: 0xdfe6ea, strength: 0.65, densityMul: 3.0 },
  }),
  '14': region({
    id: '14', name: 'Quần Đảo Hồng Nguyệt', races: ['Quỷ Oni'], elements: ['Hoa', 'Loi'], mana: 'cao',
    layer: 'sea', nations: [], accent: 0xd0507a,
    blurb: 'Các đảo núi lửa ngoài Đông Hải của võ sĩ Oni.',
    atmosphere: { color: 0xf0b8c8, strength: 0.3, densityMul: 1.1 },
  }),
  '15': region({
    id: '15', name: 'Bờ Đông', races: ['Đa chủng tộc'], elements: ['Thuy'], mana: 'thap',
    layer: 'surface', nations: ['mercato'], accent: 0x6aa8c8,
    blurb: 'Cảng trung lập: nơi mọi chủng tộc gặp gỡ và nhận nhiệm vụ.',
    atmosphere: { color: 0xcfe8f5, strength: 0.2, densityMul: 1 },
  }),
  '16': region({
    id: '16', name: 'Mê Cung Đồng Hoang', races: ['Goblin'], elements: ['Tho'], mana: 'thap',
    layer: 'underground', nations: [], accent: 0x7a6a3a,
    blurb: 'Mê cung hầm ngầm của Goblin: trạm buôn ở cửa, quái vật ở sâu bên trong.',
    atmosphere: { color: 0x7a6a3a, strength: 0.4, densityMul: 1.5 },
  }),
  '17': region({
    id: '17', name: 'Băng Nguyên Cực Bắc', races: ['Người tuyết (Yeti, Ymir)'], elements: ['Thuy', 'Phong'], mana: 'cao',
    layer: 'surface', nations: ['bang_ha'], accent: 0xdcecf8,
    blurb: 'Băng giá quanh năm, nơi bộ lạc Yeti du mục theo đàn thú băng.',
    atmosphere: { color: 0xe3f2ff, strength: 0.5, densityMul: 1.6 },
  }),
  '18': region({
    id: '18', name: 'Hồ Gương Bạc', races: ['Nhân loại', 'Tinh linh'], elements: ['Thuy', 'Phong'], mana: 'trung_binh',
    layer: 'surface', nations: ['valdoria', 'sylvaris'], accent: 0x78b8a8,
    blurb: 'Hồ lớn phẳng như gương, ranh giới căng thẳng giữa người và Tinh linh.',
    atmosphere: { color: 0xcfe3f5, strength: 0.2, densityMul: 1.1 },
  }),
  '19': region({
    id: '19', name: 'Sa Mạc Cát Đỏ', races: ['Nhân loại', 'Thú nhân'], elements: ['Hoa', 'Tho'], mana: 'thap',
    layer: 'surface', nations: ['valdoria', 'nanh_vang'], accent: 0xd0743d,
    blurb: 'Sa mạc cát đỏ với ốc đảo của Nanh Vàng.',
    atmosphere: { color: 0xf0c890, strength: 0.45, densityMul: 1.4 },
  }),
  '20': region({
    id: '20', name: 'Rừng Mưa Lục Bảo', races: ['Thú nhân'], elements: ['Thuy', 'Phong'], mana: 'cao',
    layer: 'surface', nations: ['luc_bao'], accent: 0x2f8a3f,
    blurb: 'Rừng nhiệt đới rậm rạp của các bộ lạc Thú nhân.',
    atmosphere: { color: 0xb8e0b0, strength: 0.4, densityMul: 1.6 },
  }),
  '21': region({
    id: '21', name: 'Bán Đảo Kiếm Gãy', races: ['Nhân loại', 'Orc'], elements: ['Tho', 'Loi'], mana: 'trung_binh',
    layer: 'surface', nations: ['kiem_gay'], accent: 0x7f9a63,
    blurb: 'Bán đảo biên giới đầy mỏ khoáng, nơi người và Orc tranh nhau.',
    atmosphere: { color: 0xb8c0d0, strength: 0.25, densityMul: 1.1 },
  }),
};

export const REGION_LIST: RegionDef[] = Object.values(REGIONS);

export interface NationDef {
  id: string;
  name: string;
  rulers: string;
  government: string;
  deity?: string;
}

export const NATIONS: Record<string, NationDef> = {
  valdoria: { id: 'valdoria', name: 'Đế quốc Valdoria', rulers: 'Nhân loại', government: 'Đế quốc, hoàng đế' },
  lumen: { id: 'lumen', name: 'Thánh quốc Lumen', rulers: 'Nhân loại', government: 'Giáo hội', deity: 'Cả ngũ thần' },
  mercato: { id: 'mercato', name: 'Công quốc Mercato', rulers: 'Nhân loại', government: 'Thương hội thành bang' },
  sylvaris: { id: 'sylvaris', name: 'Vương quốc Sylvaris', rulers: 'Tinh linh', government: 'Quân chủ, hội đồng trưởng lão', deity: 'Phong Thần, Thủy Thần' },
  thiet_son: { id: 'thiet_son', name: 'Liên minh Thiết Sơn', rulers: 'Người lùn', government: 'Liên minh thị tộc', deity: 'Hỏa Thần' },
  thien_tru: { id: 'thien_tru', name: 'Bộ lạc Thiên Trụ', rulers: 'Người khổng lồ', government: 'Bộ lạc', deity: 'Lôi Thần' },
  nanh_vang: { id: 'nanh_vang', name: 'Vương quốc Nanh Vàng', rulers: 'Thú nhân', government: 'Vương quốc', deity: 'Thổ Thần' },
  luc_bao: { id: 'luc_bao', name: 'Các bộ lạc Lục Bảo', rulers: 'Thú nhân', government: 'Bộ lạc độc lập' },
  huyet_nguyet: { id: 'huyet_nguyet', name: 'Hãn quốc Huyết Nguyệt', rulers: 'Orc', government: 'Liên minh bộ tộc' },
  kiem_gay: { id: 'kiem_gay', name: 'Công quốc Kiếm Gãy', rulers: 'Nhân loại, Orc', government: 'Biên giới hỗn hợp' },
  bang_ha: { id: 'bang_ha', name: 'Bộ lạc Băng Hà', rulers: 'Người tuyết', government: 'Bộ lạc du mục' },
  ashkar: { id: 'ashkar', name: 'Triều đình Ashkar', rulers: 'Ác ma', government: 'Quý tộc theo bậc' },
  lam_ngoc: { id: 'lam_ngoc', name: 'Hải quốc Lam Ngọc', rulers: 'Người cá', government: 'Hội đồng triều', deity: 'Thủy Thần' },
};

/** GDD section 12: fixed starting region per race. Dragons cannot be chosen. */
export const RACE_START_REGION: Readonly<Record<string, RegionId>> = {
  'Nhân loại': '1',
  'Tinh linh': '2',
  'Hắc tinh linh': '3',
  'Người lùn': '4',
  'Người khổng lồ': '5',
  'Người cá': '6',
  'Mỹ nhân ngư': '6b',
  'Thú nhân': '7',
  'Người thằn lằn': '8',
  'Người chim': '9',
  'Ác ma': '10',
  'Orc': '11',
  'Quỷ khổng lồ': '12',
  'Troll': '13',
  'Quỷ Oni': '14',
  'Goblin': '16',
  'Người tuyết': '17',
};

export function getRegion(id: RegionId): RegionDef {
  return REGIONS[id];
}
