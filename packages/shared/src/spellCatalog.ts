/**
 * Rules of the spells listed in the workbook sheet "Các loại ma pháp" (pure data, no display fields).
 * The five prototype spells stay in `spells.ts`; names and descriptions are in `spellTexts.ts`.
 *
 * `phases[].mult` is a share of the spell's own `damageMult`, so "150% over 10 s" reads as damageMult 1.5 and
 * twenty pulses of 1/20.
 */
import type { AreaPhase, SpellActivation, SpellElement, SpellForm, SpellRule, SpellTier } from './spells.ts';

type Extra = Partial<Omit<SpellRule, 'id' | 'element' | 'form' | 'activation'>>;

const rules: Record<string, SpellRule> = {};

function add(id: string, element: SpellElement, tiers: readonly [SpellTier, SpellTier], form: SpellForm, activation: SpellActivation, extra: Extra): void {
  rules[id] = {
    id,
    tierMin: tiers[0],
    tierMax: tiers[1],
    element,
    group: form === 'utility' ? 'basic_control' : form === 'stream' ? 'small_scale' : form === 'orb' || form === 'bolt' ? 'projectile' : 'area',
    form,
    activation,
    manaCost: 0,
    manaPerSecond: 0,
    minManaToStart: activation === 'hold' && extra.manaPerSecond ? 5 : 0,
    cooldown: 0,
    castTime: 0,
    damageMult: 0,
    reaction: 'flinch',
    knockback: 0,
    moveScale: 1,
    ...extra,
  };
}

/** One strong hit after `at` seconds. */
const burst = (at: number, extra: Partial<AreaPhase> = {}): AreaPhase => ({ at, mult: 1, reaction: 'knockdown', burst: true, ...extra });
/** `count` small hits that together deal `total` of the spell's damage. */
const ticks = (at: number, seconds: number, every: number, total: number, extra: Partial<AreaPhase> = {}): AreaPhase => {
  const count = Math.round(seconds / every);
  return { at, count, every, mult: total / count, ...extra };
};
const deg = (d: number): number => (d * Math.PI) / 180;

// ---- Hỏa ------------------------------------------------------------------------------------
add('tru_lua', 'Hoa', [2, 4], 'area', 'instant', {
  manaCost: 9, cooldown: 8, damageMult: 1.2, knockback: 4.5, burn: { dps: 3, seconds: 4 },
  area: { shape: 'circle', at: 'aim', range: 20, radius: 3.2, phases: [burst(0.55)] },
});
add('bao_liet_an', 'Hoa', [2, 4], 'bolt', 'instant', {
  manaCost: 7, cooldown: 6, damageMult: 0.6, knockback: 2, detonateBurn: { mult: 1.5, radius: 1.5 },
  projectile: { speed: 32, range: 26, radius: 0.25, splashRadius: 0, splashMult: 0 },
});
add('niet_ban_hoa_phuong', 'Hoa', [4, 4], 'area', 'reactive', {
  trigger: 'lethal', manaCost: 55, cooldown: 150, damageMult: 4, knockback: 10, burn: { dps: 4, seconds: 4 },
  support: { target: 'self', seconds: 1.5, invuln: 1.5, healMax: 0.15 },
  area: { shape: 'circle', at: 'self', range: 0, radius: 6, phases: [burst(0)] },
});
add('hoa_nguc_giang_the', 'Hoa', [5, 5], 'area', 'cast', {
  manaCost: 60, cooldown: 300, castTime: 5, damageMult: 16, knockback: 13, moveScale: 0, burn: { dps: 6, seconds: 6 },
  area: { shape: 'circle', at: 'aim', range: 35, radius: 12, phases: [burst(1), { at: 1.5, count: 16, every: 0.5, mult: 0, burn: { dps: 6, seconds: 2 } }] },
});
add('liet_hoa_dung_nham', 'Hoa', [4, 7], 'area', 'cast', {
  manaCost: 13, cooldown: 45, castTime: 2, castTimeTierStep: 0.2, damageMult: 1.6, knockback: 4.5, moveScale: 0.15, burn: { dps: 6, seconds: 3 },
  area: {
    shape: 'circle', at: 'aim', range: 25, radius: 7,
    phases: [burst(0.7), { at: 1.2, count: 12, every: 0.5, mult: 0, burn: { dps: 8, seconds: 1.5 }, statuses: [{ kind: 'slow', seconds: 1, power: 0.35 }] }],
  },
});
add('hoa_vu', 'Hoa', [5, 5], 'area', 'cast', {
  manaCost: 65, cooldown: 28, castTime: 1.5, damageMult: 0.7, knockback: 2, moveScale: 0.3,
  area: { shape: 'circle', at: 'aim', range: 28, radius: 3, track: 12, centerBonus: 0.1, phases: [burst(0.75, { count: 10, every: 0.75, reaction: 'flinch' })] },
});
add('hoa_bao', 'Hoa', [4, 4], 'area', 'cast', {
  manaCost: 50, cooldown: 20, castTime: 1.8, damageMult: 5, knockback: 8, moveScale: 0.3,
  area: { shape: 'circle', at: 'aim', range: 28, radius: 5, phases: [burst(0.5)] },
});

