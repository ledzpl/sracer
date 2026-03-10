import * as THREE from 'three';

// Difficulty presets
export const AI_DIFFICULTY = {
  easy:   { skillRange: [0.35, 0.55], rubberBand: 0.15 },
  normal: { skillRange: [0.55, 0.78], rubberBand: 0.10 },
  hard:   { skillRange: [0.78, 0.95], rubberBand: 0.05 },
};

// AI personality types
export const AI_PERSONALITIES = [
  {
    id: 'aggressive', nameTag: '공격적',
    speedMult: 1.05,
    brakeLate: 0.7,
    laneChangeFreq: 0.02,
    blockingTendency: 0.6,
    mistakeRate: 0.03,
    overtakeAggro: 0.8,
  },
  {
    id: 'defensive', nameTag: '수비적',
    speedMult: 0.97,
    brakeLate: 0.3,
    laneChangeFreq: 0.005,
    blockingTendency: 0.8,
    mistakeRate: 0.005,
    overtakeAggro: 0.3,
  },
  {
    id: 'erratic', nameTag: '불안정',
    speedMult: 1.0,
    brakeLate: 0.5,
    laneChangeFreq: 0.04,
    blockingTendency: 0.2,
    mistakeRate: 0.06,
    overtakeAggro: 0.5,
  },
  {
    id: 'smooth', nameTag: '안정적',
    speedMult: 1.0,
    brakeLate: 0.4,
    laneChangeFreq: 0.008,
    blockingTendency: 0.3,
    mistakeRate: 0.001,
    overtakeAggro: 0.4,
  },
];

export class AIDriver {
  constructor(car, track, skillLevel = 0.8, personality = null) {
    this.car = car;
    this.track = track;
    this.baseSkill = skillLevel;
    this.skill = skillLevel;
    this.lookAhead = 0.03 + (1 - skillLevel) * 0.02;
    this.targetOffset = (Math.random() - 0.5) * 4;
    this.baseSpeedVar = 0.85 + skillLevel * 0.15;
    this.speedVariation = this.baseSpeedVar;
    this.reactionDelay = (1 - skillLevel) * 0.3;
    this._timer = 0;
    this._cachedSteer = 0;

    // Rubber-banding state
    this.rubberBandStrength = 0.10; // set by difficulty
    this._rbFactor = 1.0; // current rubber-band multiplier

    // Personality
    this.personality = personality || AI_PERSONALITIES[Math.floor(Math.random() * AI_PERSONALITIES.length)];
  }

  // Called each frame with player's progress for rubber-banding
  updateRubberBand(playerProgress, myProgress, totalLaps) {
    const diff = playerProgress - myProgress; // positive = player is ahead
    // Only rubber-band when gap is significant (>0.3 progress units)
    const deadZone = 0.3;
    const effectiveDiff = Math.abs(diff) > deadZone ? diff - Math.sign(diff) * deadZone : 0;
    const target = 1.0 + effectiveDiff * this.rubberBandStrength * 0.4;
    // Slow ramp-up (0.008 instead of 0.02) for less snappy catch-up
    this._rbFactor += (Math.max(0.88, Math.min(1.12, target)) - this._rbFactor) * 0.008;
  }

  update(dt, playerCar) {
    this._timer += dt;

    const car = this.car;
    const track = this.track;
    const p = this.personality;

    // --- Lane change based on personality ---
    if (Math.random() < p.laneChangeFreq) {
      this.targetOffset = (Math.random() - 0.5) * 4; // ±2 (same as initial range)
    }

    // --- Blocking: shift toward player's lane when player is close behind ---
    if (playerCar) {
      const toPlayer = playerCar.position.clone().sub(car.position);
      toPlayer.y = 0;
      const dist = toPlayer.length();
      // Check if player is behind and within 15 units
      const carForward = new THREE.Vector3(Math.sin(car.rotation), 0, Math.cos(car.rotation));
      const behindDot = toPlayer.normalize().dot(carForward);
      if (dist < 15 && behindDot < 0) {
        // Player is behind us — shift toward player's lane to block
        const right = track.getRightAt(track.getClosestT(car.position));
        const playerLateral = playerCar.position.clone().sub(car.position).dot(right);
        this.targetOffset += (playerLateral - this.targetOffset) * p.blockingTendency * dt * 2;
      }
    }

    // --- Overtaking: when close behind another car, boost speed and shift lane ---
    let overtakeSpeedBoost = 0;
    if (playerCar) {
      const toAhead = playerCar.position.clone().sub(car.position);
      toAhead.y = 0;
      const dist = toAhead.length();
      const carForward = new THREE.Vector3(Math.sin(car.rotation), 0, Math.cos(car.rotation));
      const aheadDot = toAhead.normalize().dot(carForward);
      if (dist < 15 && aheadDot > 0) {
        // Car ahead of us — try to overtake
        overtakeSpeedBoost = p.overtakeAggro * 0.1;
        const right = track.getRightAt(track.getClosestT(car.position));
        const targetLateral = playerCar.position.clone().sub(car.position).dot(right);
        // Shift away from the car ahead to pass it
        if (targetLateral >= 0) {
          this.targetOffset += (-3 - this.targetOffset) * p.overtakeAggro * dt;
        } else {
          this.targetOffset += (3 - this.targetOffset) * p.overtakeAggro * dt;
        }
      }
    }

    // Look ahead on track
    const currentT = track.getClosestT(car.position);
    const aheadT = (currentT + this.lookAhead) % 1;
    const aheadT2 = (currentT + this.lookAhead * 2.5) % 1;

    const targetPoint = track.getPositionAt(aheadT);
    const farPoint = track.getPositionAt(aheadT2);

    // Add lane offset
    const right = track.getRightAt(aheadT);
    targetPoint.add(right.clone().multiplyScalar(this.targetOffset));

    // Direction to target
    const toTarget = targetPoint.clone().sub(car.position);
    toTarget.y = 0;
    const targetAngle = Math.atan2(toTarget.x, toTarget.z);

    // Calculate steering
    let angleDiff = targetAngle - car.rotation;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

    // Smooth steering with reaction delay
    const steerTarget = Math.max(-1, Math.min(1, angleDiff * 3));
    this._cachedSteer += (steerTarget - this._cachedSteer) * Math.min(1, dt / Math.max(0.01, this.reactionDelay));

    // --- Mistakes: add random steering noise ---
    if (Math.random() < p.mistakeRate) {
      this._cachedSteer += (Math.random() - 0.5) * 0.3;
    }

    // Speed control: slow down for curves, apply rubber-band factor and personality
    const toFar = farPoint.clone().sub(targetPoint);
    const toNear = targetPoint.clone().sub(car.position);
    toFar.y = 0;
    toNear.y = 0;
    const effectiveSpeedVar = this.speedVariation * p.speedMult;
    let targetSpeed;
    if (toFar.length() > 0.01 && toNear.length() > 0.01) {
      const curvature = 1 - toFar.normalize().dot(toNear.normalize());
      targetSpeed = car.maxSpeed * effectiveSpeedVar * this._rbFactor * (1 - curvature * (3.0 - p.brakeLate * 1.5));
      targetSpeed = Math.max(car.maxSpeed * 0.3, targetSpeed);
    } else {
      targetSpeed = car.maxSpeed * effectiveSpeedVar * this._rbFactor;
    }

    // Apply overtake speed boost
    targetSpeed *= (1 + overtakeSpeedBoost);

    const accel = car.speed < targetSpeed;
    const brake = car.speed > targetSpeed * 1.2;

    car.update(dt, {
      accel,
      brake,
      steer: this._cachedSteer,
    }, this.track);
  }
}
