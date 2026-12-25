/**
 * Hand-drawn icons (`apps/client/src/ui/icons.ts`): one glyph per spell idea and per kind of item, coloured by the caller.
 * All markup here is constant, so building it from strings is safe.
 */
import { ITEMS } from '@shared/gameData';
import { SPELL_PRESENTATION, SPELL_RULES, type SpellElement } from '@shared/spells';

/** 32×32, drawn with `currentColor`; `f` paths are filled, `s` paths are lines. */
const f = (d: string): string => `<path d="${d}" fill="currentColor" stroke="none"/>`;
const s = (d: string): string => `<path d="${d}"/>`;

const GLYPHS = {
  // spells
  flame: f('M17 3c1 6 8 8 8 16a9 9 0 0 1-18 0c0-4 2-6 4-9 1 2 2 3 3 5 3-3 4-7 3-12z'),
  ember: f('M16 11c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 1-4 2-6 1 1 1 2 2 3 1-2 2-4 1-7z') + s('M6 9l2 3M26 9l-2 3M16 3v3'),
  breath: f('M3 16c7-1 10-7 18-9-2 3 0 4 3 4-3 2-3 3 2 5-5 2-5 3-2 5-3 0-5 1-3 4-8-2-11-8-18-9z'),
  comet: f('M20 12a8 8 0 1 1 0 16 8 8 0 0 1 0-16z') + s('M4 4l9 9M4 13l5 5M13 4l5 5'),
  pillar: f('M10 27c-2-8 4-11 2-22 5 3 4 7 6 9 2-2 2-4 1-7 6 6 5 13 3 20z') + s('M4 27h24'),
  burst: f('M16 2l3 8 8-4-4 8 7 3-8 2 3 8-8-4-3 7-2-8-8 3 4-7-7-3 8-2-4-8 8 4z'),
  bird: f('M16 13C13 6 7 4 2 6c2 8 7 10 11 10l-3 10 6-6 6 6-3-10c4 0 9-2 11-10-5-2-11 0-14 7z'),
  meteor: f('M21 17a6 6 0 1 1 0 12 6 6 0 0 1 0-12z') + f('M8 12a4 4 0 1 1 0 8 4 4 0 0 1 0-8z') + s('M12 3l7 11M2 4l5 7M21 3l3 11'),
  rain: s('M8 3v8M16 2v9M24 3v8M12 13v7M20 13v7') + s('M4 26c4-3 8 2 12 0s8-3 12 0'),
  drop: f('M16 3c5 7 9 11 9 16a9 9 0 0 1-18 0c0-5 4-9 9-16z'),
  jet: s('M3 16h25M5 11C13 11 18 7 27 5M5 21c8 0 13 4 22 6'),
  wave: f('M2 26C3 12 13 5 22 9c4 2 6 6 5 9-2-3-6-4-8-1-2 4 3 7 11 6v3z'),
  shield: f('M16 3l11 4v8c0 7-5 11-11 14C10 26 5 22 5 15V7z'),
  bubble: s('M16 4a12 12 0 1 1 0 24 12 12 0 0 1 0-24zM10 13c1-3 3-4 5-4') + f('M16 12c3 4 4 5 4 8a4 4 0 0 1-8 0c0-3 1-4 4-8z'),
  snow: s('M16 3v26M5 9.500l22 13M27 9.500l-22 13M12 5l4 4 4-4M12 27l4-4 4 4M5 14l5-1.500-1-5M27 18l-5 1.500 1 5M5 18l5 1.500-1 5M27 14l-5-1.500 1-5'),
  lotus: f('M16 5c4 5 4 12 0 18-4-6-4-13 0-18z') + f('M5 11c6 1 9 6 9 13-7-1-10-6-9-13z') + f('M27 11c-6 1-9 6-9 13 7-1 10-6 9-13z') + s('M6 28h20'),
  heal: f('M13 4h6v9h9v6h-9v9h-6v-9H4v-6h9z'),
  song: f('M12 21a4 4 0 1 1-2-3V6l15-3v15a4 4 0 1 1-2-3V9l-11 2z'),
  bolt: f('M19 2 7 18h8l-3 12 13-17h-8z'),
  arc: s('M3 20l6-9 4 7 5-12 4 11 7-6') + s('M5 27l5-3 5 3 6-4 6 3'),
  orbit: f('M16 11a5 5 0 1 1 0 10 5 5 0 0 1 0-10z') + s('M27 10A13 13 0 1 0 29 17M27 3v7h-7'),
  dash: f('M14 5l12 11-12 11 3-11z') + s('M3 9h7M2 16h10M3 23h7'),
  storm: f('M8 15a5 5 0 0 1 0-10 7 7 0 0 1 13-1 5 5 0 0 1 3 11z') + f('M17 15l-6 9h4l-2 6 8-10h-5l3-5z'),
  crown: f('M4 24 3 9l7 6 6-11 6 11 7-6-1 15z') + s('M5 28h22'),
  array: s('M16 3l11 19H5zM16 29 5 10h22z') + f('M16 13a3 3 0 1 1 0 6 3 3 0 0 1 0-6z'),
  blade: f('M5 27C5 13 14 5 28 4 19 9 14 14 12 27z') + s('M18 25c1-5 4-9 9-12'),
  breeze: s('M3 12h15a4 4 0 1 0-4-4M3 17h22a4 4 0 1 1-4 4M3 22h9a3 3 0 1 1-3 3'),
  tornado: s('M4 6h24M7 11h18M10 16h13M12 21h8M14 26h4'),
  eye: s('M2 16c7-11 21-11 28 0-7 11-21 11-28 0z') + f('M16 11a5 5 0 1 1 0 10 5 5 0 0 1 0-10z'),
  boots: f('M9 4h9v12l9 5v6H9z') + s('M3 9h4M2 15h5M3 21h4'),
  rock: f('M9 9l7-5 8 4 4 9-5 9-12 2-7-9z') + `<path d="M9 9l6 6 9-7M15 15l-4 13M15 15l8 11" stroke="#0b1415" stroke-width="1.500"/>`,
  hand: f('M9 29c-3-5-6-9-6-12 2-2 4 1 6 4V6c0-3 4-3 4 0v8-11c0-3 4-3 4 0v11-9c0-3 4-3 4 0v11-6c0-3 4-3 4 0v13l-3 6z'),
  gravel: f('M5 6l5-2 4 4-3 5-6-2z') + f('M19 4l6 2 1 5-5 2-4-4z') + f('M11 17l6-2 4 5-4 5-6-2z') + f('M23 18l4 1 1 5-4 2-3-4z') + f('M4 21l4-1 2 5-4 3-3-3z'),
  wall: f('M3 7h12v6H3zM17 7h12v6H17zM3 15h6v5H3zM11 15h11v5H11zM24 15h5v5h-5zM3 22h12v5H3zM17 22h12v5H17z'),
  spikes: f('M3 28 7 13l4 9 5-19 5 17 4-9 4 17z'),
  quake: f('M3 13l7-3 3 5-4 4zM29 13l-7-3-3 5 4 4z') + s('M16 4l-3 7 5 5-4 6 3 7M4 26l5-4M28 26l-5-4'),
  statue: f('M12 3h8v6h-8zM8 10h16v9h-3v9H11v-9H8z') + s('M6 29h20'),
  fist: f('M7 13V8h4v5h1V6h4v7h1V6h4v7h1V8h4v12l-4 8H11l-4-7z'),
  force: s('M10 6a14 14 0 0 1 0 20M17 3a19 19 0 0 1 0 26') + f('M3 11l8 5-8 5z'),
  mirror: s('M16 3v26') + f('M13 9v14L3 16z') + s('M19 16h10M25 11l4 5-4 5'),
  gather: f('M16 12a4 4 0 1 1 0 8 4 4 0 0 1 0-8z') + s('M3 3l7 7M10 5v5H5M29 3l-7 7M22 5v5h5M3 29l7-7M10 27v-5H5M29 29l-7-7M22 27v-5h5'),
  rift: f('M21 2 9 15l6 3-6 12 15-15-6-3z') + s('M4 8l3 4M28 24l-3-4'),
  star: f('M16 2l4 10 10 4-10 4-4 10-4-10-10-4 10-4z'),
  armor: f('M10 4l6 3 6-3 7 5-4 6v13H7V15L3 9z'),
  bastion: f('M5 4h5v4h4V4h4v4h4V4h5v9l-3 3v12H8V16l-3-3z'),
  portal: s('M16 3c5 0 8 6 8 13s-3 13-8 13-8-6-8-13 3-13 8-13z') + f('M16 9c2 0 4 3 4 7s-2 7-4 7-4-3-4-7 2-7 4-7z'),
  anchor: s('M16 10v18M9 14h14M5 19c1 6 6 9 11 9s10-3 11-9') + s('M16 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6z'),
  cleanse: s('M16 3v5M16 24v5M3 16h5M24 16h5M7 7l3 3M22 22l3 3M25 7l-3 3M10 22l-3 3') + f('M16 10l6 6-6 6-6-6z'),
  halo: s('M16 3c7 0 12 2 12 5s-5 5-12 5S4 11 4 8s5-5 12-5z') + f('M16 16l3 5 6 1-4 4 1 5-6-3-6 3 1-5-4-4 6-1z'),
  temple: f('M16 2l14 9H2zM5 13h4v11H5zM14 13h4v11h-4zM23 13h4v11h-4zM3 26h26v3H3z'),
  darkbolt: f('M29 3 24 20l-4-4-9 9-4-4 9-9-4-4z') + s('M4 24l4 4'),
  drain: f('M16 27C5 19 3 13 6 8c3-4 8-3 10 1 2-4 7-5 10-1 3 5 1 11-10 19z') + `<path d="M16 9l-3 6 5 3-3 6" stroke="#0b1415"/>`,
  ray: f('M3 13l26-7-4 10 4 10L3 19z'),
  skull: `<path d="M16 3c7 0 12 5 12 11 0 4-2 7-5 8v6H9v-6c-3-1-5-4-5-8C4 8 9 3 16 3z" fill="currentColor" stroke="none"/><path d="M11 12a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM21 12a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM16 19l2 3h-4zM13 24v4M19 24v4" fill="#0b1415" stroke="#0b1415" stroke-width="1"/>`,
  legion: f('M9 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM23 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM3 27c0-6 2-9 6-9s6 3 6 9zM17 27c0-6 2-9 6-9s6 3 6 9z') + f('M16 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6z'),
  sword: f('M28 3l-2 8-13 13-4-4L22 6zM6 18l8 8-2 2-3-3-4 4-2-2 4-4-3-3z'),
  haste: s('M5 6l9 10-9 10M13 6l9 10-9 10M21 6l8 10-8 10'),
  paw: f('M9 5c2 0 3 2 3 4s-1 4-3 4-3-2-3-4 1-4 3-4zM23 5c2 0 3 2 3 4s-1 4-3 4-3-2-3-4 1-4 3-4zM16 2c2 0 3 2 3 4s-1 4-3 4-3-2-3-4 1-4 3-4zM16 14c5 0 9 5 9 10 0 4-4 5-9 3-5 2-9 1-9-3 0-5 4-10 9-10z'),
  mask: `<path d="M4 7c8 3 16 3 24 0 1 12-4 20-12 22C8 27 3 19 4 7z" fill="currentColor" stroke="none"/><path d="M9 14c2-1 4-1 5 1-2 1-4 1-5-1zM23 14c-2-1-4-1-5 1 2 1 4 1 5-1zM12 22c3 2 5 2 8 0" fill="#0b1415" stroke="#0b1415" stroke-width="1.500"/>`,
  elements: f('M16 2l5 7-5 7-5-7zM7 14l5 7-5 7-5-7zM25 14l5 7-5 7-5-7z'),

  // items
  crystal: f('M16 2l6 8-6 20-6-20z') + f('M7 12l3 6-1 9-5-9z') + f('M25 12l-3 6 1 9 5-9z'),
  gem: `<path d="M9 5h14l6 8-13 15L3 13z" fill="currentColor" stroke="none"/><path d="M3 13h26M9 5l3 8 4 15 4-15 3-8" stroke="#0b1415" stroke-width="1.200"/>`,
  pearl: s('M16 5a11 11 0 1 1 0 22 11 11 0 0 1 0-22z') + f('M12 9c3-1 5 0 4 2s-4 4-5 3-1-4 1-5z') + s('M9 22c4 3 10 3 14-2'),
  ingot: f('M9 9h14l6 14H3z') + `<path d="M3 23l6-8h14l6 8" stroke="#0b1415" stroke-width="1.200"/>`,
  log: f('M8 7h17v18H8z') + `<path d="M8 7c4 0 6 4 6 9s-2 9-6 9-6-4-6-9 2-9 6-9z" fill="currentColor" stroke="#0b1415" stroke-width="1.400"/><path d="M8 12c2 0 2 2 2 4s0 4-2 4-2-2-2-4 0-4 2-4z" stroke="#0b1415" stroke-width="1.200"/>`,
  bone: f('M5 10a4 4 0 0 1 5-5 4 4 0 0 1 4 6l7 7a4 4 0 0 1 6 4 4 4 0 0 1-5 5 4 4 0 0 1-4-6l-7-7a4 4 0 0 1-6-4z'),
  hide: f('M8 3l4 3h8l4-3 4 6-4 4 1 8 4 5-6 3-4-3h-6l-4 3-6-3 4-5 1-8-4-4z'),
  feather: f('M28 3C15 4 7 11 6 22l-3 7 6-4c12 0 18-9 19-22z') + `<path d="M6 25 22 9" stroke="#0b1415" stroke-width="1.200"/>`,
  waking: f('M16 2l9 6v12l-9 10-9-10V8z') + `<path d="M16 9v12M11 13l5-4 5 4" stroke="#0b1415"/>`,
  rune: s('M7 3h18v26H7z') + s('M12 8v16M12 8l8 5-8 5M16 20l5 4'),
  scroll: f('M8 4h18a4 4 0 0 0-3 4v16a4 4 0 0 1-4 4H6a4 4 0 0 0 3-4V8a4 4 0 0 0-1-4z') + `<path d="M12 11h8M12 16h8M12 21h5" stroke="#0b1415" stroke-width="1.500"/>`,
  badge: f('M9 2h5l2 7 2-7h5l-3 10h-8z') + s('M16 13a8 8 0 1 1 0 16 8 8 0 0 1 0-16z') + f('M16 17l3 4-3 4-3-4z'),
  soul: f('M16 3c7 0 10 5 10 11v15l-4-4-3 4-3-4-3 4-3-4-4 4V14C6 8 9 3 16 3z') + `<path d="M12 13v3M20 13v3" stroke="#0b1415" stroke-width="2.500"/>`,
  coin: s('M16 3a13 13 0 1 1 0 26 13 13 0 0 1 0-26z') + f('M16 8l6 8-6 8-6-8z'),
  core: s('M16 3a13 13 0 1 1 0 26 13 13 0 0 1 0-26z') + f('M16 9a7 7 0 1 1 0 14 7 7 0 0 1 0-14z'),
  gel: f('M4 24c0-8 5-15 12-15s12 7 12 15c0 3-3 4-12 4S4 27 4 24z') + s('M16 3v3M9 5l1 2M23 5l-1 2'),
  claw: f('M6 3c6 5 7 14 4 25C5 22 3 12 6 3zM16 3c6 5 7 14 4 25-5-6-7-16-4-25zM26 3c4 5 4 12 2 19-4-5-5-12-2-19z'),
  scale: f('M16 3l10 5v9c0 6-4 9-10 12C10 26 6 23 6 17V8z') + `<path d="M6 12c4 3 6 3 10 0 4 3 6 3 10 0M7 20c4 2 6 2 9 0 3 2 5 2 9 0M16 12v8" stroke="#0b1415" stroke-width="1.300"/>`,
  pouch: f('M11 3h10l-2 6c5 3 8 8 8 13 0 5-4 7-11 7S5 27 5 22c0-5 3-10 8-13z') + `<path d="M16 15v5M16 24v.500" stroke="#0b1415"/>`,
  root: s('M16 3v10c0 5-7 5-9 14M16 13c0 6 8 6 9 14M16 13v16M11 20l-7 1M21 20l7 1'),
  dust: f('M16 4l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM7 18l1 3 3 1-3 1-1 3-1-3-3-1 3-1zM24 19l1 3 3 1-3 1-1 3-1-3-3-1 3-1z'),
  shard: f('M14 2l8 9-4 7 6 5-8 7-6-9 3-6-6-4z'),
  horn: f('M27 3c2 13-4 24-20 26-3 0-4-4-1-5 10-3 16-10 21-21z') + `<path d="M12 21l3 5M18 16l4 4" stroke="#0b1415" stroke-width="1.300"/>`,
  essence: f('M16 3c3 6 9 7 9 15a9 9 0 0 1-18 0c0-8 6-9 9-15z') + `<path d="M16 12l4 6-4 6-4-6z" fill="#fff" stroke="none"/>`,

  // interface
  book: f('M3 6c5-2 9-1 12 1v20c-3-2-7-3-12-1zM29 6c-5-2-9-1-12 1v20c3-2 7-3 12-1z'),
  bag: f('M8 11h16l3 17H5z') + s('M11 11c0-9 10-9 10 0'),
  map: f('M3 7l8-3v21l-8 3zM12.500 4l7 3v21l-7-3zM21 7l8-3v21l-8 3z'),
  menu: s('M5 8h22M5 16h22M5 24h22'),
  lock: f('M6 14h20v15H6z') + s('M10 14V9c0-7 12-7 12 0v5'),
} as const;