// ---- Thủy -----------------------------------------------------------------------------------
add('thuy_dan', 'Thuy', [1, 1], 'orb', 'instant', {
  manaCost: 7, cooldown: 0.6, damageMult: 0.9, knockback: 2, statuses: [{ kind: 'wet', seconds: 4 }],
  projectile: { speed: 16, range: 26, radius: 0.35, splashRadius: 1.5, splashMult: 0.5 },
});
add('giot_nuoc', 'Thuy', [1, 1], 'utility', 'hold', {});
add('tia_nuoc', 'Thuy', [1, 1], 'stream', 'hold', {
  manaPerSecond: 12, cooldown: 0.5, damageMult: 1.2, knockback: 1.6, moveScale: 0.5,
  statuses: [{ kind: 'wet', seconds: 3 }, { kind: 'slow', seconds: 0.6, power: 0.15 }],
  stream: { range: 7, arc: deg(34), tickInterval: 0.2, pulseInterval: 0.5 },
});
add('song_xo', 'Thuy', [2, 4], 'area', 'cast', {
  manaCost: 9, cooldown: 8, castTime: 0.4, damageMult: 1, knockback: 8, moveScale: 0.5,
  statuses: [{ kind: 'wet', seconds: 4 }, { kind: 'slow', seconds: 3, power: 0.3 }],
  area: { shape: 'line', at: 'self', range: 0, radius: 1, length: 14, speed: 14, phases: [] },
});
add('khien_nuoc', 'Thuy', [2, 4], 'support', 'instant', {
  manaCost: 8, cooldown: 14, support: { target: 'self', seconds: 5, shieldFlat: 20, cleanse: 'burn' },
});
add('thuy_nguc', 'Thuy', [3, 6], 'orb', 'cast', {
  manaCost: 11, cooldown: 18, castTime: 1.5, damageMult: 1.5, moveScale: 0.25,
  statuses: [{ kind: 'root', seconds: 2.5 }, { kind: 'wet', seconds: 5 }],
  projectile: { speed: 12, range: 22, radius: 0.6, splashRadius: 2.5, splashMult: 0.5 },
});
add('vuc_bang', 'Thuy', [4, 7], 'area', 'cast', {
  manaCost: 12.5, cooldown: 55, castTime: 2.5, castTimeTierStep: 0.2, damageMult: 0.75, moveScale: 0,
  area: { shape: 'circle', at: 'aim', range: 20, radius: 9, dwellStun: { after: 3, seconds: 1.5 }, phases: [ticks(0.3, 8, 0.5, 1, { statuses: [{ kind: 'slow', seconds: 0.9, power: 0.6 }] })] },
});
add('dai_hong_thuy', 'Thuy', [5, 5], 'area', 'cast', {
  manaCost: 60, cooldown: 300, castTime: 5, damageMult: 14, knockback: 13, moveScale: 0,
  statuses: [{ kind: 'wet', seconds: 8 }, { kind: 'slow', seconds: 4, power: 0.5 }],
  area: { shape: 'circle', at: 'self', range: 0, radius: 25, phases: [burst(0.6)] },
});
add('bao_tuyet', 'Thuy', [3, 6], 'area', 'cast', {
  manaCost: 12, cooldown: 20, castTime: 0.5, damageMult: 1.5, moveScale: 0.3,
  area: { shape: 'circle', at: 'aim', range: 24, radius: 6, phases: [ticks(0.4, 10, 0.5, 1, { statuses: [{ kind: 'slow', seconds: 0.9, power: 0.2 }] })] },
});
add('tuyet_lien', 'Thuy', [2, 2], 'area', 'instant', {
  manaCost: 22, cooldown: 14, damageMult: 0.75, statuses: [{ kind: 'stun', seconds: 1.5 }],
  area: { shape: 'circle', at: 'aim', range: 16, radius: 2.5, trap: { radius: 1.6, life: 20 }, phases: [burst(0.5, { reaction: 'flinch' })] },
});
add('hoi_thien_thuy_thuat', 'Thuy', [2, 2], 'support', 'cast', {
  manaCost: 20, cooldown: 8, castTime: 0.5, moveScale: 0.5, support: { target: 'ally', range: 20, seconds: 0, healAtk: 1.05 },
});
add('hai_duong_hoan_ca', 'Thuy', [4, 4], 'area', 'cast', {
  manaCost: 45, cooldown: 16, castTime: 1, damageMult: 0.8, knockback: 2, moveScale: 0.3,
  area: {
    shape: 'circle', at: 'self', range: 0, radius: 9,
    phases: [burst(0.1, { count: 3, every: 0.6, reaction: 'flinch' }), burst(1.9, { reaction: 'flinch', statuses: [{ kind: 'slow', seconds: 3, power: 0.2 }] })],
  },
});

