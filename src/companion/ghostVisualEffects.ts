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
    private readonly haloTexture = (() => {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;

  const ctx = canvas.getContext("2d")!;

  const gradient = ctx.createRadialGradient(
    64, 64, 0,
    64, 64, 64
  );

  gradient.addColorStop(0, "rgba(255,245,255,1)");
  gradient.addColorStop(0.15, "rgba(205,145,255,0.9)");
  gradient.addColorStop(0.4, "rgba(145,70,255,0.35)");
  gradient.addColorStop(1, "rgba(100,30,255,0)");

  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);

  return new THREE.CanvasTexture(canvas);
})();

private readonly haloMaterial =
  new THREE.SpriteMaterial({
    map: this.haloTexture,
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

private readonly halo =
  new THREE.Sprite(this.haloMaterial);
  private readonly secondOrbMaterial =
  new THREE.MeshBasicMaterial({
    color: 0x80eaff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

private readonly secondOrb =
  new THREE.Mesh(
    this.orbGeometry,
    this.secondOrbMaterial
  );

private readonly secondHaloMaterial =
  new THREE.SpriteMaterial({
    map: this.haloTexture,
    color: 0x66dfff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

private readonly secondHalo =
  new THREE.Sprite(this.secondHaloMaterial);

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
  private readonly secondTrailPositions =
  new Float32Array(TRAIL_POINTS * 3);

private readonly secondTrailGeometry =
  new THREE.BufferGeometry();

private readonly secondTrailMaterial =
  new THREE.LineBasicMaterial({
    color: 0x66dfff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

private readonly secondTrail: THREE.Line;

  private time = 0;
  private intensity = 0;
  // Electrical interaction between orbiting particles
private readonly sparkPositions =
  new Float32Array(9 * 3);

private readonly sparkGeometry =
  new THREE.BufferGeometry();

private readonly sparkMaterial =
  new THREE.LineBasicMaterial({
    color: 0xc8aaff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

private readonly spark =
  new THREE.Line(
    this.sparkGeometry,
    this.sparkMaterial
  );

private sparkTime = 0;
private sparkDuration = 0;
private sparkCooldown = 0;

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
    this.secondTrailGeometry.setAttribute(
  "position",
  new THREE.BufferAttribute(
    this.secondTrailPositions,
    3
  ).setUsage(THREE.DynamicDrawUsage)
);

this.secondTrail = new THREE.Line(
  this.secondTrailGeometry,
  this.secondTrailMaterial
);

    this.halo.scale.set(2.6, 2.6, 1);

    this.orb.add(this.halo);

    this.group.add(this.trail);
    this.group.add(this.orb);
    this.secondOrb.scale.setScalar(0.8);

this.secondHalo.scale.set(2.8, 2.8, 1);

this.secondOrb.add(this.secondHalo);

this.group.add(this.secondOrb);
this.group.add(this.secondTrail);
this.sparkGeometry.setAttribute(
  "position",
  new THREE.BufferAttribute(
    this.sparkPositions,
    3
  ).setUsage(THREE.DynamicDrawUsage)
);

this.spark.visible = false;

this.group.add(this.spark);

    headGroup.add(this.group);
  }

  update(
    dt: number,
    state: CompanionState,
    reducedMotion: boolean,
    scale = 1
  ): void {
    // Stop immediately when the display suspends decorative motion.
    if (reducedMotion) {
      this.group.visible = false;
      this.intensity = this.sparkDuration = 0;
      return;
    }
    const delta = Number.isFinite(dt)
      ? Math.max(0, Math.min(dt, 0.05))
      : 0;

    const target =
      state === "thinking"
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
    const secondAngle =
  -this.time * 0.95 + Math.PI / 2;

this.secondOrb.position.set(
  Math.cos(secondAngle) * 7.8,
  16.5 + Math.sin(secondAngle) * 2,
  Math.sin(secondAngle) * 8.1
);
// Measure the distance between the two orbiting lights.
const orbDistance = this.orb.position.distanceTo(
  this.secondOrb.position
);

// Advance the spark cooldown.
this.sparkCooldown = Math.max(
  0,
  this.sparkCooldown - delta
);

// Trigger a brief electrical connection when the orbs
// approach each other.
if (
  orbDistance < 4.5 &&
  this.sparkCooldown === 0 &&
  this.sparkDuration <= 0 &&
  this.intensity > 0.8
) {
  this.sparkDuration = 0.18;
  this.sparkTime = 0;
  this.sparkCooldown = 1.5;
}

    for (let i = 0; i < TRAIL_POINTS; i++) {
      const offset = i * 0.045;
      const p = orbitPoint(angle - offset);

      const index = i * 3;

      this.trailPositions[index] = p.x;
      this.trailPositions[index + 1] = p.y;
      this.trailPositions[index + 2] = p.z;
    }
    for (let i = 0; i < TRAIL_POINTS; i++) {
  const offset = i * 0.045;

  // The blue orb travels in the opposite direction.
  const a = secondAngle + offset;

  const index = i * 3;

  this.secondTrailPositions[index] =
    Math.cos(a) * 7.8;

  this.secondTrailPositions[index + 1] =
    16.5 + Math.sin(a) * 2;

  this.secondTrailPositions[index + 2] =
    Math.sin(a) * 8.1;
}

const secondPosition =
  this.secondTrailGeometry.getAttribute(
    "position"
  ) as THREE.BufferAttribute;

secondPosition.needsUpdate = true;

this.secondTrailGeometry.computeBoundingSphere();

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
      this.haloMaterial.opacity =
  this.intensity * pulse * 0.85;
  this.secondOrbMaterial.opacity =
  this.intensity * pulse * 0.9;

this.secondHaloMaterial.opacity =
  this.intensity * pulse * 0.7;

    this.trailMaterial.opacity =
      this.intensity * 0.45;
    this.secondTrailMaterial.opacity =
        this.intensity * 0.45;
        // Animate the electrical connection.
this.sparkDuration = Math.max(
  0,
  this.sparkDuration - delta
);

this.spark.visible =
  this.sparkDuration > 0 && this.intensity > 0.01;

if (this.spark.visible) {
  this.sparkTime += delta;

  const start = this.orb.position;
  const end = this.secondOrb.position;

  const direction = new THREE.Vector3()
    .subVectors(end, start);

  const side = new THREE.Vector3()
    .crossVectors(direction, new THREE.Vector3(0, 1, 0))
    .normalize();

  const up = new THREE.Vector3()
    .crossVectors(direction, side)
    .normalize();

  for (let i = 0; i < 9; i++) {
    const t = i / 8;

    const point = new THREE.Vector3()
      .lerpVectors(start, end, t);

    if (i > 0 && i < 8) {
      const jitter = 0.35 * Math.sin(Math.PI * t);

      point.addScaledVector(
        side,
        (Math.random() - 0.5) * jitter
      );

      point.addScaledVector(
        up,
        (Math.random() - 0.5) * jitter
      );
    }

    const index = i * 3;

    this.sparkPositions[index] = point.x;
    this.sparkPositions[index + 1] = point.y;
    this.sparkPositions[index + 2] = point.z;
  }

  const attribute = this.sparkGeometry.getAttribute(
    "position"
  ) as THREE.BufferAttribute;

  attribute.needsUpdate = true;

  this.sparkGeometry.computeBoundingSphere();

  this.sparkMaterial.opacity =
    this.intensity *
    Math.min(1, this.sparkDuration / 0.08) *
    0.9;
} else {
  this.sparkMaterial.opacity = 0;
}
  }

  dispose(): void {
    this.group.removeFromParent();
    this.sparkGeometry.dispose();
    this.sparkMaterial.dispose();

    this.orbGeometry.dispose();
    this.orbMaterial.dispose();
    this.haloMaterial.dispose();
    this.haloTexture.dispose();
    this.secondOrbMaterial.dispose();
    this.secondHaloMaterial.dispose();

    this.trailGeometry.dispose();
    this.trailMaterial.dispose();
    this.secondTrailGeometry.dispose();
    this.secondTrailMaterial.dispose();
  }
}