export type IconName = keyof typeof GLYPHS;

export function icon(name: IconName): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="icon" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPHS[name]}</svg>`;
  return t.content.firstElementChild as SVGSVGElement;
}

const SPELL_ICON: Readonly<Record<string, IconName>> = {
  hoa_cau: 'comet', ma_luc_dan: 'star', dom_lua: 'ember', phun_lua: 'breath', luu_tinh_hoa: 'meteor', tru_lua: 'pillar', bao_liet_an: 'burst',
  niet_ban_hoa_phuong: 'bird', hoa_nguc_giang_the: 'crown', liet_hoa_dung_nham: 'quake', hoa_vu: 'rain', hoa_bao: 'burst',
  thuy_dan: 'drop', giot_nuoc: 'drop', tia_nuoc: 'jet', song_xo: 'wave', khien_nuoc: 'shield', thuy_nguc: 'bubble', vuc_bang: 'snow',
  dai_hong_thuy: 'wave', bao_tuyet: 'snow', tuyet_lien: 'lotus', hoi_thien_thuy_thuat: 'heal', hai_duong_hoan_ca: 'song',
  loi_tien: 'bolt', tia_tinh_dien: 'arc', ho_quang: 'arc', loi_cau_hoi_quy: 'orbit', luot_sam: 'dash', thien_loi_giang: 'storm',
  loi_de_giang_the: 'crown', thien_phat_loi_van: 'storm', thien_loi_tran: 'array', loi_quang: 'ray', loi_dieu: 'bird',
  phong_nhan: 'blade', lan_gio_nhe: 'breeze', luong_gio: 'breeze', loc_hut: 'tornado', buoc_gio: 'boots', cuong_phong_quet: 'blade', mat_bao: 'eye', bao_tap_thien_dia: 'tornado',
  tho_dan: 'rock', nan_dat: 'hand', mua_soi: 'gravel', tuong_da: 'wall', gai_dat_troi: 'spikes', dia_chan: 'quake', thach_than_bat_dong: 'fist',
  long_troi_lo_dat: 'spikes', thach_tuong_ho_the: 'statue',
  xung_luc: 'force', phan_chan: 'mirror', hoi_tu_cuoi_chuoi: 'gather', khe_nut_ma_luc: 'rift', ma_tien_choang: 'darkbolt', ho_the_tuyet_khai: 'armor',
  khien_ma_luc: 'shield', lo_cot_tu_quang: 'bastion', chop_buoc: 'portal', neo_khong_gian: 'anchor', dut_gay_khong_gian: 'rift',
  chua_lanh: 'heal', thanh_tay: 'cleanse', vong_thanh_quang: 'halo', thanh_vuc_cuu_the: 'temple',
  tien_hac_am: 'darkbolt', hut_sinh_menh: 'drain', tia_sang_tu_vong: 'ray', goi_xac_song: 'skull', quan_doan_bat_tu: 'legion',
  cuong_hoa_vu_khi: 'sword', than_the_sat_da: 'fist', gia_toc_than_kinh: 'haste', chien_giap_ma_luc: 'armor',
  hoa_thu_trinh_sat: 'eye', ao_anh_doi_dang: 'mask', hoa_cu_thu: 'paw', trieu_hoi_linh_thu: 'paw', trieu_hoi_ho_ve_nguyen_to: 'elements', trieu_hoi_dau_lau_nguyen_to: 'skull',
};

const BY_FORM: Readonly<Record<string, IconName>> = {
  orb: 'comet', bolt: 'darkbolt', stream: 'jet', utility: 'hand', area: 'burst', support: 'shield', move: 'dash', summon: 'legion', shift: 'mask',
};

/** Deep tile colour per school; the glyph itself takes the spell's own colour. */
const ELEMENT_TILE: Readonly<Record<string, string>> = {
  Hoa: '#7d2413', Thuy: '#17507c', Loi: '#54449a', Phong: '#22695a', Tho: '#694821', 'Tử Linh': '#3b2350', 'Không gian': '#283b83',
} satisfies Partial<Record<SpellElement, string>>;

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** Glyph on a tile coloured by the spell's school. */
export function spellIcon(id: string): SVGSVGElement {
  const rule = SPELL_RULES[id];
  const svg = icon(SPELL_ICON[id] ?? BY_FORM[rule?.form ?? ''] ?? 'star');
  const tile = ELEMENT_TILE[rule?.element ?? ''] ?? '#4b4a63';
  svg.setAttribute('viewBox', '-5 -5 42 42');
  svg.style.background = `radial-gradient(circle at 50% 38%, color-mix(in srgb, ${tile} 80%, #fff 8%), color-mix(in srgb, ${tile} 55%, #05090a))`;
  svg.style.color = `color-mix(in srgb, ${hex(SPELL_PRESENTATION[id]?.color ?? 0xffffff)} 62%, #fff8e6)`;
  return svg;
}

const ITEM_ICON: Readonly<Record<string, IconName>> = {
  da_xanh: 'gem', ma_nao_do: 'gem', kim_cuong: 'gem', ngoc_trai_bac: 'pearl', thien_thach: 'comet', sat: 'ingot', dong: 'ingot', go: 'log',
  xuong_dong_vat: 'bone', da_thuoc: 'hide', long_vu: 'feather', da_thuc_tinh: 'waking', co_ngu: 'rune', cuon_dich_chuyen: 'scroll',
  huy_hieu_ngoc_bich: 'badge', pha_le_linh_hon: 'soul', xu_hien_te: 'coin', gel_chat_nhon: 'gel', nanh_vuot: 'claw', vay_cung: 'scale',
  tuyen_doc: 'pouch', re_ma_thuat: 'root', bui_linh_hon: 'dust', manh_da_ma: 'shard', sung_quy: 'horn', yeu_luc: 'soul',
};

export function itemIcon(id: string): SVGSVGElement {
  const known = ITEM_ICON[id];
  if (known) return icon(known);
  if (id.startsWith('loi_ma')) return icon('core');
  if (id.startsWith('tinh_hoa')) return icon('essence');
  if (id.startsWith('pha_le')) return icon('crystal');
  return icon(ITEMS.get(id)?.type === 'Tiêu hao' ? 'pouch' : 'gem');
}
