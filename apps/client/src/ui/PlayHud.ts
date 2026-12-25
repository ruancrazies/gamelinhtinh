/**
 * The screen while playing (`apps/client/src/ui/PlayHud.ts`): vitals around the level crystal, spell bar, cast bar, corner
 * buttons, first-steps tips, death and level-up. Only a view: it reads the simulation each frame and never changes it.
 */
import { expToNext, MAX_LEVEL, type PlayerProgress } from '@shared/leveling';
import type { PlayerSim } from '@shared/playerSim';
import { getSpellPresentation, spellManaCostAtTier } from '@shared/spells';
import { SWIM } from '@shared/swim';
import { el, key, keyed } from './dom';
import { icon, spellIcon, type IconName } from './icons';

export interface CornerButton {
  readonly icon: IconName;
  readonly key: string;
  readonly label: string;
  readonly onClick: () => void;
}

export interface PlayHudFrame {
  readonly player: PlayerSim;
  readonly progress: PlayerProgress;
  /** Mouth under water. */
  readonly submerged: boolean;
  /** The mouse steers the camera. */
  readonly locked: boolean;
  /** The spell book lies over the bars and shows the slots itself. */
  readonly covered: boolean;
  /** A window or menu is open. */
  readonly busy: boolean;
}

interface SlotView {
  readonly box: HTMLDivElement;
  readonly pic: HTMLDivElement;
  readonly cd: HTMLDivElement;
  readonly time: HTMLDivElement;
  spell: string | null | undefined;
}

/** First steps, shown one at a time until each has been done once on this device. */
interface Tip {
  readonly id: string;
  readonly keys: readonly string[];
  readonly text: string;
  /** Any of these `KeyboardEvent.code` / `Mouse<button>` finishes it. */
  readonly on: readonly string[];
}
const TIPS: readonly Tip[] = [
  { id: 'move', keys: ['W', 'A', 'S', 'D'], text: 'di chuyển', on: ['KeyW', 'KeyA', 'KeyS', 'KeyD'] },
  { id: 'run', keys: ['Shift'], text: 'giữ để chạy', on: ['ShiftLeft', 'ShiftRight'] },
  { id: 'jump', keys: ['Space'], text: 'nhảy', on: ['Space'] },
  { id: 'attack', keys: ['Chuột trái'], text: 'đánh, bấm liên tiếp để ra 3 đòn', on: ['Mouse0', 'KeyJ'] },
  { id: 'dodge', keys: ['Chuột phải'], text: 'né đòn', on: ['Mouse2', 'KeyK'] },
  { id: 'spell', keys: ['Q'], text: 'dùng phép ở ô đầu tiên', on: ['KeyQ'] },
  { id: 'book', keys: ['B'], text: 'mở sách phép để đổi phép', on: ['KeyB'] },
  { id: 'map', keys: ['M'], text: 'xem bản đồ lục địa', on: ['KeyM'] },
];
const TIPS_KEY = 'hubcity.tips';
const SWIM_TIP_MS = 9000;

const set = (e: HTMLElement, text: string): void => {
  if (e.textContent !== text) e.textContent = text;
};
const show = (e: HTMLElement, on: boolean, as = 'flex'): void => {
  const v = on ? as : 'none';
  if (e.style.display !== v) e.style.display = v;
};
const grow = (e: HTMLElement, share: number): void => {
  e.style.transform = `scaleX(${Math.max(0, Math.min(1, share)).toFixed(4)})`;
};
const whole = (n: number): string => Math.round(n).toLocaleString('vi-VN');

export class PlayHud {
  private readonly hpFill = el('i');
  private readonly hpLost = el('i', 'lost');
  private readonly hpText = el('span');
  private readonly hpBar = el('div', 'bar bar-hp', this.hpLost, this.hpFill, this.hpText);
  private readonly mpFill = el('i');
  private readonly mpText = el('span');
  private readonly level = el('div', 'level');
  private readonly staminaFill = el('i');
  private readonly stamina = el('div', 'thin', this.staminaFill);
  private readonly breathFill = el('i');
  private readonly breathText = el('span');
  private readonly breath = el('div', 'breath', el('div', 'thin', this.breathFill), this.breathText);
  private readonly slotRow = el('div', 'slots');
  private readonly slots: SlotView[];
  private readonly expFill = el('i');
  private readonly expText = el('div', 'exp-text');
  private readonly core: HTMLDivElement;
  private readonly castText = el('span');
  private readonly castFill = el('i');
  private readonly cast = el('div', 'castbar', this.castText, el('div', '', this.castFill));
  private readonly corner = el('div', 'hud-keys');
  private readonly tip = el('div', 'tip');
  private readonly deathCount = el('span');
  private readonly deathNote = el('span', 'muted');
  private readonly death = el('div', 'death', el('b', '', 'Bạn đã gục ngã'), this.deathCount, this.deathNote);
  private readonly levelUp = el('div', 'level-up');
  private levelUpUntil = 0;
  private readonly tipsDone = new Set<string>();
  private shownTip = '';
  /** Frame time (ms) at which the swimming keys were first shown in this swim; 0 on land. */
  private swimFrom = 0;
  private visible = false;

