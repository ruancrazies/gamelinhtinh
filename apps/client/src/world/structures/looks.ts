/** Palette and habits of every people that builds something (see `look` in structurePlans.ts). */
import type { Slot } from './kit';

export interface Look {
  wall: number;
  wallSlot: Slot;
  trim: number;
  roof: number;
  roofSlot: Slot;
  wood: number;
  cloth: number;
  /** Lamps, windows, runes. */
  glow: number;
  floor: number;
  pointed?: boolean;
  /** Lamps of cold light instead of flames. */
  cold?: boolean;
  /** Floor inside halls, warm enough to stand up to the blue light of the sky (default: `floor`). */
  hallFloor?: number;
  /** Domes are slate bell roofs of this colour instead of onions. */
  bell?: number;
}

const L = (wall: number, trim: number, roof: number, wood: number, cloth: number, glow: number, floor: number, o: Partial<Look> = {}): Look => ({
  wall, trim, roof, wood, cloth, glow, floor, wallSlot: 'stone', roofSlot: 'roof', ...o,
});

export const LOOKS: Record<string, Look> = {
  nanhvang: L(0xd9b57a, 0xf0dcab, 0xd99a2b, 0x7a4c28, 0xb0301e, 0xffb552, 0xcaa872, { roofSlot: 'metal' }),
  valdoria: L(0xece2cc, 0xd8c6a2, 0x41648f, 0x6a4a30, 0x2a4c94, 0xffcf7c, 0xd9ccb2, { hallFloor: 0xd9a468 }),
  lumen: L(0xf5f0e4, 0xe6d6ae, 0xe2b04a, 0x7a5a3a, 0xa3262c, 0xffe0a0, 0xeae2d0, { roofSlot: 'metal', hallFloor: 0xe0ac70, bell: 0x7f9cba }),
  ashkar: L(0x4a3e48, 0x6d5a62, 0x2c232c, 0x3a2620, 0x8a1420, 0xff5a1e, 0x3a3038, { pointed: true }),
  orc: L(0x74583c, 0x8d7048, 0x9a7a52, 0x654628, 0xa02a1a, 0xff8a30, 0x7a6244, { wallSlot: 'wood', roofSlot: 'cloth' }),
  port: L(0xe6dac2, 0xa39c90, 0x47708c, 0x6e4a2c, 0x2f6a9a, 0xffbe68, 0xa79f92, { wallSlot: 'plaster' }),
  warehouse: L(0x9a7248, 0x6a5038, 0x8c4a34, 0x6e4a2c, 0xc79a3a, 0xffbe68, 0x8e8474, { wallSlot: 'wood' }),
  port_clock: L(0xd8ccb4, 0xf2ead8, 0x47708c, 0x6e4a2c, 0x2f6a9a, 0xffd98a, 0xa79f92),
  lighthouse: L(0xf0ebe0, 0xc2402e, 0x9c3226, 0x6e4a2c, 0xc2402e, 0xfff0b0, 0xa79f92, { wallSlot: 'plaster' }),
  ice: L(0xbfe2f2, 0xe8f6fc, 0xa6d6ee, 0x6a5444, 0x3f6f96, 0x8fe4ff, 0xd8eaf2, { wallSlot: 'ice', roofSlot: 'ice' }),
  lucbao: L(0x8a6844, 0xa88454, 0x5c8a3a, 0x7a5632, 0x2f8a5a, 0xc8ff8a, 0x9a7648, { wallSlot: 'wood', roofSlot: 'leaf' }),
  sylvaris: L(0xe9e2cc, 0xcfb87a, 0x4f9a6a, 0xa88a5c, 0x3f8f6a, 0xbff8d8, 0xb59a6c, { wallSlot: 'plaster', pointed: true }),
  vayxanh: L(0x7d8f6c, 0x9db088, 0x5f7a58, 0x5e4a30, 0x2f7f6a, 0x7effb0, 0x74836a),
  guongbac: L(0xe8e9ee, 0xc9d3e4, 0x6f8fc4, 0x7a6a58, 0x5a7ac0, 0xbfe0ff, 0xd6dae2, { pointed: true }),
  kiemgay: L(0x9c958c, 0xb6aea2, 0x6a625a, 0x5e4630, 0x8a2a2a, 0xffd080, 0x8e877e),
  oni: L(0xf0e6d6, 0xb8342a, 0x3c4654, 0xa32e24, 0xd8424e, 0xffa060, 0x9a9288, { wallSlot: 'plaster' }),
  troll: L(0x7c7868, 0x928d78, 0x6d7a48, 0x5e482e, 0x5a6a3a, 0xffa850, 0x6e6a5c),
  drow: L(0x4e465e, 0x7c6fa0, 0x3a3348, 0x3c3040, 0x6a2a9a, 0xb46cff, 0x474052, { pointed: true }),
  maze: L(0x8a7356, 0xa58c68, 0x6e8a42, 0x6a4a2c, 0x8a5a2a, 0xffa042, 0x7c684c),
  dwarf: L(0x8d8880, 0xb98d46, 0x6e6a66, 0x5e4026, 0x2f4f86, 0xff9a3c, 0x77726c),
  ogre: L(0x857a68, 0x9a8c74, 0x7a7a52, 0x5e4228, 0x7a4a2a, 0xff8a34, 0x726654),
  catdo: L(0xcf8a56, 0xe8b478, 0xc07844, 0x7a4c28, 0x2f6a8a, 0xffc468, 0xb87c4e),
  lamngoc: L(0xece6ec, 0xf0aa9c, 0x3aa6bc, 0x8a6a70, 0x2a7fa8, 0x86f2ff, 0xd3dade, { wallSlot: 'plaster', roofSlot: 'metal', pointed: true, cold: true }),
  storm: L(0x5c6472, 0x8a96aa, 0x4a5260, 0x4a4038, 0x3a5a9a, 0x8fd0ff, 0x5a606c),
};

export const lookOf = (id: string | undefined): Look => LOOKS[id ?? ''] ?? LOOKS.kiemgay;
