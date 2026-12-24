/**
 * What a monster looks like: its own rigged model when the species has one (`monsters/creatures.ts`), otherwise a
 * stand-in picked from its category (`monsters/PlanBody.ts`). The stand-in also covers the moments before a model has
 * loaded, or a failed download.
 */
import * as THREE from 'three';
import type { MonsterDef } from '@shared/gameData';
import { MAX_VISUAL_HEIGHT, monsterBodyMetrics } from '@shared/monsterMetrics';
import { CreatureBody } from './monsters/CreatureBody';
import { creatureModel, loadCreatureModel } from './monsters/creatures';
import { PlanBody } from './monsters/PlanBody';
import type { MonsterPose } from './monsters/pose';

export { MAX_VISUAL_HEIGHT };

export class MonsterBody {
  readonly group = new THREE.Group();
  readonly height: number;
  private look: CreatureBody | PlanBody;
  private disposed = false;

  constructor(def: MonsterDef, scale = 1) {
    this.height = monsterBodyMetrics(def, scale).height;
    const model = creatureModel(def.id);
    this.look = model ? new CreatureBody(model, this.height) : new PlanBody(def, scale);
    this.group.add(this.look.group);
    if (model) return;
    void loadCreatureModel(def.id)?.then((loaded) => {
      if (!loaded || this.disposed) return;
      this.group.remove(this.look.group);
      this.look.dispose();
      this.look = new CreatureBody(loaded, this.height);
      this.group.add(this.look.group);
    });
  }

  pose(p: MonsterPose): void {
    this.look.pose(p);
  }

  setFlash(v: number): void {
    this.setFlashColor(v, 0.9, 0.12, 0.1);
  }

  /** Arbitrary emissive hit flash (0..1 intensity with linear RGB tint). */
  setFlashColor(v: number, r: number, g: number, b: number): void {
    this.look.setFlashColor(v, r, g, b);
  }

  setOpacity(a: number): void {
    this.group.visible = a > 0.02;
    this.group.scale.setScalar(Math.max(0.02, a));
  }

  dispose(): void {
    this.disposed = true;
    this.look.dispose();
  }
}
