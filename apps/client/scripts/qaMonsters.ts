/**
 * Monster models QA (`npm run qa:monsters`), no browser needed.
 *
 * Species with their own model: drawing budget, height against the game data, feet on the ground while standing and
 * walking, every AI state inside the culling bounds. All other species: the stand-in body builds and moves.
 *
 *   --shots[=dir]  also photographs each model in its main poses (needs Chrome or Edge)
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { isBoss, MONSTERS } from '../../../packages/shared/src/gameData.ts';
import { monsterBodyMetrics } from '../../../packages/shared/src/monsterMetrics.ts';
import type { MonsterAiState } from '../../../packages/shared/src/monsterSim.ts';
import { CreatureBody } from '../src/game/monsters/CreatureBody.ts';
import { CREATURES, readCreatureModel, type CreatureModel } from '../src/game/monsters/creatures.ts';
import { PlanBody } from '../src/game/monsters/PlanBody.ts';

const ASSETS = 'apps/client/public/assets/creatures';
const BUDGET = { near: 6000, nearCalls: 4, far: 1700, farCalls: 1 };
/** Bosses fill the screen and come one at a time. */
const BOSS_BUDGET = { near: 13000, nearCalls: 4, far: 3400, farCalls: 1 };
/** The two great dragons have faces and scales as fine as a player would expect of a showpiece; they are rare and stand alone. */
const DRAGON_BUDGET = { near: 56000, nearCalls: 1, far: 12200, farCalls: 1 };
const STATES: ReadonlyArray<readonly [MonsterAiState, number]> = [
  ['idle', 0], ['chase', 0], ['windup', 0.5], ['recover', 0.5], ['dash', 0.4], ['flinch', 0.3], ['knockdown', 1.4], ['dead', 0], ['hidden', 0],
];

let failed = 0;
function test(name: string, run: () => void): void {
  try {
    run();
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name}\n      ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
  }
}

/** Reads a GLB without its pictures, which Node cannot decode. */
async function load(id: string): Promise<CreatureModel> {
  const glb = readFileSync(`${ASSETS}/${id}.glb`);
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength));
  for (const m of json.materials) {
    delete m.normalTexture;
    delete m.pbrMetallicRoughness.baseColorTexture;
    delete m.pbrMetallicRoughness.metallicRoughnessTexture;
  }
  for (const key of ['textures', 'images', 'samplers']) delete json[key];
  json.extensionsUsed = json.extensionsRequired = ['KHR_mesh_quantization'];
  const text = Buffer.from(JSON.stringify(json));
  const chunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const bin = glb.subarray(20 + jsonLength);
  const head = Buffer.from(glb.subarray(0, 20));
  head.writeUInt32LE(20 + chunk.length + bin.length, 8);
  head.writeUInt32LE(chunk.length, 12);
  const all = Buffer.concat([head, chunk, bin]);
  const gltf = await new GLTFLoader().parseAsync(all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength) as ArrayBuffer, '');
  return readCreatureModel(CREATURES[id], gltf as never);
}

const meshes = (body: CreatureBody, level: number): THREE.SkinnedMesh[] => {
  const lod = body.group.children.find((c) => (c as THREE.LOD).isLOD) as THREE.LOD;
  return lod.levels[level].object.children as THREE.SkinnedMesh[];
};
const triangles = (list: readonly THREE.SkinnedMesh[]): number => list.reduce((s, m) => s + m.geometry.index!.count / 3, 0);

/** Bounds of the skinned vertices, metres. */
function bounds(body: CreatureBody, every = 3): THREE.Box3 {
  body.group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const mesh of meshes(body, 0)) {
    mesh.skeleton.update();
    for (let i = 0; i < mesh.geometry.attributes.position.count; i += every) box.expandByPoint(mesh.localToWorld(mesh.getVertexPosition(i, v)));
  }
  return box;
}

// every body starts its idle motion at a random moment; the same ones each run, so a failure can be repeated
let turn = 0;
Math.random = () => (turn = (turn + 0.618034) % 1);

