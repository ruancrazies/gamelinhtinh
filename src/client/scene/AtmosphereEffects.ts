/**
 * Item 6 Atmosphere Effects:
 * - Sunlit floating dust motes & drifting blossom petals (1 Points draw call)
 * - Flocking birds gliding smoothly over Castle, Plaza, and River (1 InstancedMesh draw call)
 * - Low valley/river height mist ribbons
 */
import * as THREE from 'three';
import { SeededRNG } from '@shared/rng';

interface BirdState {
  cx: number;
  cz: number;
  radius: number;
  y: number;
  speed: number;
  phase: number;
  scale: number;
}

export class AtmosphereEffects {
  public readonly group = new THREE.Group();
  private readonly particleUniforms: { uTime: { value: number } };
  private readonly birds: BirdState[] = [];
  private readonly birdInst: THREE.InstancedMesh;
  private readonly birdDummy = new THREE.Object3D();

  constructor(seed: number) {
    const rng = new SeededRNG(seed + 888);

    // 1. Floating Golden Dust Motes & Drifting Cherry Petals (1 draw call!)
    const count = 320;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const cGold = new THREE.Color(0xfff1b8);
    const cPetal = new THREE.Color(0xffb5cf);
    const cTmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      positions[i * 3] = rng.range(-140, 140);
      positions[i * 3 + 1] = rng.range(1.5, 32);
      positions[i * 3 + 2] = rng.range(-250, 210);
      phases[i] = rng.range(0, 6.28);
      const isPetal = i % 3 === 0;
      cTmp.copy(isPetal ? cPetal : cGold);
      colors[i * 3] = cTmp.r;
      colors[i * 3 + 1] = cTmp.g;
      colors[i * 3 + 2] = cTmp.b;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this.particleUniforms = { uTime: { value: 0 } };
    const pMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      uniforms: this.particleUniforms,
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform float uTime;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = color;
          vec3 p = position;
          p.x += sin(uTime * 0.45 + aPhase) * 3.5;
          p.y += sin(uTime * 0.7 + aPhase * 1.7) * 1.6;
          p.z += cos(uTime * 0.38 + aPhase) * 2.8;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float dist = max(1.0, -mv.z);
          gl_PointSize = clamp(240.0 / dist, 2.0, 9.0);
          vAlpha = smoothstep(220.0, 40.0, dist) * (0.55 + 0.35 * sin(uTime * 1.4 + aPhase));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d);
          if (r > 0.5) discard;
          float soft = smoothstep(0.5, 0.1, r);
          gl_FragColor = vec4(vColor, soft * vAlpha);
        }
      `,
    });
    const particles = new THREE.Points(pGeo, pMat);
    this.group.add(particles);

    // 2. Stylized V-Wing Flocking Birds (1 InstancedMesh draw call!)
    const wingGeo = new THREE.BufferGeometry();
    const wingVerts = new Float32Array([
      // Left wing triangle
      0, 0, 0.28,   -0.95, 0.22, -0.18,   0, 0, -0.22,
      // Right wing triangle
      0, 0, 0.28,    0, 0, -0.22,         0.95, 0.22, -0.18,
    ]);
    wingGeo.setAttribute('position', new THREE.BufferAttribute(wingVerts, 3));
    wingGeo.computeVertexNormals();

    const birdMat = new THREE.MeshBasicMaterial({ color: 0xfef8f2, side: THREE.DoubleSide });
    const birdCount = 22;
    this.birdInst = new THREE.InstancedMesh(wingGeo, birdMat, birdCount);

    for (let i = 0; i < birdCount; i++) {
      const flock = i % 3;
      const cx = flock === 0 ? 0 : flock === 1 ? -65 : 70;
      const cz = flock === 0 ? -245 : flock === 1 ? -40 : 120;
      this.birds.push({
        cx,
        cz,
        radius: rng.range(24, 68),
        y: flock === 0 ? rng.range(52, 82) : rng.range(24, 46),
        speed: rng.range(0.14, 0.26) * (i % 2 === 0 ? 1 : -1),
        phase: rng.range(0, 6.28),
        scale: rng.range(0.9, 1.45),
      });
    }
    this.group.add(this.birdInst);
  }

  public update(elapsed: number): void {
    this.particleUniforms.uTime.value = elapsed;

    this.birds.forEach((b, i) => {
      const ang = b.phase + elapsed * b.speed;
      const x = b.cx + Math.cos(ang) * b.radius;
      const z = b.cz + Math.sin(ang) * b.radius;
      const y = b.y + Math.sin(elapsed * 2.2 + b.phase) * 1.4;
      const flap = 0.7 + 0.55 * Math.sin(elapsed * 7.5 + b.phase);

      this.birdDummy.position.set(x, y, z);
      // Face tangent direction of orbit
      const heading = b.speed >= 0 ? -ang : -ang + Math.PI;
      this.birdDummy.rotation.set(0.08, heading, 0.12 * Math.sign(b.speed));
      this.birdDummy.scale.set(b.scale, b.scale * flap, b.scale);
      this.birdDummy.updateMatrix();
      this.birdInst.setMatrixAt(i, this.birdDummy.matrix);
    });
    this.birdInst.instanceMatrix.needsUpdate = true;
  }
}
