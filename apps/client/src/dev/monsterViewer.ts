/**
 * Development page (`/monsters.html`): looks at monster bodies in every state without loading the world.
 *
 * By hand: pick a species and a state, drag to turn, scroll to zoom. From a script: `await monsterViewer.ready`, then
 * `monsterViewer.show(...)` and `monsterViewer.shoot(...)`.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MONSTERS } from '@shared/gameData';
import type { MonsterAiState } from '@shared/monsterSim';
import { MonsterBody } from '../game/MonsterBody';
import { CREATURES, loadCreatureModel } from '../game/monsters/creatures';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc4c4c2);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment()).texture;
scene.environmentIntensity = 0.45;
const sun = new THREE.DirectionalLight(0xfff4e4, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xb4b4b0, roughness: 1 }));
ground.receiveShadow = true;
scene.add(ground);
const camera = new THREE.PerspectiveCamera(24, innerWidth / innerHeight, 0.01, 600);
const controls = new OrbitControls(camera, renderer.domElement);

/** A state to look at; timed ones run once and are followed by `then`. */
const STATES: Record<string, { state: MonsterAiState; seconds: number; then?: string; speed?: number }> = {
  idle: { state: 'idle', seconds: 0 },
  walk: { state: 'chase', seconds: 0, speed: 1 },
  windup: { state: 'windup', seconds: 0.5, then: 'recover' },
  recover: { state: 'recover', seconds: 0.5, then: 'idle' },
  dash: { state: 'dash', seconds: 0.4, then: 'recover' },
  flinch: { state: 'flinch', seconds: 0.3, then: 'idle' },
  knockdown: { state: 'knockdown', seconds: 1.4, then: 'idle' },
  dead: { state: 'dead', seconds: 0 },
  hidden: { state: 'hidden', seconds: 0 },
};

let body: MonsterBody | null = null;
let id = '';
let current = 'idle';
let skill = '';
let time = 0;
let now = 0;
let phase = 0;
let running = true;

function advance(dt: number): void {
  if (!body) return;
  const s = STATES[current];
  now += dt;
  time += dt;
  if (s.seconds && time > s.seconds && s.then) return enter(s.then);
  const speed = s.speed ? MONSTERS.get(id)!.speed : 0;
  phase += dt * (s.state === 'dash' ? 20 : speed * (4 / Math.max(0.6, Math.sqrt(body.height))));
  body.pose({ state: s.state, time, duration: s.seconds, phase, moving: speed > 0, dt, now, skill });
  body.setFlash(0);
}
function enter(name: string): void {
  current = name;
  time = 0;
}

/** Shows a species; resolves once its model is in place. */
async function show(next: string, state = 'idle', withSkill = '', scale = 1): Promise<void> {
  await loadCreatureModel(next);
  if (body) {
    scene.remove(body.group);
    body.dispose();
  }
  id = next;
  body = new MonsterBody(MONSTERS.get(next)!, scale);
  scene.add(body.group);
  // always the detailed model, however far the camera must stand
  body.group.traverse((o) => {
    const lod = o as THREE.LOD;
    if (!lod.isLOD) return;
    lod.autoUpdate = false;
    lod.levels.forEach((l, i) => (l.object.visible = i === 0));
  });
  skill = withSkill;
  now = phase = 0;
  enter(state);
  advance(1 / 60);
}

/** Camera `dist` metres from `at`, `yaw` degrees around (0 = in front, 90 = the creature's left). */
function aim(at: readonly [number, number, number], dist: number, yaw: number, pitch: number): void {
  const [y, p] = [THREE.MathUtils.degToRad(yaw), THREE.MathUtils.degToRad(pitch)];
  controls.target.set(...at);
  camera.position.set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)).multiplyScalar(dist).add(controls.target);
  camera.lookAt(controls.target);
}
function draw(): void {
  const dist = camera.position.distanceTo(controls.target);
  const y = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z) + 0.7;
  sun.target.position.copy(controls.target);
  sun.position.set(Math.sin(y) * 4, 6, Math.cos(y) * 4).multiplyScalar(2).add(controls.target);
  const s = sun.shadow.camera;
  s.left = s.bottom = -dist * 0.4;
  s.right = s.top = dist * 0.4;
  s.updateProjectionMatrix();
  renderer.render(scene, camera);
}

/** Runs the animation to `seconds` from now in fixed steps and draws one frame. */
function shoot(seconds: number, at: readonly [number, number, number], dist: number, yaw: number, pitch: number): { calls: number; triangles: number; box: number[] } {
  running = false;
  for (let t = 0; t < seconds; t += 1 / 60) advance(1 / 60);
  aim(at, dist, yaw, pitch);
  const box = new THREE.Box3();
  body!.group.updateMatrixWorld(true);
  body!.group.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh || !mesh.parent?.visible) return;
    if (!mesh.isSkinnedMesh) return void box.expandByObject(mesh, true);
    mesh.skeleton.update();
    const v = new THREE.Vector3();
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) box.expandByPoint(mesh.localToWorld(mesh.getVertexPosition(i, v)));
  });
  ground.visible = false;
  renderer.shadowMap.enabled = false;
  renderer.render(scene, camera);
  const { calls, triangles } = renderer.info.render;
  ground.visible = true;
  renderer.shadowMap.enabled = true;
  draw();
  return { calls, triangles, box: [...box.min.toArray(), ...box.max.toArray()] };
}

/** Where a bone is now, or the middle of the body. */
function bone(name: string): number[] {
  const b = body!.group.getObjectByName(name);
  body!.group.updateMatrixWorld(true);
  return (b ? b.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, body!.height * 0.6, 0)).toArray();
}

const bar = document.getElementById('bar')!;
const info = document.getElementById('info')!;
const species = document.createElement('select');
const own = [...MONSTERS.values()].sort((a, b) => Number(Object.hasOwn(CREATURES, b.id)) - Number(Object.hasOwn(CREATURES, a.id)));
for (const m of own) species.add(new Option(`${Object.hasOwn(CREATURES, m.id) ? '★ ' : ''}${m.nameVi}`, m.id));
species.onchange = () => {
  running = true;
  void show(species.value).then(() => aim([0, body!.height * 0.45, 0], body!.height * 5 + 0.8, 40, 12));
};
bar.append(species);
for (const name of Object.keys(STATES)) {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => {
    running = true;
    enter(name);
  };
  bar.append(b);
}
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

let last = performance.now();
renderer.setAnimationLoop((ms: number) => {
  const dt = Math.min(0.05, Math.max(0, (ms - last) / 1000));
  last = ms;
  if (!running || !body) return;
  if (dt > 0) advance(dt);
  controls.update();
  draw();
  info.textContent = `${current}  ${renderer.info.render.triangles} tam giác, ${renderer.info.render.calls} lệnh vẽ (cả bóng và nền)`;
});

const ready = show('giant_rat').then(() => aim([0, 0.27, 0], 3.8, 40, 12));
Object.assign(window, { monsterViewer: { ready, show, shoot, bone, species: Object.keys(CREATURES) } });