// ---- Lôi ------------------------------------------------------------------------------------
add('loi_tien', 'Loi', [1, 1], 'bolt', 'instant', {
  manaCost: 7, cooldown: 0.5, damageMult: 0.9, knockback: 1, statuses: [{ kind: 'stun', seconds: 0.3, wetSeconds: 0.8 }],
  projectile: { speed: 60, range: 34, radius: 0.25, splashRadius: 0, splashMult: 0 },
});
add('tia_tinh_dien', 'Loi', [1, 1], 'utility', 'hold', {});
add('ho_quang', 'Loi', [1, 1], 'stream', 'hold', {
  manaPerSecond: 15, cooldown: 0.5, damageMult: 1.6, moveScale: 0.4, statuses: [{ kind: 'stun', seconds: 0.2 }],
  stream: { range: 6, arc: deg(50), tickInterval: 0.2, pulseInterval: 0.6 },
});
add('loi_cau_hoi_quy', 'Loi', [2, 4], 'orb', 'instant', {
  manaCost: 9, cooldown: 9, damageMult: 1.1, knockback: 1.5, recast: true,
  projectile: { speed: 20, range: 16, radius: 0.5, splashRadius: 0, splashMult: 0, returns: { radius: 3, mult: 0.6 / 1.1, stun: 0.8 } },
});
add('luot_sam', 'Loi', [2, 4], 'move', 'instant', {
  manaCost: 8, cooldown: 10, damageMult: 0.9, knockback: 2, statuses: [{ kind: 'stun', seconds: 0.5, wetSeconds: 1 }],
  move: { kind: 'dash', distance: 9, speed: 45 },
  area: { shape: 'line', at: 'self', range: 0, radius: 0.6, length: 9, speed: 45, phases: [] },
});
add('thien_loi_giang', 'Loi', [3, 6], 'area', 'cast', {
  manaCost: 12, cooldown: 18, castTime: 1.8, damageMult: 1.85, knockback: 2, moveScale: 0, statuses: [{ kind: 'stun', seconds: 1.2, wetSeconds: 1.8 }],
  area: { shape: 'circle', at: 'aim', range: 30, radius: 3.5, phases: [burst(1.2)] },
});
add('loi_de_giang_the', 'Loi', [4, 4], 'support', 'instant', {
  manaCost: 50, cooldown: 60, support: { target: 'self', seconds: 12, haste: [0.4, 0], ccImmune: true, weapon: { mult: 0.8, kind: 'chain' } },
});
add('thien_phat_loi_van', 'Loi', [5, 5], 'area', 'cast', {
  manaCost: 60, cooldown: 300, castTime: 5, damageMult: 2.5, knockback: 4.5, moveScale: 0, statuses: [{ kind: 'stun', seconds: 1 }],
  area: { shape: 'circle', at: 'aim', range: 40, radius: 16, phases: [burst(0.8, { count: 6, every: 1 })] },
});
add('thien_loi_tran', 'Loi', [4, 7], 'area', 'cast', {
  manaCost: 12, cooldown: 40, castTime: 1.8, castTimeTierStep: 0.2, damageMult: 1.4, moveScale: 0.2,
  area: { shape: 'circle', at: 'aim', range: 26, radius: 8, edgeStun: 1, phases: [ticks(0.4, 8, 0.5, 1)] },
});
add('loi_quang', 'Loi', [3, 4], 'bolt', 'instant', {
  // "65% × (bậc - 1)"
  manaCost: 10, cooldown: 10, damageMult: 0.65, damageTierOffset: -1, knockback: 1.5,
  projectile: { speed: 55, range: 30, radius: 0.25, splashRadius: 0, splashMult: 0, count: 3, spread: deg(9), pierce: true },
});
add('loi_dieu', 'Loi', [5, 5], 'orb', 'cast', {
  // The first enemy on its way takes the hit
  manaCost: 55, cooldown: 16, castTime: 1.2, damageMult: 2.35, knockback: 3, moveScale: 0.5,
  projectile: { speed: 28, range: 35, radius: 0.6, splashRadius: 0, splashMult: 0 },
});