  constructor(parent: HTMLElement, slotKeys: readonly string[], corner: readonly CornerButton[]) {
    this.slots = slotKeys.map((code) => {
      const pic = el('div', 'icon');
      const cd = el('div', 'slot-cd');
      const time = el('div', 'slot-time');
      const box = el('div', 'slot empty', pic, cd, time, key(code.replace('Key', '')));
      this.slotRow.append(box);
      return { box, pic, cd, time, spell: undefined };
    });
    this.core = el(
      'div',
      'hud-core',
      this.breath,
      this.stamina,
      el('div', 'vitals', this.hpBar, this.level, el('div', 'bar bar-mp', this.mpFill, this.mpText)),
      this.slotRow,
      el('div', 'exp', this.expFill),
      this.expText,
    );
    for (const c of corner) {
      const b = el('button', 'hud-key', icon(c.icon), key(c.key));
      b.type = 'button';
      b.title = c.label;
      b.setAttribute('aria-label', c.label);
      b.addEventListener('click', () => {
        b.blur();
        c.onClick();
      });
      this.corner.append(b);
    }
    this.levelUp.setAttribute('role', 'status');
    parent.append(this.core, this.cast, this.corner, this.tip, this.death, this.levelUp);

    try {
      for (const id of JSON.parse(localStorage.getItem(TIPS_KEY) ?? '[]') as string[]) this.tipsDone.add(id);
    } catch {
      /* show them all */
    }
    const did = (code: string): void => {
      const t = this.visible ? this.currentTip() : undefined;
      if (!t?.on.includes(code)) return;
      this.tipsDone.add(t.id);
      try {
        localStorage.setItem(TIPS_KEY, JSON.stringify([...this.tipsDone]));
      } catch {
        /* private browsing */
      }
    };
    window.addEventListener('keydown', (e) => did(e.code));
    window.addEventListener('mousedown', (e) => document.pointerLockElement && did(`Mouse${e.button}`));
  }

  private currentTip(): Tip | undefined {
    return TIPS.find((t) => !this.tipsDone.has(t.id));
  }

  setVisible(on: boolean): void {
    this.visible = on;
    show(this.core, on);
    show(this.corner, on);
    if (on) return;
    for (const e of [this.cast, this.tip, this.death]) show(e, false);
    this.levelUp.classList.remove('on');
  }

  showLevelUp(level: number): void {
    this.levelUp.replaceChildren(el('b', '', `Cấp ${level}`), 'Chỉ số của bạn đã tăng');
    this.levelUpUntil = performance.now() + 2600;
  }

  /** What the player lost by dying, shown under the countdown. */
  noteDeath(droppedBag: boolean): void {
    set(this.deathNote, droppedBag ? 'Túi đồ rơi tại chỗ. Quay lại đó để nhặt.' : '');
  }