const asked = process.argv.filter((a) => Object.hasOwn(CREATURES, a));
for (const id of asked.length ? asked : Object.keys(CREATURES)) {
  const def = MONSTERS.get(id);
  assert(def, `${id} is not in the game data`);
  // the size it has in the game, where colossi are capped
  const h = monsterBodyMetrics(def).height;
  const model = await load(id);
  const body = new CreatureBody(model, h);
  const pose = (state: MonsterAiState, time: number, duration: number, phase = 0, moving = false, skill?: string, now = 3 + time): void =>
    body.pose({ state, time, duration, phase, moving, dt: 0.5, now, skill });

  test(`${def.nameVi}: trong ngân sách vẽ`, () => {
    const [near, far] = [meshes(body, 0), meshes(body, 1)];
    const budget = def.id === 'tiamat' || def.id === 'mengzhang' ? DRAGON_BUDGET : isBoss(def) ? BOSS_BUDGET : BUDGET;
    assert(near.length <= budget.nearCalls && triangles(near) <= budget.near, `gần: ${near.length} lệnh vẽ, ${triangles(near)} tam giác`);
    assert(far.length <= budget.farCalls && triangles(far) <= budget.far, `xa: ${far.length} lệnh vẽ, ${triangles(far)} tam giác`);
  });

  test(`${def.nameVi}: cao đúng dữ liệu, đứng trên mặt đất`, () => {
    const hover = CREATURES[id].hover;
    if (hover !== undefined) {
      // bodies start at a random moment of their bobbing: look at many, not at one
      const low = Array.from({ length: 30 }, (_, i) => {
        pose('idle', 0, 0, 0, false, undefined, i * 1.37);
        return bounds(body, 2).min.y;
      }).sort((x, y) => x - y);
      const middle = low[15];
      assert(low[0] > hover * 0.2, `có lúc chỉ cách đất ${low[0].toFixed(3)} m`);
      assert(middle > hover * 0.6 && middle < hover * 1.4, `bay cách đất ${middle.toFixed(3)} m, cần khoảng ${hover} m`);
      return;
    }
    pose('idle', 0, 0);
    const box = bounds(body, 1);
    const top = box.max.y;
    assert(Math.abs(top - h) <= h * 0.1, `cao ${top.toFixed(3)} m, dữ liệu ${h} m`);
    assert(Math.abs(box.min.y) <= h * 0.04, `điểm thấp nhất ${box.min.y.toFixed(3)} m`);
  });

  test(`${def.nameVi}: đi không bay, không lún, chân không trượt`, () => {
    const rate = 4 / Math.max(0.6, Math.sqrt(h));
    // flyers lean into their flight, which lifts whatever trails below them
    const hover = CREATURES[id].hover;
    const highest = hover === undefined ? h * 0.09 : h * 0.2 + hover * 1.5;
    const feet = body.group.getObjectByName('root')!;
    const ends: THREE.Object3D[] = [];
    feet.traverse((o) => void (/^(hand|foot|ankle|toe)/.test(o.name) && ends.push(o)));
    const rest = new Map(ends.map((e) => [e, 0]));
    pose('idle', 0, 0);
    body.group.updateMatrixWorld(true);
    for (const e of ends) rest.set(e, e.getWorldPosition(new THREE.Vector3()).y);
    // hands of two-legged species are no feet
    ends.splice(0, ends.length, ...ends.filter((e) => rest.get(e)! < h * 0.2));
    for (let i = 0; i < 12; i++) pose('chase', 0, 0, 0, true); // settle into the walk
    let slip = 0;
    let steps = 0;
    const last = new Map<THREE.Object3D, THREE.Vector3>();
    for (let i = 0; i <= 80; i++) {
      const travelled = i * 0.02;
      pose('chase', 0, 0, travelled * rate, true);
      const box = i % 4 === 0 ? bounds(body, 5) : (body.group.updateMatrixWorld(true), null);
      if (box) assert(box.min.y > -h * 0.09 && box.min.y < highest, `điểm thấp nhất ${box.min.y.toFixed(3)} m khi đi`);
      for (const e of ends) {
        const p = e.getWorldPosition(new THREE.Vector3());
        const q = last.get(e);
        // on the ground in both frames: it should fall behind exactly as fast as the body advances
        if (q && Math.max(p.y, q.y) < rest.get(e)! + h * 0.012) {
          slip += Math.abs(p.z - q.z + 0.02);
          steps += 0.02;
        }
        last.set(e, p);
      }
    }
    // breathing and bobbing go on while walking: look at other moments too
    for (let i = 0; i < 20; i++) {
      pose('chase', 0, 0, i * 0.7, true, undefined, i * 1.37);
      const { y } = bounds(body, 5).min;
      assert(y > -h * 0.09 && y < highest, `điểm thấp nhất ${y.toFixed(3)} m khi đi`);
    }
    // flyers push off nothing; everyone else has to touch the ground
    if (ends.length && hover === undefined) assert(steps > 0 && slip / steps < 0.35, `chân trượt ${((slip / steps) * 100).toFixed(0)}% quãng đường`);
  });

  test(`${def.nameVi}: mọi trạng thái hợp lệ và nằm trong khung cắt`, () => {
    const sphere = meshes(body, 0)[0].boundingSphere!.clone();
    sphere.applyMatrix4(meshes(body, 0)[0].matrixWorld);
    for (const skill of [undefined, ...def.skills, ...(def.phases ?? []).flatMap((p) => p.skills)]) for (const [state, duration] of STATES) for (let i = 0; i <= 6; i++) {
      pose(state, ((duration || 1.5) * i) / 6, duration, i, state === 'chase', skill);
      const box = bounds(body, 7);
      const at = `${state} ${i}/6 ${skill ?? ''}`;
      assert(Number.isFinite(box.min.y + box.max.y + box.min.x + box.max.z), `${at}: toạ độ hỏng`);
      assert(box.min.y > -h * 0.16, `${at}: lún ${(-box.min.y).toFixed(3)} m`);
      assert(sphere.containsPoint(box.min) && sphere.containsPoint(box.max), `${at}: vượt khung cắt`);
    }
  });
  body.dispose();
}