// ---- Phong ----------------------------------------------------------------------------------
add('phong_nhan', 'Phong', [1, 1], 'bolt', 'instant', {
  manaCost: 6, cooldown: 0.45, damageMult: 0.8, knockback: 1.5, bleed: { dps: 2, seconds: 2 },
  projectile: { speed: 38, range: 30, radius: 0.3, splashRadius: 0, splashMult: 0 },
});
add('lan_gio_nhe', 'Phong', [1, 1], 'utility', 'hold', {});
add('luong_gio', 'Phong', [1, 1], 'stream', 'hold', {
  manaPerSecond: 10, cooldown: 0.4, damageMult: 0.9, knockback: 4, moveScale: 0.55, clearsShots: true,
  stream: { range: 8, arc: deg(44), tickInterval: 0.25, pulseInterval: 0.25 },
});
add('loc_hut', 'Phong', [2, 4], 'area', 'cast', {
  manaCost: 9, cooldown: 10, castTime: 0.5, damageMult: 0.8, knockback: 7, moveScale: 0.5,
  area: { shape: 'circle', at: 'aim', range: 18, radius: 4, phases: [{ at: 0.1, count: 4, every: 0.15, mult: 0.25, reaction: 'flinch', pull: true }] },
});
add('buoc_gio', 'Phong', [2, 4], 'support', 'instant', {
  manaCost: 7, cooldown: 12, support: { target: 'self', seconds: 4, haste: [0.15, 0.1], jump: true, cleanse: 'slow' },
});
add('cuong_phong_quet', 'Phong', [3, 6], 'area', 'cast', {
  manaCost: 10, cooldown: 16, castTime: 1.4, damageMult: 1.15, knockback: 13, moveScale: 0.2, clearsShots: true,
  area: { shape: 'cone', at: 'self', range: 0, radius: 14, arc: deg(90), phases: [burst(0.1)] },
});
add('mat_bao', 'Phong', [4, 7], 'area', 'cast', {
  manaCost: 12.5, cooldown: 55, castTime: 2.2, castTimeTierStep: 0.2, moveScale: 0,
  support: { target: 'self', seconds: 0.8, haste: [0, 0.05], fire: 0.25 },
  area: { shape: 'circle', at: 'self', range: 0, radius: 10, shotSlow: 0.5, phases: [{ at: 0, count: 16, every: 0.5, mult: 0, support: true }] },
});
add('bao_tap_thien_dia', 'Phong', [5, 5], 'area', 'cast', {
  manaCost: 60, cooldown: 300, castTime: 5, damageMult: 12, knockback: 10, moveScale: 0, statuses: [{ kind: 'stun', seconds: 1.5 }],
  area: { shape: 'circle', at: 'aim', range: 35, radius: 10, drift: 4, once: true, phases: [{ at: 0.4, count: 32, every: 0.25, mult: 1, reaction: 'knockdown' }] },
});