  update(frame: PlayHudFrame): void {
    if (!this.visible) return;
    const { player, progress } = frame;
    const { caster, vitals } = player;

    this.core.style.opacity = frame.covered ? '0' : '1';
    const hp = vitals.hp / vitals.maxHp;
    grow(this.hpFill, hp);
    grow(this.hpLost, hp);
    this.hpBar.classList.toggle('low', hp > 0 && hp < 0.25);
    set(this.hpText, `${whole(Math.ceil(vitals.hp))} / ${whole(vitals.maxHp)}`);
    grow(this.mpFill, caster.mana / caster.maxMana);
    set(this.mpText, `${whole(Math.floor(caster.mana))} / ${whole(caster.maxMana)}`);
    set(this.level, String(progress.level));
    this.level.classList.toggle('long', progress.level > 999);
    this.level.title = `Cấp ${progress.level}`;

    grow(this.staminaFill, player.stamina / 100);
    this.stamina.style.opacity = player.stamina < 99.5 ? '1' : '0';
    this.stamina.classList.toggle('spent', player.stamina < 20);

    // breath shows while it matters: under water, until it is full again
    const gills = player.effects.gillsLeft;
    const holding = player.breath < SWIM.breath || frame.submerged;
    show(this.breath, holding);
    if (holding) {
      grow(this.breathFill, gills > 0 ? 1 : player.breath / SWIM.breath);
      this.breath.classList.toggle('low', gills <= 0 && player.breath < 15);
      set(
        this.breathText,
        gills > 0 ? `Thở dưới nước ${Math.floor(gills / 60)}:${String(Math.floor(gills % 60)).padStart(2, '0')}` : player.breath > 0 ? `Hơi thở ${Math.ceil(player.breath)} giây` : 'Hết hơi!',
      );
    }

    if (progress.level >= MAX_LEVEL) {
      grow(this.expFill, 1);
      set(this.expText, 'Cấp tối đa');
    } else {
      const need = expToNext(progress.level);
      grow(this.expFill, progress.exp / need);
      set(this.expText, `Kinh nghiệm ${whole(progress.exp)} / ${whole(need)}`);
    }

    this.slots.forEach((v, i) => this.updateSlot(v, i, player));

    const chant = caster.chantingSpell;
    show(this.cast, chant !== null && chant !== undefined, 'block');
    if (chant) {
      const name = getSpellPresentation(chant.id)?.name ?? chant.id;
      grow(this.castFill, caster.castProgress);
      this.cast.classList.toggle('ready', caster.castReady);
      set(this.castText, caster.castReady ? `${name}: thả phím để phóng` : `${name} ${Math.max(0.1, caster.castTimeLeft).toFixed(1)}s`);
    }

    show(this.death, !player.alive && !frame.busy);
    if (!player.alive) set(this.deathCount, `Hồi sinh sau ${Math.max(1, Math.ceil(player.deathTimer))} giây`);

    this.levelUp.classList.toggle('on', performance.now() < this.levelUpUntil);
    this.updateTip(frame);
  }

  private updateSlot(v: SlotView, i: number, player: PlayerSim): void {
    const { caster, effects } = player;
    const spell = caster.slots[i] ?? null;
    if (v.spell !== (spell?.id ?? null)) {
      v.spell = spell?.id ?? null;
      v.pic.replaceChildren(...(spell ? [spellIcon(spell.id)] : []));
      v.box.classList.toggle('empty', !spell);
      v.box.title = spell ? (getSpellPresentation(spell.id)?.name ?? spell.id) : '';
    }
    const waiting = caster.cooldownFraction(i);
    v.cd.style.setProperty('--cd', waiting.toFixed(3));
    // a form on the player counts its own time down in the slot that started it
    const form = spell?.shift?.kind === player.form ? effects.formLeft : 0;
    const left = form > 0 ? form : caster.cooldownLeft(i);
    set(v.time, left <= 0 ? '' : left >= 60 ? `${Math.ceil(left / 60)}p` : left < 3 && form <= 0 ? Math.max(0.1, left).toFixed(1) : String(Math.ceil(left)));
    const active = caster.castingSlot === i;
    v.box.classList.toggle('casting', active || form > 0);
    v.box.classList.toggle('ready', active && caster.castReady);
    v.box.classList.toggle('poor', !!spell && (spell.activation === 'instant' || spell.activation === 'cast') && caster.mana < spellManaCostAtTier(spell));
  }

  private updateTip(frame: PlayHudFrame): void {
    const tip = this.currentTip();
    this.swimFrom = frame.player.swimming ? this.swimFrom || performance.now() : 0;
    let id = '';
    if (frame.busy || !frame.player.alive || frame.player.caster.chantingSpell) id = '';
    else if (!frame.locked) id = 'click';
    else if (frame.player.swimming) id = performance.now() - this.swimFrom < SWIM_TIP_MS ? 'swim' : '';
    else if (tip) id = tip.id;
    if (id === this.shownTip) return;
    this.shownTip = id;
    show(this.tip, id !== '');
    this.tip.classList.toggle('click', id === 'click');
    if (id === 'click') this.tip.replaceChildren('Nhấp chuột để điều khiển nhân vật');
    else if (id === 'swim') this.tip.replaceChildren(...keyed(['Space'], 'bơi lên', ['C'], 'lặn xuống', ['Shift'], 'bơi nhanh'));
    else if (tip) this.tip.replaceChildren(...tip.keys.map(key), tip.text);
  }
}
