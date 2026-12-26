/**
 * What a shapeshifted player looks like: a wolf, the monster (or villager) a disguise copies, or a giant beast.
 * Add `group` to the player's own group and hide the normal body while `update` returns true.
 */
import * as THREE from 'three';
import { BASIC_COMBO } from '@shared/combat';
import { MONSTERS, type MonsterDef } from '@shared/gameData';
import { monsterBodyMetrics } from '@shared/monsterMetrics';
import type { MonsterAiState } from '@shared/monsterSim';
import { FORM_KINDS, formLookMonster } from '@shared/playerEffects';
import type { ShiftDef } from '@shared/spells';
import { Humanoid } from './Humanoid';
import { HumanoidAnimator, type HumanoidAnimationState } from './HumanoidAnimator';
import { MonsterBody } from './MonsterBody';
import { loadCreatureModel } from './monsters/creatures';

const SCOUT = { id: 'dire_wolf', height: 0.95 };
const GIANT = { id: 'giant_bear', height: 4.6 };
/** Copies of very large monsters are shrunk to this. */
const MAX_DISGUISE_HEIGHT = 3.2;
const VILLAGER = { skin: 0xd9ab84, shirt: 0x7d8a5a, pants: 0x4a3b2c, hair: 0x3a2618 };

/** Fetches the model during the chant, so the stand-in body is not seen. */
export function preloadForm(kind: ShiftDef['kind']): void {
  if (kind !== 'disguise') void loadCreatureModel(kind === 'giant' ? GIANT.id : SCOUT.id);
}

export class FormBody {
  readonly group = new THREE.Group();
  /** Height of the current form, 0 without one. */
  height = 0;
  private key = 0;
  private beast: MonsterBody | null = null;
  private person: { body: Humanoid; animator: HumanoidAnimator } | null = null;
  private phase = 0;
  private flash = 0;

  /** `onChange` is called when a form starts or ends, for the puff of smoke. */
  constructor(private readonly onChange: () => void) {}

  update(form: number, look: number, s: HumanoidAnimationState): boolean {
    const key = form * 10000 + look;
    if (key !== this.key) {
      this.key = key;
      this.build(form, look);
      this.onChange();
    }
    this.person?.animator.update(s);
    if (this.beast) this.poseBeast(this.beast, s);
    return form > 0;
  }

  setFlash(v: number): void {
    if (v === this.flash) return;
    this.flash = v;
    this.beast?.setFlash(v);
    this.person?.body.setFlash(v);
  }

  private build(form: number, look: number): void {
    this.dispose();
    const kind = FORM_KINDS[form] ?? 'none';
    if (kind === 'none') return;
    const copied = kind === 'disguise' ? formLookMonster(look) : undefined;
    if (kind === 'disguise' && !copied) {
      const body = new Humanoid(1.7, VILLAGER, { outfit: 'citizen' });
      this.person = { body, animator: new HumanoidAnimator(body) };
      this.height = 1.7;
      this.group.add(body.group);
      return;
    }
    const size = kind === 'giant' ? GIANT : SCOUT;
    const def = copied ?? MONSTERS.get(size.id);
    if (!def) return;
    const natural = monsterBodyMetrics(def as MonsterDef).height;
    this.beast = new MonsterBody(def, copied ? Math.min(1, MAX_DISGUISE_HEIGHT / natural) : size.height / natural);
    this.height = this.beast.height;
    this.group.add(this.beast.group);
  }

  private poseBeast(body: MonsterBody, s: HumanoidAnimationState): void {
    if (s.moving) this.phase += s.dt * s.speed * (4 / Math.max(0.6, Math.sqrt(body.height)));
    let state: MonsterAiState = 'chase';
    let time = s.time;
    let duration = 0;
    if (s.action === 'attack') {
      const { hitTime, duration: whole } = s.attack ?? BASIC_COMBO[0];
      const winding = s.actionTime < hitTime;
      state = winding ? 'windup' : 'recover';
      time = winding ? s.actionTime : s.actionTime - hitTime;
      duration = winding ? hitTime : whole - hitTime;
    } else if (s.action === 'dodge') {
      state = 'dash';
      time = s.actionTime;
      duration = s.actionDuration;
    } else if (s.action === 'stagger' || s.action === 'flinch') {
      state = 'flinch';
      time = s.actionTime;
      duration = s.actionDuration;
    }
    body.pose({ state, time, duration, phase: this.phase, moving: s.moving, dt: s.dt, now: s.time });
  }

  dispose(): void {
    if (this.beast) {
      this.group.remove(this.beast.group);
      this.beast.dispose();
    }
    if (this.person) {
      this.group.remove(this.person.body.group);
      this.person.body.dispose();
    }
    this.beast = this.person = null;
    this.height = 0;
    this.flash = 0;
  }
}
