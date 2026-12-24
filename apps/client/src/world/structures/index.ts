/** Builds the visible part of a region structure from its shared plan. */
import * as THREE from 'three';
import { CaveField } from '@shared/caveField';
import type { StructurePlan } from '@shared/structures';
import { bakeCaveLight, drawCave, type Ground } from './caves';
import { Writer, type Layer, type StructureMaterials } from './kit';
import { drawBlock, drawColumn, drawDeck, drawDisc, drawHall, drawHelix, drawHouse, drawRock, drawSpan, drawStairs, drawTower, drawTree, drawWall, type Opening } from './modules';
import { LOOKS } from './looks';
import { drawProp } from './props';

export { createStructureMaterials, type StructureMaterials } from './kit';

export interface BuiltStructure {
  layers: Record<Layer, THREE.Group>;
  /** Lamps in site-local coordinates. */
  lights: Writer['lights'];
}

/**
 * Builds in small steps, so that a structure can appear while playing without a frozen frame: keep calling `next()`.
 * `terrain(x, z)` = terrain height at a site-local point, relative to the site.
 */
export function* buildStructure(plan: StructurePlan, terrain: Ground, materials: StructureMaterials): Generator<void, BuiltStructure> {
  const w = new Writer();
  const cave = plan.modules.find((m) => m.k === 'cave');
  const field = cave?.k === 'cave' && cave.rooms.some((r) => r.shape) ? new CaveField(cave, terrain) : null;
  /** What modules stand on: the terrain, or the floor of a natural cave. */
  const ground: Ground = (x, z) => field?.floorAt(x, z) ?? terrain(x, z);
  const rooms = plan.modules.flatMap((m) => (m.k === 'cave' ? m.rooms : []));
  const inCave = (x: number, z: number): boolean => field ? field.open(x, z) > 0 : rooms.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);

  let style: string | undefined;
  for (const m of plan.modules) if ('look' in m && m.look && m.look in LOOKS) { style = m.look; break; }

  // railings stay open where stairs and bridges arrive
  const gaps: Opening[] = [];
  for (const m of plan.modules) {
    if (m.k === 'stairs') {
      const ry = m.ry ?? 0;
      gaps.push({ x: m.x + Math.sin(ry) * m.run, z: m.z + Math.cos(ry) * m.run, y: (m.y ?? 0) + m.rise, r: m.w / 2 + 0.7 });
    } else if (m.k === 'span') {
      gaps.push({ x: m.x0, z: m.z0, y: m.y0, r: m.w / 2 + 0.7 }, { x: m.x1, z: m.z1, y: m.y1, r: m.w / 2 + 0.7 });
    }
  }

  const exits = plan.modules.flatMap((m) => (m.k === 'disc' ? [m.top] : []));

  for (const m of plan.modules) {
    yield;
    if (m.k === 'wall') {
      drawWall(w, m);
      continue;
    }
    if (m.k === 'span') {
      drawSpan(w, m);
      continue;
    }
    if (m.k === 'cave') {
      yield* drawCave(w, m, terrain, field);
      continue;
    }
    const y = (m.y ?? 0) + (m.ground ? ground(m.x, m.z) : (field?.floorAt(m.x, m.z) ?? 0));
    const draw = (): void => {
      switch (m.k) {
        case 'tower': return drawTower(w, m, y);
        case 'block': return drawBlock(w, m, y);
        case 'house': return drawHouse(w, m, y);
        case 'hall': return drawHall(w, m, y);
        case 'column': return drawColumn(w, m, y);
        case 'stairs': return drawStairs(w, m, y);
        case 'deck': return drawDeck(w, m, y, gaps);
        case 'disc': return drawDisc(w, m, y, gaps);
        case 'helix': return drawHelix(w, m, y, exits);
        case 'rock': return drawRock(w, m, y);
        case 'tree': return drawTree(w, m, y);
        case 'prop': return drawProp(w, m, y, ground, style);
      }
    };
    if (inCave(m.x, m.z) && !(m.k === 'prop' && (m.kind === 'pyramid' || m.kind === 'front'))) w.on('inside', draw);
    else draw();
  }
  yield;
  if (field) yield* bakeCaveLight(w, field);
  return { layers: w.finish(materials), lights: w.lights };
}