// ---- Thổ ------------------------------------------------------------------------------------
add('tho_dan', 'Tho', [1, 1], 'orb', 'instant', {
  manaCost: 8, cooldown: 0.9, damageMult: 1.2, knockback: 4.5, statuses: [{ kind: 'slow', seconds: 1.5, power: 0.15 }],
  projectile: { speed: 14, range: 22, radius: 0.4, splashRadius: 1.2, splashMult: 0.5 },
});
add('nan_dat', 'Tho', [1, 1], 'utility', 'hold', {});
add('mua_soi', 'Tho', [1, 1], 'stream', 'hold', {
  manaPerSecond: 13, cooldown: 0.5, damageMult: 1.4, knockback: 1.6, moveScale: 0.45, statuses: [{ kind: 'slow', seconds: 1, power: 0.1 }],
  stream: { range: 6.5, arc: deg(54), tickInterval: 0.2, pulseInterval: 0.5 },
});
add('tuong_da', 'Tho', [2, 4], 'area', 'instant', {
  manaCost: 8, cooldown: 9, damageMult: 0.4, knockback: 6,
  area: { shape: 'circle', at: 'aim', range: 12, radius: 2.6, wall: { width: 5, height: 2.5, hp: 60, seconds: 6 }, phases: [burst(0.1)] },
});
add('gai_dat_troi', 'Tho', [2, 4], 'area', 'cast', {
  manaCost: 9, cooldown: 8, castTime: 0.5, damageMult: 1, knockback: 1.5, moveScale: 0.4, statuses: [{ kind: 'root', seconds: 1.5 }],
  area: { shape: 'line', at: 'self', range: 0, radius: 0.75, length: 16, speed: 20, phases: [] },
});
add('dia_chan', 'Tho', [3, 6], 'area', 'cast', {
  manaCost: 11.5, cooldown: 18, castTime: 1.6, damageMult: 1.5, knockback: 6, moveScale: 0,
  area: {
    shape: 'circle', at: 'self', range: 0, radius: 9,
    phases: [
      burst(0, { mult: 1 / 3, radius: 3, reaction: 'flinch', knockback: 1 }),
      burst(0.5, { mult: 1 / 3, radius: 6, reaction: 'flinch', knockback: 1 }),
      burst(1, { mult: 1 / 3, radius: 9, statuses: [{ kind: 'stun', seconds: 1.2 }] }),
    ],
  },
});
add('thach_than_bat_dong', 'Tho', [4, 4], 'support', 'instant', {
  manaCost: 45, cooldown: 50, support: { target: 'self', seconds: 6, stone: true, damageCut: 0.7, ccImmune: true, steady: true },
});
add('long_troi_lo_dat', 'Tho', [5, 5], 'area', 'cast', {
  manaCost: 65, cooldown: 30, castTime: 1.5, maxHpDamage: 0.08, knockback: 4, moveScale: 0.2, reaction: 'knockdown',
  area: { shape: 'line', at: 'self', range: 0, radius: 1.8, length: 20, speed: 18, phases: [] },
});
add('thach_tuong_ho_the', 'Tho', [5, 5], 'summon', 'cast', {
  manaCost: 60, cooldown: 300, castTime: 5, damageMult: 2.5, knockback: 10, reaction: 'knockdown', moveScale: 0,
  summon: { count: [1, 0], seconds: 20, speed: 2.5, interval: 2, reach: 3.5, splash: 4, height: 6 },
});

// ---- Dị nguyên: thuần -------------------------------------------------------------------------
add('xung_luc', 'pure', [1, 1], 'bolt', 'instant', {
  cooldown: 0.8, damageMult: 0.5, knockback: 1.5, projectile: { speed: 30, range: 20, radius: 0.22, splashRadius: 0, splashMult: 0 },
});
add('phan_chan', 'pure', [1, 1], 'area', 'reactive', {
  trigger: 'melee', cooldown: 12, damageMult: 0.8, knockback: 7, area: { shape: 'circle', at: 'self', range: 0, radius: 3, phases: [burst(0)] },
});
add('hoi_tu_cuoi_chuoi', 'pure', [2, 4], 'area', 'reactive', {
  trigger: 'finisher', cooldown: 6, damageMult: 0.8, knockback: 8, area: { shape: 'circle', at: 'self', range: 0, offset: 2.2, radius: 1.8, phases: [burst(0)] },
});
add('khe_nut_ma_luc', 'pure', [2, 4], 'area', 'instant', {
  manaCost: 8.5, cooldown: 9, damageMult: 1.1, knockback: 2, statuses: [{ kind: 'slow', seconds: 3, power: 0.35 }],
  area: { shape: 'circle', at: 'aim', range: 18, radius: 3, phases: [burst(0.6)] },
});
add('ma_tien_choang', 'pure', [3, 6], 'bolt', 'cast', {
  manaCost: 10, cooldown: 15, castTime: 1, damageMult: 1.4, knockback: 4.5, moveScale: 0.3, statuses: [{ kind: 'stun', seconds: 1.5 }],
  projectile: { speed: 50, range: 35, radius: 0.35, splashRadius: 0, splashMult: 0 },
});
add('ho_the_tuyet_khai', 'pure', [3, 3], 'support', 'instant', {
  manaCost: 32, cooldown: 45, support: { target: 'self', seconds: 9.2, invuln: 1.2, cleanse: 'all', haste: [-0.1, 0], weapon: { mult: 0.6, kind: 'burst' } },
});
add('khien_ma_luc', 'pure', [1, 4], 'support', 'instant', {
  manaCost: 10, cooldown: 12, support: { target: 'self', seconds: 6, shieldAtk: 0.6 },
});
add('lo_cot_tu_quang', 'pure', [6, 6], 'support', 'instant', {
  manaCost: 110, cooldown: 90, support: { target: 'self', seconds: 6, ward: true },
});