test('Các loài chưa có mô hình riêng vẫn dựng và cử động được', () => {
  for (const def of MONSTERS.values()) {
    if (Object.hasOwn(CREATURES, def.id)) continue;
    const body = new PlanBody(def);
    for (const [state, duration] of STATES) body.pose({ state, time: 0.1, duration, phase: 1, moving: state === 'chase', dt: 0.016, now: 2 });
    const box = new THREE.Box3().setFromObject(body.group);
    assert(Number.isFinite(box.max.y) && box.max.y > 0, def.id);
    body.dispose();
  }
});

/** Skills with a wind-up of their own worth a picture. */
const SHOWN = new Set(['to_nhen', 'mui_ten', 'dong_dat', 'gai_dat', 'nem_da', 'ban_gai', 'hoi_tho_lua', 'anh_mat_hoa_da', 'phun_muc', 'voi_nuoc', 'nguyen_rua', 'gam_hieu_trieu', 'chua_mua_noc']);
const shots = process.argv.find((a) => a.startsWith('--shots'));
if (shots) await photograph(shots.split('=')[1] ?? 'qa-monsters');
console.log(failed ? `\n${failed} bài hỏng` : '\nTất cả đạt');
process.exit(failed ? 1 : 0);

async function photograph(dir: string): Promise<void> {
  const require = createRequire(resolve('package.json'));
  const { chromium } = require('playwright-core') as typeof import('playwright-core');
  const sharp = require('sharp') as typeof import('sharp').default;
  const { createServer } = await import('vite');
  const exe = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
  ].find((p) => p && existsSync(p));
  if (!exe) throw new Error('Không tìm thấy Chrome hoặc Edge; đặt CHROME_PATH');
  mkdirSync(dir, { recursive: true });
  const server = await createServer({ root: 'apps/client', configFile: 'apps/client/vite.config.ts', server: { port: 5187, strictPort: false, hmr: false }, logLevel: 'error' });
  await server.listen();
  const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist', '--use-gl=angle', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 640, height: 480 } })).newPage();
    page.on('pageerror', (e) => console.log('Lỗi trang:', e.message));
    page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && console.log('Console:', m.text()));
    await page.goto(`${server.resolvedUrls!.local[0]}monsters.html`);
    await page.waitForFunction('window.monsterViewer');
    await page.evaluate('document.body.classList.add("shot")');
    await page.evaluate('window.monsterViewer.ready');
    for (const id of asked.length ? asked : Object.keys(CREATURES)) {
      const def = MONSTERS.get(id)!;
      const web = def.skills.find((s) => SHOWN.has(s)) ?? '';
      await page.evaluate(`window.monsterViewer.show(${JSON.stringify(id)})`);
      const { box: b } = (await page.evaluate(`window.monsterViewer.shoot(0, [0, 0, 0], 10, 0, 0)`)) as { box: number[] };
      const d = 3.1 * Math.max(b[4] - b[1], (b[3] - b[0]) * 0.8, (b[5] - b[2]) * 0.8);
      const poses: Array<[state: string, seconds: number, yaw: number, pitch: number, skill?: string]> = [
        ['idle', 0.2, 90, 8], ['idle', 0.2, 0, 8], ['idle', 0.2, 40, 14],
        ['walk', 1.1, 70, 10], ['walk', 1.15, 70, 10], ['walk', 1.2, 70, 10],
        ['windup', 0.42, 60, 8], ['recover', 0.06, 60, 8], [web ? 'windup' : 'flinch', web ? 0.42 : 0.15, 60, 8, web],
        ['knockdown', 0.6, 60, 14], ['dead', 1.5, 40, 22], ['hidden', 0.4, 40, 14],
        ['idle', 0.2, 180, 10], ['idle', 0.2, 20, 5, 'face'],
      ];
      const images: Buffer[] = [];
      for (const [state, seconds, yaw, pitch, about] of poses) {
        const face = about === 'face'; // close-up of the head
        const skill = face ? '' : about;
        await page.evaluate(`window.monsterViewer.show(${JSON.stringify(id)}, ${JSON.stringify(state)}, ${JSON.stringify(skill ?? '')})`);
        const at = face ? ((await page.evaluate('window.monsterViewer.bone("head")')) as number[]) : [0, (b[1] + b[4]) * 0.48, 0];
        await page.evaluate(`window.monsterViewer.shoot(${seconds}, ${JSON.stringify(at)}, ${face ? d * 0.38 : d}, ${yaw}, ${pitch})`);
        images.push(await page.screenshot());
      }
      await sharp({ create: { width: 1920, height: 2400, channels: 3, background: '#fff' } })
        .composite(images.map((input, i) => ({ input, left: (i % 3) * 640, top: Math.floor(i / 3) * 480 })))
        .jpeg({ quality: 88 })
        .toFile(`${dir}/${id}.jpg`);
      console.log(`Ảnh: ${dir}/${id}.jpg`);
    }
  } finally {
    await browser.close();
    await server.close();
  }
}
