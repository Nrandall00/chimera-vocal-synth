import * as THREE from "three";
import type { CompanionState } from "./expression.ts";

const TRAIL_POINTS = 20;

export class GhostVisualEffects {
  private readonly group = new THREE.Group();

  private readonly orbGeometry =
    new THREE.SphereGeometry(0.28, 12, 8);

  private readonly orbMaterial =
    new THREE.MeshBasicMaterial({
      color: 0xc18aff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

  private readonly orb =
    new THREE.Mesh(this.orbGeometry, this.orbMaterial);

  private readonly trailPositions =
    new Float32Array(TRAIL_POINTS * 3);

  private readonly trailGeometry =
    new THREE.BufferGeometry();

  private readonly trailMaterial =
    new THREE.LineBasicMaterial({
      color: 0x9955ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

  private readonly trail: THREE.Line;

  private time = 0;
  private intensity = 0;

  constructor(headGroup: THREE.Group) {
    this.trailGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(
        this.trailPositions,
        3
      ).setUsage(THREE.DynamicDrawUsage)
    );

    this.trail = new THREE.Line(
      this.trailGeometry,
      this.trailMaterial
    );

    this.group.add(this.trail);
    this.group.add(this.orb);

    headGroup.add(this.group);
  }

  update(
    dt: number,
    state: CompanionState,
    reducedMotion: boolean,
    scale = 1
  ): void {
    const delta = Number.isFinite(dt)
      ? Math.max(0, Math.min(dt, 0.05))
      : 0;

    const target =
      state === "thinking" && !reducedMotion
        ? 1
        : 0;

    const speed = target > this.intensity ? 3 : 6;

    this.intensity +=
      (target - this.intensity) *
      (1 - Math.exp(-speed * delta));

    if (this.intensity < 0.001 && target === 0) {
      this.intensity = 0;
    }

    this.group.visible = this.intensity > 0;

    if (!this.group.visible) return;

    this.time += delta;

    this.group.scale.setScalar(
      Number.isFinite(scale) && scale > 0 ? scale : 1
    );

    const angle = this.time * 1.25;

    const orbitPoint = (a: number) => ({
    x: Math.cos(a) * 8.5,
    y: 16.5 + Math.sin(a) * 1.4,
    z: Math.sin(a) * 7.5,
    });

    const point = orbitPoint(angle);

    this.orb.position.set(
      point.x,
      point.y,
      point.z
    );

    for (let i = 0; i < TRAIL_POINTS; i++) {
      const offset = i * 0.045;
      const p = orbitPoint(angle - offset);

      const index = i * 3;

      this.trailPositions[index] = p.x;
      this.trailPositions[index + 1] = p.y;
      this.trailPositions[index + 2] = p.z;
    }

    const position =
      this.trailGeometry.getAttribute(
        "position"
      ) as THREE.BufferAttribute;

    position.needsUpdate = true;

    this.trailGeometry.computeBoundingSphere();

    const pulse =
      0.85 + 0.15 * Math.sin(this.time * 3);

    this.orbMaterial.opacity =
      this.intensity * pulse;

    this.trailMaterial.opacity =
      this.intensity * 0.45;
  }

  dispose(): void {
    this.group.removeFromParent();

    this.orbGeometry.dispose();
    this.orbMaterial.dispose();

    this.trailGeometry.dispose();
    this.trailMaterial.dispose();
  }
}