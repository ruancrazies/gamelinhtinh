/**
 * The quest givers of `quests/givers.ts` as seen in the world: a person in every town and on the Hub's market (the Hub's
 * two boards already stand), a name above each, and a mark saying what they want. Only shown when playing online.
 */
import * as THREE from 'three';
import { QUEST_GIVERS, type QuestGiver } from '@shared/quests/givers';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';
import { NATION_COLORS, TOWNS } from '@shared/worldTowns';
import type { GiverMark } from '../net/OnlineState';
import { Humanoid } from './Humanoid';
import { HUB_ROLES } from './NpcManager';
import { raceOf } from './TownPopulation';

const DRAW_DISTANCE = 130;
const PLATE_DISTANCE = 34;
/** They turn to a player this close (m). */
const GREET_DISTANCE = 7;
const BOARD_HEIGHT = 2.5;
const GROUND_EVERY = 1;
const MARK_SIZE = 0.95;
/** Closer to the camera than this (m) the mark shrinks, so it never fills the screen. */
const MARK_NEAR = 9;

function markMaterial(sign: string, color: string): THREE.SpriteMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  c.font = '700 116px Georgia,serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = 16;
  c.strokeStyle = '#1a0e08';
  c.strokeText(sign, 64, 68);
  c.fillStyle = color;
  c.fillText(sign, 64, 68);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map, depthWrite: false });
}

interface View {
  readonly giver: QuestGiver;
  readonly mark: THREE.Sprite;
  readonly plate: HTMLDivElement;
  readonly height: number;
  /** Which way they look when nobody is there. */
  readonly rest: number;
  /** Built when first seen; a board has none. */
  body: Humanoid | null;
  y: number;
  groundAt: number;
}

export class QuestGivers {
  readonly group = new THREE.Group();
  private readonly views: readonly View[];
  private readonly materials = { handIn: markMaterial('?', '#ffd24a'), work: markMaterial('!', '#ffd24a'), waiting: markMaterial('?', '#b9bdb4') };
  private readonly tmp = new THREE.Vector3();

  constructor(parent: HTMLElement, private readonly seed: number) {
    this.views = QUEST_GIVERS.map((giver) => {
      const mark = new THREE.Sprite(this.materials.work);
      mark.visible = false;
      this.group.add(mark);
      const plate = document.createElement('div');
      plate.className = 'nameplate giver-plate';
      plate.textContent = giver.name;
      parent.append(plate);
      const town = TOWNS.find((t) => giver.id === `giver_${t.id}`);
      return {
        giver,
        mark,
        plate,
        height: !giver.trades ? BOARD_HEIGHT : town ? raceOf(town).base.height : HUB_ROLES[1].height,
        // towards the well in a town, towards the plaza on the market
        rest: town ? Math.PI : Math.atan2(-giver.x, -giver.z),
        body: null,
        y: 0,
        groundAt: -Infinity,
      };
    });
  }

  private build(v: View): Humanoid {
    const town = TOWNS.find((t) => v.giver.id === `giver_${t.id}`);
    const { height, bulk, colors } = town ? raceOf(town).base : HUB_ROLES[1];
    const body = new Humanoid(height, { ...colors, shirt: NATION_COLORS[v.giver.nation] ?? 0xd99a3a, pants: 0x5b4636 }, { bulk });
    body.group.position.set(v.giver.x, v.y, v.giver.z);
    body.group.rotation.y = v.rest;
    this.group.add(body.group);
    return body;
  }

  update(dt: number, now: number, camera: THREE.PerspectiveCamera, player: { readonly x: number; readonly z: number }, markOf: (giverId: string) => GiverMark, showPlates: boolean): void {
    for (const v of this.views) {
      const { x, z } = v.giver;
      const far = Math.hypot(camera.position.x - x, camera.position.z - z);
      const seen = far < DRAW_DISTANCE;
      if (v.body) v.body.group.visible = seen;
      if (!seen) {
        v.mark.visible = false;
        v.plate.style.display = 'none';
        continue;
      }
      // The ground near a town arrives after the town is first in range.
      if (now - v.groundAt > GROUND_EVERY) {
        v.groundAt = now;
        v.y = getWalkableSurfaceHeight(x, z, this.seed);
      }
      if (v.giver.trades) {
        v.body ??= this.build(v);
        const { group } = v.body;
        group.position.y = v.y;
        const near = Math.hypot(player.x - x, player.z - z);
        const turn = (near < GREET_DISTANCE && near > 0.1 ? Math.atan2(player.x - x, player.z - z) : v.rest) - group.rotation.y;
        group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 5);
        v.body.pose('idle', now + x);
      }
      const mark = markOf(v.giver.id);
      v.mark.visible = mark !== null;
      if (mark) {
        v.mark.material = this.materials[mark];
        v.mark.position.set(x, v.y + v.height + 1.2 + Math.sin(now * 2.4) * 0.07, z);
        v.mark.scale.setScalar(MARK_SIZE * Math.min(1, v.mark.position.distanceTo(camera.position) / MARK_NEAR));
      }
      this.tmp.set(x, v.y + v.height + 0.3, z);
      const readable = showPlates && this.tmp.distanceTo(camera.position) < PLATE_DISTANCE;
      if (readable) this.tmp.project(camera);
      if (!readable || this.tmp.z > 1 || Math.abs(this.tmp.x) > 1.1 || Math.abs(this.tmp.y) > 1.1) {
        v.plate.style.display = 'none';
        continue;
      }
      v.plate.style.display = 'flex';
      v.plate.style.transform = `translate(${(this.tmp.x * 0.5 + 0.5) * window.innerWidth}px,${(-this.tmp.y * 0.5 + 0.5) * window.innerHeight}px) translate(-50%,-100%)`;
    }
  }
}