// ---- Dị nguyên: không gian --------------------------------------------------------------------
add('chop_buoc', 'Không gian', [2, 2], 'move', 'instant', { manaCost: 18, cooldown: 12, move: { kind: 'blink', distance: 8, speed: 0 } });
add('neo_khong_gian', 'Không gian', [3, 3], 'move', 'instant', { manaCost: 26, cooldown: 28, recast: true, move: { kind: 'anchor', distance: 0, speed: 0, seconds: 6 } });
add('dut_gay_khong_gian', 'Không gian', [8, 8], 'area', 'cast', {
  manaCost: 320, cooldown: 120, castTime: 2.5, damageMult: 14, defPierce: 0.5, knockback: 6, moveScale: 0.2, statuses: [{ kind: 'slow', seconds: 3, power: 0.5 }],
  area: { shape: 'cone', at: 'self', range: 0, radius: 18, arc: deg(120), phases: [burst(0.15)] },
});

// ---- Dị nguyên: trị liệu ----------------------------------------------------------------------
add('chua_lanh', 'pure', [1, 5], 'support', 'cast', {
  manaCost: 10, cooldown: 4, castTime: 0.4, moveScale: 0.5, support: { target: 'ally', range: 20, seconds: 0, healAtk: 0.8 },
});
add('thanh_tay', 'pure', [2, 4], 'support', 'instant', {
  manaCost: 9, cooldown: 14, support: { target: 'ally', range: 18, seconds: 3, cleanse: 'tier', ccResist: 0.2 },
});
add('vong_thanh_quang', 'pure', [3, 6], 'area', 'cast', {
  manaCost: 12, cooldown: 22, castTime: 1.2, moveScale: 0.3, support: { target: 'ally', seconds: 0, healAtk: 0.25 },
  area: { shape: 'circle', at: 'aim', range: 20, radius: 6, friendly: true, phases: [{ at: 0.5, count: 8, every: 1, mult: 0, support: true }] },
});
add('thanh_vuc_cuu_the', 'pure', [9, 9], 'area', 'cast', {
  manaCost: 650, cooldown: 600, castTime: 4, moveScale: 0, support: { target: 'ally', seconds: 0.8, healMax: 1, cleanse: 'all', damageCut: 0.4 },
  area: { shape: 'circle', at: 'self', range: 0, radius: 18, friendly: true, phases: [{ at: 0, mult: 0, support: true, burst: true }, { at: 0.5, count: 11, every: 0.5, mult: 0, support: true, noHeal: true }] },
});

// ---- Dị nguyên: tử linh -----------------------------------------------------------------------
add('tien_hac_am', 'Tử Linh', [1, 4], 'bolt', 'instant', {
  manaCost: 8, cooldown: 1.5, damageMult: 0.85, knockback: 1.5, statuses: [{ kind: 'healCut', seconds: 4, power: 0.4 }],
  projectile: { speed: 32, range: 26, radius: 0.28, splashRadius: 0, splashMult: 0 },
});
add('hut_sinh_menh', 'Tử Linh', [3, 6], 'stream', 'hold', {
  manaPerSecond: 8, cooldown: 12, damageMult: 0.65, moveScale: 0.4, maxHold: 5, lifesteal: 0.5,
  stream: { range: 14, arc: deg(16), tickInterval: 0.25, pulseInterval: 1, single: true, aimed: true },
});
add('tia_sang_tu_vong', 'Tử Linh', [4, 4], 'stream', 'hold', {
  manaPerSecond: 15, cooldown: 18, damageMult: 1.2, moveScale: 0.4, maxHold: 4,
  stream: { range: 22, arc: deg(6), tickInterval: 0.25, pulseInterval: 0.5, aimed: true },
});
add('goi_xac_song', 'Tử Linh', [2, 5], 'summon', 'cast', {
  manaCost: 12, cooldown: 25, castTime: 1, damageMult: 0.4, knockback: 1, moveScale: 0.3,
  summon: { count: [-1, 1], seconds: 25, speed: 4.5, interval: 1.4, reach: 1.6, splash: 0, height: 1.7 },
});
add('quan_doan_bat_tu', 'Tử Linh', [8, 8], 'summon', 'cast', {
  manaCost: 400, cooldown: 300, castTime: 4.5, damageMult: 2.2, knockback: 2, moveScale: 0,
  summon: { count: [6, 0], archers: 2, seconds: 40, speed: 5, interval: 1.6, reach: 1.8, splash: 0, height: 1.8 },
});

// ---- Dị nguyên: cường hóa ---------------------------------------------------------------------
add('cuong_hoa_vu_khi', 'pure', [1, 4], 'support', 'instant', {
  manaCost: 9, cooldown: 18, support: { target: 'self', seconds: 12, weapon: { mult: 0.25, kind: 'single', perTier: true } },
});
add('than_the_sat_da', 'pure', [2, 5], 'support', 'instant', {
  manaCost: 10, cooldown: 24, support: { target: 'self', seconds: 10, def: [0, 0.15], steady: true },
});
add('gia_toc_than_kinh', 'pure', [3, 5], 'support', 'instant', {
  manaCost: 11, cooldown: 28, support: { target: 'ally', range: 16, seconds: 10, haste: [0, 0.1], attackSpeed: [0, 0.12] },
});
add('chien_giap_ma_luc', 'pure', [7, 7], 'support', 'cast', {
  manaCost: 180, cooldown: 90, castTime: 1, support: { target: 'self', seconds: 15, atk: [0.45, 0], def: [0.5, 0], haste: [0.25, 0], slowImmune: true },
});

// ---- Dị nguyên: triệu hồi ---------------------------------------------------------------------
add('hoa_thu_trinh_sat', 'pure', [2, 4], 'shift', 'cast', {
  manaCost: 8, cooldown: 20, castTime: 0.5,
  shift: { kind: 'scout', seconds: [0, 8], haste: [0.25, 0.1] },
});
add('ao_anh_doi_dang', 'pure', [3, 3], 'shift', 'cast', {
  manaCost: 28, cooldown: 35, castTime: 1,
  shift: { kind: 'disguise', seconds: [30, 0], detect: 0.25 },
});
add('hoa_cu_thu', 'pure', [5, 7], 'shift', 'cast', {
  manaCost: 22, cooldown: 75, castTime: 1.2, castTimeTierStep: 0.25,
  shift: { kind: 'giant', seconds: [18, 0], maxHp: [0, 0.15], melee: { mult: 0.85, reach: 2, arc: Math.PI * 1.4, knockback: 2.5 } },
});
add('trieu_hoi_linh_thu', 'pure', [2, 5], 'summon', 'cast', {
  manaCost: 13, cooldown: 35, castTime: 1.2, damageMult: 0.7, knockback: 2, moveScale: 0.3,
  summon: { count: [1, 0], seconds: 30, speed: 7.5, interval: 1.2, reach: 1.8, splash: 0, height: 1.1 },
});
add('trieu_hoi_ho_ve_nguyen_to', 'pure', [6, 8], 'summon', 'cast', {
  manaCost: 25, cooldown: 90, castTime: 2, damageMult: 1.1, knockback: 4, moveScale: 0,
  summon: { count: [1, 0], seconds: 35, speed: 4, interval: 2.5, reach: 22, splash: 1.5, height: 3.2, randomElement: true },
});
add('trieu_hoi_dau_lau_nguyen_to', 'pure', [10, 10], 'summon', 'cast', {
  // "ma pháp nguyên tố ngẫu nhiên bậc 8" ≈ a tier-8 100% × bậc spell
  manaCost: 5000, cooldown: 43200, castTime: 1, damageMult: 8, knockback: 6, reaction: 'knockdown', moveScale: 0,
  summon: { count: [1, 0], seconds: 45, speed: 5, interval: 1.5, reach: 24, splash: 3, height: 3.5, randomElement: true },
});

export const CATALOG_SPELL_RULES: Readonly<Record<string, SpellRule>> = rules;
