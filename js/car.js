import * as THREE from 'three';

export const CAR_DEFS = [
  {
    id: 'sport',
    name: 'STORM',
    nameKo: '균형형 스포츠카',
    description: '밸런스 좋은 올라운더',
    color: 0x3498db,
    topSpeed: 190,
    acceleration: 0.8,
    handling: 0.7,
    braking: 0.7,
  },
  {
    id: 'super',
    name: 'BLAZE',
    nameKo: '고속 특화 슈퍼카',
    description: '최고속이 빠른 직선 괴물',
    color: 0xe74c3c,
    topSpeed: 230,
    acceleration: 0.7,
    handling: 0.5,
    braking: 0.6,
  },
  {
    id: 'light',
    name: 'SWIFT',
    nameKo: '핸들링 특화 경량차',
    description: '코너에 강한 민첩한 경량차',
    color: 0x2ecc71,
    topSpeed: 170,
    acceleration: 0.9,
    handling: 0.95,
    braking: 0.85,
  },
];

export const BODY_W = 1.8;
export const BODY_H = 0.6;
export const BODY_L = 3.5;
export const COLLISION_RADIUS = Math.sqrt((BODY_W / 2) ** 2 + (BODY_L / 2) ** 2); // ~2.0

export class Car {
  constructor(def, isPlayer = false) {
    this.def = def;
    this.isPlayer = isPlayer;
    this.group = new THREE.Group();

    // Physics state
    this.position = new THREE.Vector3();
    this.rotation = 0; // y-axis rotation in radians
    this.speed = 0; // current speed in units/sec
    this.trackT = 0; // progress on track [0,1]
    this.lap = 0;
    this.lastCheckpoint = 0;
    this.raceTime = 0;
    this.lapTimes = [];
    this.finished = false;
    this.finishTime = 0;

    // Derived physics params
    this.maxSpeed = def.topSpeed / 3.6;
    this.accelForce = def.acceleration * 55;
    this.turnRate = def.handling * 1.8;
    this.brakeForce = def.braking * 65;
    this.friction = 0.985;
    this.offRoadFriction = 0.93;

    // Drift state
    this.driftAngle = 0;         // angle offset between heading and velocity
    this.driftIntensity = 0;     // 0-1 how much the car is drifting
    this.isDrifting = false;
    this.driftBoostCharge = 0;   // accumulates while drifting (0-1)
    this.driftBoostActive = false;
    this.driftBoostTimer = 0;

    // Visual tilt state
    this.visualRoll = 0;
    this.visualPitch = 0;
    this.visualSteer = 0;
    this.visualBounce = 0;    // suspension vertical offset
    this.bounceVel = 0;       // suspension velocity
    this.prevSpeed = 0;
    this.prevSteer = 0;
    this.frontWheels = [];

    // Damage system
    this.damage = 0;          // 0-100 damage level
    this.maxDamage = 100;
    this.damageVisualApplied = 0; // tracks last visual update threshold

    // Internal damage state
    this._baseMaxSpeed = null;
    this._baseTurnRate = null;
    this._crackLines = [];
    this._originalMaterials = []; // for resetDamage

    this._buildMesh();

    // Capture base physics values after construction
    this._baseMaxSpeed = this.maxSpeed;
    this._baseTurnRate = this.turnRate;
  }

  _makeBodyTexture(color) {
    const c = new THREE.Color(color);
    const r = Math.round(c.r * 255), g = Math.round(c.g * 255), b = Math.round(c.b * 255);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    // Base gradient (top darker, bottom lighter reflection)
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, `rgb(${Math.round(r * 0.6)},${Math.round(g * 0.6)},${Math.round(b * 0.6)})`);
    grad.addColorStop(0.4, `rgb(${r},${g},${b})`);
    grad.addColorStop(0.7, `rgb(${Math.min(255, r + 40)},${Math.min(255, g + 40)},${Math.min(255, b + 40)})`);
    grad.addColorStop(1, `rgb(${Math.round(r * 0.8)},${Math.round(g * 0.8)},${Math.round(b * 0.8)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);

    // Racing stripe (center)
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(116, 0, 24, 128);

    // Side accent line
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(0, 58, 256, 3);

    // Subtle horizontal highlight
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, 30, 256, 8);

    const tex = new THREE.CanvasTexture(canvas);
    return tex;
  }

  _makeWheelTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const cx = 32, cy = 32;

    // Tire
    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.arc(cx, cy, 30, 0, Math.PI * 2);
    ctx.fill();

    // Tire tread pattern
    ctx.strokeStyle = '#2a2a2a';
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 22, cy + Math.sin(a) * 22);
      ctx.lineTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30);
      ctx.stroke();
    }

    // Rim
    ctx.fillStyle = '#888';
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fill();

    // Rim spokes
    ctx.strokeStyle = '#aaa';
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 4, cy + Math.sin(a) * 4);
      ctx.lineTo(cx + Math.cos(a) * 16, cy + Math.sin(a) * 16);
      ctx.stroke();
    }

    // Hub
    ctx.fillStyle = '#bbb';
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();

    return new THREE.CanvasTexture(canvas);
  }

  _makeEnvMap() {
    // Simple gradient cube env map for reflections
    const size = 64;
    const faces = [];
    for (let f = 0; f < 6; f++) {
      const canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d');
      const grad = ctx.createLinearGradient(0, 0, 0, size);
      // Sky-like gradient
      grad.addColorStop(0, '#446688');
      grad.addColorStop(0.4, '#88aacc');
      grad.addColorStop(0.5, '#aaccdd');
      grad.addColorStop(0.6, '#667788');
      grad.addColorStop(1, '#334455');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      faces.push(canvas);
    }
    const cubeTexture = new THREE.CubeTexture(faces);
    cubeTexture.needsUpdate = true;
    return cubeTexture;
  }

  _buildMesh() {
    const carId = this.def.id;
    if (carId === 'sport') this._buildSportMesh();
    else if (carId === 'super') this._buildSuperMesh();
    else if (carId === 'light') this._buildLightMesh();
    else this._buildSportMesh();
  }

  _makeCabinMat() {
    const cabCanvas = document.createElement('canvas');
    cabCanvas.width = 64; cabCanvas.height = 64;
    const cCtx = cabCanvas.getContext('2d');
    const cabGrad = cCtx.createLinearGradient(0, 0, 0, 64);
    cabGrad.addColorStop(0, '#0a0a1e');
    cabGrad.addColorStop(0.3, '#1a2a4a');
    cabGrad.addColorStop(1, '#0d0d20');
    cCtx.fillStyle = cabGrad;
    cCtx.fillRect(0, 0, 64, 64);
    cCtx.fillStyle = 'rgba(100,150,255,0.12)';
    cCtx.fillRect(0, 10, 64, 20);
    const cabTex = new THREE.CanvasTexture(cabCanvas);
    return new THREE.MeshStandardMaterial({ map: cabTex, roughness: 0.05, metalness: 0.9, transparent: true, opacity: 0.85 });
  }

  _addWheels(wheelRadius, wheelWidth, positions) {
    const wheelTex = this._makeWheelTexture();
    const wheelGeom = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 16);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });
    this.wheels = [];
    this.frontWheels = [];
    for (const wd of positions) {
      const steerPivot = new THREE.Group();
      const wheelGroup = new THREE.Group();
      const tire = new THREE.Mesh(wheelGeom, wheelMat);
      tire.rotation.z = Math.PI / 2;
      wheelGroup.add(tire);
      const rimGeom = new THREE.CircleGeometry(wheelRadius * 0.85, 16);
      const rimMat = new THREE.MeshStandardMaterial({ map: wheelTex, roughness: 0.3, metalness: 0.8 });
      const rim = new THREE.Mesh(rimGeom, rimMat);
      rim.rotation.y = Math.PI / 2;
      rim.position.x = wd.x > 0 ? wheelWidth / 2 : -wheelWidth / 2;
      wheelGroup.add(rim);
      steerPivot.add(wheelGroup);
      steerPivot.position.set(wd.x, wd.y, wd.z);
      this.group.add(steerPivot);
      this.wheels.push(wheelGroup);
      if (wd.front) this.frontWheels.push(steerPivot);
    }
  }

  _addHeadlights(positions, z) {
    const hlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffdd, emissiveIntensity: 2, transparent: true, opacity: 0.95 });
    const glowMat = new THREE.MeshStandardMaterial({ color: 0xffffcc, emissive: 0xffffaa, emissiveIntensity: 0.8, transparent: true, opacity: 0.25 });
    for (const x of positions) {
      const hl = new THREE.Mesh(new THREE.CircleGeometry(0.12, 8), hlMat);
      hl.position.set(x, 0.48, z);
      this.group.add(hl);
      const g = new THREE.Mesh(new THREE.CircleGeometry(0.2, 8), glowMat);
      g.position.set(x, 0.48, z + 0.01);
      this.group.add(g);
    }
  }

  _addTailLights(positions, z) {
    this.tailLights = [];
    for (const x of positions) {
      const tlMat = new THREE.MeshStandardMaterial({ color: 0xff0000, emissive: 0xff2200, emissiveIntensity: 1.5 });
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.04), tlMat);
      tl.position.set(x, 0.5, z);
      this.group.add(tl);
      this.tailLights.push(tl);
    }
  }

  // ═══════════════════════════════════════════════
  // SPORT (STORM) — 클래식 스포츠카, 균형잡힌 비율
  // ═══════════════════════════════════════════════
  _buildSportMesh() {
    const color = this.def.color;
    const bodyTex = this._makeBodyTexture(color);
    const envMap = this._makeEnvMap();
    const bodyMat = new THREE.MeshStandardMaterial({ map: bodyTex, roughness: 0.2, metalness: 0.75, envMap, envMapIntensity: 0.8 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5, metalness: 0.4 });
    const cabinMat = this._makeCabinMat();

    const bw = BODY_W, bh = BODY_H, bl = BODY_L;

    // Main body — smooth tapered shape
    const bodyShape = new THREE.Shape();
    const hw = bw / 2, hl = bl / 2;
    bodyShape.moveTo(-hw, -hl);
    bodyShape.lineTo(-hw, hl * 0.3);
    bodyShape.lineTo(-bw * 0.35, hl);
    bodyShape.lineTo(bw * 0.35, hl);
    bodyShape.lineTo(hw, hl * 0.3);
    bodyShape.lineTo(hw, -hl);
    bodyShape.lineTo(-hw, -hl);
    const bodyGeom = new THREE.ExtrudeGeometry(bodyShape, { depth: bh, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2 });
    bodyGeom.rotateX(-Math.PI / 2);
    const body = new THREE.Mesh(bodyGeom, bodyMat);
    body.position.y = 0.2 + bh;
    this.group.add(body);

    // Hood
    const hoodGeom = new THREE.BoxGeometry(bw * 0.7, bh * 0.25, bl * 0.3);
    const hood = new THREE.Mesh(hoodGeom, bodyMat);
    hood.position.set(0, 0.5 + bh * 0.35, bl * 0.25);
    hood.rotation.x = -0.12;
    this.group.add(hood);

    // Cabin — classic coupe shape
    const cabW = bw * 0.76, cabH = bh * 0.52, cabL = bl * 0.34;
    const cabGeom = new THREE.BoxGeometry(cabW, cabH, cabL);
    const cabPos = cabGeom.attributes.position;
    for (let i = 0; i < cabPos.count; i++) {
      const y = cabPos.getY(i);
      const z = cabPos.getZ(i);
      if (y > 0) {
        cabPos.setX(i, cabPos.getX(i) * 0.85);
        if (z > 0) cabPos.setZ(i, z * 0.7);
        if (z < 0) cabPos.setZ(i, z * 0.85);
      }
    }
    cabGeom.computeVertexNormals();
    const cabin = new THREE.Mesh(cabGeom, cabinMat);
    cabin.position.set(0, 0.5 + bh * 0.56, -bl * 0.02);
    this.group.add(cabin);

    // Rear deck
    const rear = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.9, bh * 0.2, bl * 0.15), bodyMat);
    rear.position.set(0, 0.5 + bh * 0.2, -bl * 0.38);
    rear.rotation.x = 0.15;
    this.group.add(rear);

    // Small lip spoiler
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.7, 0.03, 0.12), darkMat);
    spoiler.position.set(0, 0.5 + bh * 0.45, -bl * 0.47);
    this.group.add(spoiler);

    // Side skirts
    for (const x of [-bw / 2, bw / 2]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.07, bh * 0.35, bl * 0.65), darkMat);
      skirt.position.set(x, 0.3, 0);
      this.group.add(skirt);
    }

    // Side mirrors
    for (const x of [-bw / 2 - 0.12, bw / 2 + 0.12]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.12), darkMat);
      mirror.position.set(x, 0.75, bl * 0.08);
      this.group.add(mirror);
    }

    // Front grille
    const grille = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.5, bh * 0.3, 0.05), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.9 }));
    grille.position.set(0, 0.38, bl / 2 + 0.01);
    this.group.add(grille);

    // Wheels, lights
    this._addWheels(0.35, 0.22, [
      { x: -bw / 2 - 0.12, y: 0.35, z: bl * 0.32, front: true },
      { x:  bw / 2 + 0.12, y: 0.35, z: bl * 0.32, front: true },
      { x: -bw / 2 - 0.12, y: 0.35, z: -bl * 0.30, front: false },
      { x:  bw / 2 + 0.12, y: 0.35, z: -bl * 0.30, front: false },
    ]);
    this._addHeadlights([-0.4, 0.4], bl / 2 + 0.01);
    this._addTailLights([-0.5, 0.5], -bl / 2 - 0.01);
  }

  // ═══════════════════════════════════════════════
  // SUPER (BLAZE) — 낮고 길고 공격적인 슈퍼카
  // ═══════════════════════════════════════════════
  _buildSuperMesh() {
    const color = this.def.color;
    const bodyTex = this._makeBodyTexture(color);
    const envMap = this._makeEnvMap();
    const bodyMat = new THREE.MeshStandardMaterial({ map: bodyTex, roughness: 0.15, metalness: 0.85, envMap, envMapIntensity: 1.0 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5, metalness: 0.4 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.3, metalness: 0.7 });
    const cabinMat = this._makeCabinMat();

    const bw = BODY_W * 1.05, bh = BODY_H * 0.7, bl = BODY_L * 1.2;

    // Main body — very sharp wedge shape
    const bodyShape = new THREE.Shape();
    const hw = bw / 2, hl = bl / 2;
    bodyShape.moveTo(-hw * 0.85, -hl);       // rear slightly narrower
    bodyShape.lineTo(-hw, -hl * 0.4);        // wide mid section
    bodyShape.lineTo(-hw * 0.9, hl * 0.2);
    bodyShape.lineTo(-bw * 0.22, hl);        // very sharp nose
    bodyShape.lineTo(bw * 0.22, hl);
    bodyShape.lineTo(hw * 0.9, hl * 0.2);
    bodyShape.lineTo(hw, -hl * 0.4);
    bodyShape.lineTo(hw * 0.85, -hl);
    bodyShape.lineTo(-hw * 0.85, -hl);
    const bodyGeom = new THREE.ExtrudeGeometry(bodyShape, { depth: bh, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 3 });
    bodyGeom.rotateX(-Math.PI / 2);
    const body = new THREE.Mesh(bodyGeom, bodyMat);
    body.position.y = 0.15 + bh;
    this.group.add(body);

    // Long sloping hood — wedge shape
    const hoodShape = new THREE.Shape();
    hoodShape.moveTo(-bw * 0.4, 0);
    hoodShape.lineTo(-bw * 0.2, bl * 0.35);
    hoodShape.lineTo(bw * 0.2, bl * 0.35);
    hoodShape.lineTo(bw * 0.4, 0);
    hoodShape.lineTo(-bw * 0.4, 0);
    const hoodGeom = new THREE.ExtrudeGeometry(hoodShape, { depth: bh * 0.2, bevelEnabled: false });
    hoodGeom.rotateX(-Math.PI / 2);
    const hood = new THREE.Mesh(hoodGeom, bodyMat);
    hood.position.set(0, 0.35 + bh * 0.35, bl * 0.08);
    hood.rotation.x = -0.08;
    this.group.add(hood);

    // Hood air intake (center scoop)
    const scoopMat = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9 });
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.15, 0.06, bl * 0.15), scoopMat);
    scoop.position.set(0, 0.5 + bh * 0.2, bl * 0.15);
    this.group.add(scoop);

    // Cabin — very low and pushed back (mid-engine look)
    const cabW = bw * 0.65, cabH = bh * 0.55, cabL = bl * 0.22;
    const cabGeom = new THREE.BoxGeometry(cabW, cabH, cabL);
    const cabPos = cabGeom.attributes.position;
    for (let i = 0; i < cabPos.count; i++) {
      const y = cabPos.getY(i);
      const z = cabPos.getZ(i);
      if (y > 0) {
        cabPos.setX(i, cabPos.getX(i) * 0.8);
        if (z > 0) cabPos.setZ(i, z * 0.55);  // aggressive windshield
        if (z < 0) cabPos.setZ(i, z * 0.75);
      }
    }
    cabGeom.computeVertexNormals();
    const cabin = new THREE.Mesh(cabGeom, cabinMat);
    cabin.position.set(0, 0.38 + bh * 0.6, -bl * 0.08);
    this.group.add(cabin);

    // Rear engine cover (raised section behind cabin)
    const engineCover = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.75, bh * 0.3, bl * 0.2), bodyMat);
    engineCover.position.set(0, 0.38 + bh * 0.25, -bl * 0.28);
    engineCover.rotation.x = 0.06;
    this.group.add(engineCover);

    // Engine vents (side intakes behind cabin)
    for (const x of [-bw / 2 + 0.05, bw / 2 - 0.05]) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.12, bh * 0.25, bl * 0.12), scoopMat);
      vent.position.set(x, 0.38, -bl * 0.18);
      this.group.add(vent);
    }

    // Large rear spoiler with swan neck mounts
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(bw * 1.05, 0.04, 0.3), accentMat);
    spoiler.position.set(0, 0.45 + bh * 0.8, -bl * 0.47);
    spoiler.rotation.x = -0.08;
    this.group.add(spoiler);
    // Spoiler endplates
    for (const x of [-bw * 0.52, bw * 0.52]) {
      const ep = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.15, 0.35), accentMat);
      ep.position.set(x, 0.42 + bh * 0.72, -bl * 0.47);
      this.group.add(ep);
    }
    // Swan neck mounts
    for (const x of [-bw * 0.25, bw * 0.25]) {
      const mount = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.25, 0.04), accentMat);
      mount.position.set(x, 0.38 + bh * 0.55, -bl * 0.42);
      mount.rotation.x = -0.3;
      this.group.add(mount);
    }

    // Side blades / aero
    for (const x of [-bw / 2 - 0.02, bw / 2 + 0.02]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, bh * 0.3, bl * 0.7), darkMat);
      blade.position.set(x, 0.28, -bl * 0.05);
      this.group.add(blade);
    }

    // Front splitter
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.95, 0.03, 0.2), accentMat);
    splitter.position.set(0, 0.17, bl * 0.42);
    this.group.add(splitter);

    // Rear diffuser
    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.8, 0.06, 0.2), accentMat);
    diffuser.position.set(0, 0.17, -bl * 0.48);
    diffuser.rotation.x = 0.2;
    this.group.add(diffuser);
    // Diffuser fins
    for (let i = -2; i <= 2; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.18), accentMat);
      fin.position.set(i * bw * 0.15, 0.19, -bl * 0.48);
      this.group.add(fin);
    }

    // Quad exhaust
    const exhaustMat = new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.3, metalness: 0.9 });
    for (const x of [-0.25, -0.1, 0.1, 0.25]) {
      const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.12, 8), exhaustMat);
      exhaust.rotation.x = Math.PI / 2;
      exhaust.position.set(x, 0.25, -bl / 2 - 0.02);
      this.group.add(exhaust);
    }

    // Slim headlights (LED strip style)
    const hlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffdd, emissiveIntensity: 2.5, transparent: true, opacity: 0.95 });
    for (const x of [-0.35, 0.35]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.04, 0.04), hlMat);
      hl.position.set(x, 0.4, bl / 2 + 0.01);
      this.group.add(hl);
    }

    // Tail lights (thin LED bar)
    this.tailLights = [];
    const tlBarMat = new THREE.MeshStandardMaterial({ color: 0xff0000, emissive: 0xff2200, emissiveIntensity: 1.5 });
    const tlBar = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.8, 0.03, 0.04), tlBarMat);
    tlBar.position.set(0, 0.42, -bl / 2 - 0.01);
    this.group.add(tlBar);
    this.tailLights.push(tlBar);

    // Wheels — bigger rear wheels
    this._addWheels(0.33, 0.24, [
      { x: -bw / 2 - 0.1, y: 0.33, z: bl * 0.34, front: true },
      { x:  bw / 2 + 0.1, y: 0.33, z: bl * 0.34, front: true },
      { x: -bw / 2 - 0.1, y: 0.37, z: -bl * 0.32, front: false },
      { x:  bw / 2 + 0.1, y: 0.37, z: -bl * 0.32, front: false },
    ]);
  }

  // ═══════════════════════════════════════════════
  // LIGHT (SWIFT) — 컴팩트 경량 해치백, 둥글고 귀여운 느낌
  // ═══════════════════════════════════════════════
  _buildLightMesh() {
    const color = this.def.color;
    const bodyTex = this._makeBodyTexture(color);
    const envMap = this._makeEnvMap();
    const bodyMat = new THREE.MeshStandardMaterial({ map: bodyTex, roughness: 0.25, metalness: 0.6, envMap, envMapIntensity: 0.7 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5, metalness: 0.4 });
    const cabinMat = this._makeCabinMat();

    const bw = BODY_W * 0.9, bh = BODY_H * 1.15, bl = BODY_L * 0.82;

    // Main body — rounded, compact hatchback
    const bodyShape = new THREE.Shape();
    const hw = bw / 2, hl = bl / 2;
    bodyShape.moveTo(-hw, -hl);
    bodyShape.lineTo(-hw, hl * 0.5);
    bodyShape.quadraticCurveTo(-hw * 0.6, hl * 1.05, -bw * 0.3, hl);   // rounded front corner
    bodyShape.lineTo(bw * 0.3, hl);
    bodyShape.quadraticCurveTo(hw * 0.6, hl * 1.05, hw, hl * 0.5);     // rounded front corner
    bodyShape.lineTo(hw, -hl);
    bodyShape.quadraticCurveTo(hw * 0.95, -hl * 1.05, hw * 0.85, -hl); // subtle rear rounding
    bodyShape.lineTo(-hw * 0.85, -hl);
    bodyShape.quadraticCurveTo(-hw * 0.95, -hl * 1.05, -hw, -hl);
    const bodyGeom = new THREE.ExtrudeGeometry(bodyShape, { depth: bh, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 4 });
    bodyGeom.rotateX(-Math.PI / 2);
    const body = new THREE.Mesh(bodyGeom, bodyMat);
    body.position.y = 0.22 + bh;
    this.group.add(body);

    // Short hood
    const hoodGeom = new THREE.BoxGeometry(bw * 0.65, bh * 0.2, bl * 0.2);
    const hood = new THREE.Mesh(hoodGeom, bodyMat);
    hood.position.set(0, 0.55 + bh * 0.3, bl * 0.28);
    hood.rotation.x = -0.1;
    this.group.add(hood);

    // Tall cabin — bubble-like hatchback roof
    const cabW = bw * 0.82, cabH = bh * 0.65, cabL = bl * 0.45;
    const cabGeom = new THREE.BoxGeometry(cabW, cabH, cabL);
    const cabPos = cabGeom.attributes.position;
    for (let i = 0; i < cabPos.count; i++) {
      const y = cabPos.getY(i);
      const z = cabPos.getZ(i);
      const x = cabPos.getX(i);
      if (y > 0) {
        // Round the top more
        cabPos.setX(i, x * 0.82);
        if (z > 0) cabPos.setZ(i, z * 0.65);  // windshield
        if (z < 0) cabPos.setZ(i, z * 0.7);   // hatchback rear
      }
    }
    cabGeom.computeVertexNormals();
    const cabin = new THREE.Mesh(cabGeom, cabinMat);
    cabin.position.set(0, 0.55 + bh * 0.6, -bl * 0.04);
    this.group.add(cabin);

    // Roof rail accents
    for (const x of [-cabW * 0.42, cabW * 0.42]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, cabL * 0.7), darkMat);
      rail.position.set(x, 0.55 + bh * 0.95, -bl * 0.04);
      this.group.add(rail);
    }

    // Hatchback rear (flat back)
    const rearPanel = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.85, bh * 0.55, 0.05), bodyMat);
    rearPanel.position.set(0, 0.5 + bh * 0.3, -bl / 2 - 0.02);
    this.group.add(rearPanel);

    // Side skirts (thin)
    for (const x of [-bw / 2, bw / 2]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.05, bh * 0.2, bl * 0.55), darkMat);
      skirt.position.set(x, 0.3, 0);
      this.group.add(skirt);
    }

    // Front bumper with fog lights
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.95, bh * 0.2, 0.08), darkMat);
    bumper.position.set(0, 0.32, bl / 2 + 0.02);
    this.group.add(bumper);
    // Fog lights
    const fogMat = new THREE.MeshStandardMaterial({ color: 0xffeeaa, emissive: 0xffdd88, emissiveIntensity: 0.8, transparent: true, opacity: 0.9 });
    for (const x of [-bw * 0.35, bw * 0.35]) {
      const fog = new THREE.Mesh(new THREE.CircleGeometry(0.06, 8), fogMat);
      fog.position.set(x, 0.32, bl / 2 + 0.07);
      this.group.add(fog);
    }

    // Rear bumper
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.9, bh * 0.15, 0.06), darkMat);
    rearBumper.position.set(0, 0.3, -bl / 2 - 0.04);
    this.group.add(rearBumper);

    // Single center exhaust
    const exhaustMat = new THREE.MeshStandardMaterial({ color: 0x444444, roughness: 0.3, metalness: 0.8 });
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.1, 8), exhaustMat);
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(0.2, 0.24, -bl / 2 - 0.04);
    this.group.add(exhaust);

    // Round headlights (characteristic look)
    const hlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffdd, emissiveIntensity: 2, transparent: true, opacity: 0.95 });
    for (const x of [-0.32, 0.32]) {
      const hlRing = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.14, 16), new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.8 }));
      hlRing.position.set(x, 0.5, bl / 2 + 0.02);
      this.group.add(hlRing);
      const hl = new THREE.Mesh(new THREE.CircleGeometry(0.1, 12), hlMat);
      hl.position.set(x, 0.5, bl / 2 + 0.03);
      this.group.add(hl);
    }

    // Front grille (small, rounded feel)
    const grille = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.35, bh * 0.2, 0.05), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.9 }));
    grille.position.set(0, 0.42, bl / 2 + 0.01);
    this.group.add(grille);

    // Tail lights (round, stacked)
    this.tailLights = [];
    for (const x of [-bw * 0.35, bw * 0.35]) {
      const tlMat = new THREE.MeshStandardMaterial({ color: 0xff0000, emissive: 0xff2200, emissiveIntensity: 1.5 });
      const tl = new THREE.Mesh(new THREE.CircleGeometry(0.1, 10), tlMat);
      tl.position.set(x, 0.5, -bl / 2 - 0.03);
      this.group.add(tl);
      this.tailLights.push(tl);
      // Turn signal below
      const turnMat = new THREE.MeshStandardMaterial({ color: 0xff8800, emissive: 0xff6600, emissiveIntensity: 0.5 });
      const turn = new THREE.Mesh(new THREE.CircleGeometry(0.06, 8), turnMat);
      turn.position.set(x, 0.38, -bl / 2 - 0.03);
      this.group.add(turn);
    }

    // Wheels — slightly smaller, taller profile
    this._addWheels(0.32, 0.2, [
      { x: -bw / 2 - 0.1, y: 0.32, z: bl * 0.30, front: true },
      { x:  bw / 2 + 0.1, y: 0.32, z: bl * 0.30, front: true },
      { x: -bw / 2 - 0.1, y: 0.32, z: -bl * 0.28, front: false },
      { x:  bw / 2 + 0.1, y: 0.32, z: -bl * 0.28, front: false },
    ]);
  }

  setPosition(pos, rot) {
    this.position.copy(pos);
    this.rotation = rot;
    this.group.position.copy(pos);
    this.group.rotation.y = rot;
  }

  update(dt, input, track) {
    if (this.finished) return;

    const { accel, brake, steer } = input;
    const onRoad = track.isOnRoad(this.position);
    const currentFriction = onRoad ? this.friction : this.offRoadFriction;

    // ── Drift boost (active) ──
    if (this.driftBoostActive) {
      this.driftBoostTimer -= dt;
      if (this.driftBoostTimer <= 0) {
        this.driftBoostActive = false;
      } else {
        this.speed = Math.min(this.maxSpeed * 1.1, this.speed + 18 * dt);
      }
    }

    // Acceleration
    if (accel) {
      this.speed += this.accelForce * dt;
    }
    if (brake) {
      this.speed -= this.brakeForce * dt;
    }

    // Clamp speed (allow over-max during boost)
    const effectiveMax = this.driftBoostActive ? this.maxSpeed * 1.1 : this.maxSpeed;
    this.speed = Math.max(-this.maxSpeed * 0.3, Math.min(effectiveMax, this.speed));

    // Friction (slightly reduced during drift for slidey feel)
    const driftFrictionMod = this.isDrifting ? 0.995 : 1.0;
    this.speed *= currentFriction * driftFrictionMod;

    // Steering (stronger at lower speeds for arcade feel)
    if (Math.abs(this.speed) > 0.5) {
      const speedFactor = Math.min(1, Math.abs(this.speed) / (this.maxSpeed * 0.5));
      const steerAmount = steer * this.turnRate * dt * speedFactor;
      this.rotation += steerAmount * Math.sign(this.speed);
    }

    // ── Drift system ──
    const speedRatio = Math.abs(this.speed) / this.maxSpeed;
    const wantDrift = brake && Math.abs(steer) > 0.3 && speedRatio > 0.3;

    if (wantDrift && !this.isDrifting) {
      this.isDrifting = true;
    } else if (!wantDrift && this.isDrifting) {
      // Drift ended — check for boost
      if (this.driftBoostCharge > 0.3) {
        this.driftBoostActive = true;
        this.driftBoostTimer = 0.3 + this.driftBoostCharge * 0.7;
      }
      this.isDrifting = false;
      this.driftBoostCharge = 0;
    }

    if (this.isDrifting) {
      // Lerp drift angle toward steer direction
      const targetDrift = steer * 0.6;
      this.driftAngle += (targetDrift - this.driftAngle) * Math.min(1, 6 * dt);
      this.driftIntensity = Math.min(1, Math.abs(this.driftAngle) / 0.5);
      // Charge boost while drifting
      this.driftBoostCharge = Math.min(1.0, this.driftBoostCharge + this.driftIntensity * dt * 0.6);
    } else {
      // Decay drift angle smoothly
      this.driftAngle *= Math.max(0, 1 - 8 * dt);
      this.driftIntensity *= Math.max(0, 1 - 8 * dt);
    }

    // Move — movement follows rotation (not driftAngle), creating visual slide
    const forward = new THREE.Vector3(Math.sin(this.rotation), 0, Math.cos(this.rotation));
    this.position.add(forward.multiplyScalar(this.speed * dt));
    this.position.y = 0;

    // Road boundary push-back
    const distFromCenter = track.getDistFromCenter(this.position);
    const halfRoad = 7; // ROAD_WIDTH / 2
    if (Math.abs(distFromCenter) > halfRoad + 2) {
      const t = track.getClosestT(this.position);
      const center = track.getPositionAt(t);
      const right = track.getRightAt(t);
      const maxDist = halfRoad + 2;
      const pushDir = right.clone().multiplyScalar(Math.sign(distFromCenter));
      this.position.copy(center).add(pushDir.multiplyScalar(maxDist));
      this.speed *= 0.7;
    }

    // Body dynamics — roll, pitch, suspension bounce
    // Enhanced roll during drift
    const driftRollBonus = this.driftAngle * 0.25;
    const targetRoll = -steer * 0.12 * Math.min(1, Math.abs(this.speed) / (this.maxSpeed * 0.5)) + driftRollBonus;
    this.visualRoll += (targetRoll - this.visualRoll) * Math.min(1, 10 * dt);

    const accelDelta = (this.speed - this.prevSpeed) / Math.max(dt, 0.001);
    const targetPitch = -Math.sign(accelDelta) * Math.min(0.08, Math.abs(accelDelta) * 0.003);
    this.visualPitch += (targetPitch - this.visualPitch) * Math.min(1, 8 * dt);

    // Suspension bounce — triggered by steering changes, speed changes, off-road
    const steerDelta = Math.abs(steer - this.prevSteer);
    const speedChange = Math.abs(this.speed - this.prevSpeed);
    const onRoadNow = track.isOnRoad(this.position);
    let bounceImpulse = steerDelta * 0.02 + speedChange * 0.003;
    if (!onRoadNow) bounceImpulse += Math.abs(this.speed) * 0.002;
    this.bounceVel += bounceImpulse;
    this.bounceVel -= this.visualBounce * 40 * dt; // spring
    this.bounceVel *= 0.9; // damping
    this.visualBounce += this.bounceVel * dt;
    this.visualBounce = Math.max(-0.1, Math.min(0.1, this.visualBounce));

    this.prevSpeed = this.speed;
    this.prevSteer = steer;

    // Update visual — car body rotates by rotation + driftAngle (visual slide effect)
    this.group.position.copy(this.position);
    this.group.position.y = this.visualBounce;
    this.group.rotation.set(this.visualPitch, this.rotation + this.driftAngle, this.visualRoll);

    // Spin wheels
    for (const w of this.wheels) {
      w.rotation.x += this.speed * dt * 3;
    }

    // Front wheel steering visual
    const targetSteerAngle = steer * 0.35;
    this.visualSteer += (targetSteerAngle - this.visualSteer) * Math.min(1, 12 * dt);
    for (const fw of this.frontWheels) {
      fw.rotation.y = this.visualSteer;
    }

    // Dynamic brake lights
    const braking = brake && this.speed > 1;
    for (const tl of this.tailLights) {
      tl.material.emissiveIntensity = braking ? 4.5 : 1.5;
      tl.material.emissive.setHex(braking ? 0xff0000 : 0xff2200);
    }

    // Track progress
    const prevT = this.trackT;
    this.trackT = track.getClosestT(this.position);

    // Lap detection - only count if enough checkpoints have been passed
    if (prevT > 0.85 && this.trackT < 0.15) {
      if (this.lastCheckpoint >= Math.floor(track.checkpoints.length * 0.6)) {
        this.lap++;
        this.lapTimes.push(this.raceTime);
        this.lastCheckpoint = 0;
      }
    } else if (prevT < 0.15 && this.trackT > 0.85) {
      // Going backwards past start
      if (this.lap > 0) this.lap--;
    }

    // Race time
    this.raceTime += dt;

    // Checkpoint tracking
    const numCheckpoints = track.checkpoints.length;
    for (let c = 0; c < numCheckpoints; c++) {
      const cpT = track.checkpoints[c].t;
      if (cpT > 0.01 && prevT < cpT && this.trackT >= cpT && c > this.lastCheckpoint) {
        this.lastCheckpoint = c;
      }
    }
  }

  // Get oriented bounding box corners (top-down, y=0)
  getOBBAxes() {
    const forward = new THREE.Vector3(Math.sin(this.rotation), 0, Math.cos(this.rotation));
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    return { forward, right };
  }

  getOBBCorners() {
    const { forward, right } = this.getOBBAxes();
    const hw = BODY_W / 2;
    const hl = BODY_L / 2;
    const c = this.position;
    return [
      c.clone().add(forward.clone().multiplyScalar(hl)).add(right.clone().multiplyScalar(hw)),
      c.clone().add(forward.clone().multiplyScalar(hl)).add(right.clone().multiplyScalar(-hw)),
      c.clone().add(forward.clone().multiplyScalar(-hl)).add(right.clone().multiplyScalar(-hw)),
      c.clone().add(forward.clone().multiplyScalar(-hl)).add(right.clone().multiplyScalar(hw)),
    ];
  }

  getSpeedKmh() {
    return Math.abs(this.speed) * 3.6;
  }

  getProgress(totalLaps) {
    return this.lap + this.trackT;
  }

  // ═══════════════════════════════════════════════
  // DAMAGE SYSTEM
  // ═══════════════════════════════════════════════

  /**
   * Apply damage to the car. Triggers visual effects at thresholds
   * and reduces performance at higher damage levels.
   * @param {number} amount - Damage to add (0-100 scale)
   */
  applyDamage(amount) {
    const prevDamage = this.damage;
    this.damage = Math.max(0, Math.min(this.maxDamage, this.damage + amount));

    // Apply visual effects at threshold crossings (only once per threshold)
    if (prevDamage < 25 && this.damage >= 25 && this.damageVisualApplied < 25) {
      this._applyDentEffect();
      this.damageVisualApplied = 25;
    }
    if (prevDamage < 50 && this.damage >= 50 && this.damageVisualApplied < 50) {
      this._applyDentEffect(); // additional dents at 50
      this._applyDirtEffect();
      this.damageVisualApplied = 50;
    }
    if (prevDamage < 75 && this.damage >= 75 && this.damageVisualApplied < 75) {
      this._applyDentEffect(); // more dents at 75
      this._addCrackLines();
      this.damageVisualApplied = 75;
    }

    // Performance degradation — scales progressively
    if (this._baseMaxSpeed !== null) {
      if (this.damage >= 25) {
        // 25→5%, 50→12%, 75→20%, 100→30% speed loss
        const speedPenalty = ((this.damage - 25) / 75) * 0.3;
        this.maxSpeed = this._baseMaxSpeed * (1 - speedPenalty);
      }
      if (this.damage >= 50) {
        // 50→5%, 75→15%, 100→25% handling loss
        const handlePenalty = ((this.damage - 50) / 50) * 0.25;
        this.turnRate = this._baseTurnRate * (1 - handlePenalty);
      }
    }
  }

  /**
   * Apply dent effect by displacing vertices inward on body meshes.
   * Called once per damage threshold crossing.
   */
  _applyDentEffect() {
    this.group.traverse((child) => {
      if (!child.isMesh) return;
      if (!child.geometry) return;
      const posAttr = child.geometry.attributes.position;
      if (!posAttr || posAttr.count <= 20) return;

      // Skip very small meshes (lights, exhausts, etc.) by checking
      // if the geometry is likely a body panel (has enough vertices)
      const vertexCount = posAttr.count;

      // Compute center of the mesh geometry for inward displacement
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < vertexCount; i++) {
        cx += posAttr.getX(i);
        cy += posAttr.getY(i);
        cz += posAttr.getZ(i);
      }
      cx /= vertexCount;
      cy /= vertexCount;
      cz /= vertexCount;

      // Randomly select 15-25% of vertices to displace
      const selectRatio = 0.15 + Math.random() * 0.10;
      const numToDisplace = Math.floor(vertexCount * selectRatio);

      for (let n = 0; n < numToDisplace; n++) {
        const i = Math.floor(Math.random() * vertexCount);
        const vx = posAttr.getX(i);
        const vy = posAttr.getY(i);
        const vz = posAttr.getZ(i);

        // Direction toward center (inward)
        const dx = cx - vx;
        const dy = cy - vy;
        const dz = cz - vz;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (len < 0.001) continue;

        // Displace inward by 0.02-0.05 units
        const displacement = 0.02 + Math.random() * 0.03;
        posAttr.setX(i, vx + (dx / len) * displacement);
        posAttr.setY(i, vy + (dy / len) * displacement);
        posAttr.setZ(i, vz + (dz / len) * displacement);
      }

      posAttr.needsUpdate = true;
      child.geometry.computeVertexNormals();
    });
  }

  /**
   * Apply dirt/wear effect to body materials.
   * Reduces metalness, increases roughness, and tints color toward brownish-gray.
   */
  _applyDirtEffect() {
    const dirtColor = new THREE.Color(0x555544);

    this.group.traverse((child) => {
      if (!child.isMesh) return;
      if (!child.material) return;
      const mat = child.material;

      // Only affect materials that look like body panels (have metalness > 0.4)
      if (mat.metalness === undefined || mat.metalness <= 0.4) return;

      // Store original material properties for reset (only once)
      if (!mat._damageOriginal) {
        mat._damageOriginal = {
          metalness: mat.metalness,
          roughness: mat.roughness,
          color: mat.color ? mat.color.clone() : null,
        };
        this._originalMaterials.push(mat);
      }

      // Reduce metalness, increase roughness
      mat.metalness = Math.max(0, mat.metalness - 0.15);
      mat.roughness = Math.min(1, mat.roughness + 0.15);

      // Tint color toward brownish-gray
      if (mat.color) {
        mat.color.lerp(dirtColor, 0.3);
      }

      mat.needsUpdate = true;
    });
  }

  /**
   * Add crack line overlays to the car body at random positions.
   * Creates 3-5 thin black line segments attached to the car group.
   */
  _addCrackLines() {
    const crackMat = new THREE.LineBasicMaterial({ color: 0x000000, linewidth: 2 });
    const numCracks = 3 + Math.floor(Math.random() * 3); // 3-5 cracks

    for (let c = 0; c < numCracks; c++) {
      const points = [];
      // Random start position on the car body surface
      const startX = (Math.random() - 0.5) * BODY_W * 0.8;
      const startY = 0.3 + Math.random() * 0.5;
      const startZ = (Math.random() - 0.5) * BODY_L * 0.7;

      points.push(new THREE.Vector3(startX, startY, startZ));

      // Create 2-4 segments for each crack (jagged line)
      const numSegments = 2 + Math.floor(Math.random() * 3);
      let px = startX, py = startY, pz = startZ;
      for (let s = 0; s < numSegments; s++) {
        px += (Math.random() - 0.5) * 0.3;
        py += (Math.random() - 0.5) * 0.15;
        pz += (Math.random() - 0.5) * 0.3;
        // Keep within reasonable bounds
        px = Math.max(-BODY_W / 2, Math.min(BODY_W / 2, px));
        py = Math.max(0.2, Math.min(1.0, py));
        pz = Math.max(-BODY_L / 2, Math.min(BODY_L / 2, pz));
        points.push(new THREE.Vector3(px, py, pz));
      }

      const crackGeom = new THREE.BufferGeometry().setFromPoints(points);
      const crackLine = new THREE.Line(crackGeom, crackMat);
      this.group.add(crackLine);
      this._crackLines.push(crackLine);
    }
  }

  /**
   * Reset all damage state back to pristine condition.
   * Useful for race restarts.
   */
  resetDamage() {
    this.damage = 0;
    this.damageVisualApplied = 0;

    // Restore physics
    if (this._baseMaxSpeed !== null) {
      this.maxSpeed = this._baseMaxSpeed;
    }
    if (this._baseTurnRate !== null) {
      this.turnRate = this._baseTurnRate;
    }

    // Restore original materials
    for (const mat of this._originalMaterials) {
      if (mat._damageOriginal) {
        mat.metalness = mat._damageOriginal.metalness;
        mat.roughness = mat._damageOriginal.roughness;
        if (mat._damageOriginal.color && mat.color) {
          mat.color.copy(mat._damageOriginal.color);
        }
        mat.needsUpdate = true;
        delete mat._damageOriginal;
      }
    }
    this._originalMaterials = [];

    // Remove crack lines
    for (const line of this._crackLines) {
      this.group.remove(line);
      if (line.geometry) line.geometry.dispose();
      if (line.material) line.material.dispose();
    }
    this._crackLines = [];

    // Note: Vertex dent displacements cannot easily be undone without
    // rebuilding the mesh. For a full visual reset, rebuild the car:
    // this.group.clear(); this._buildMesh();
  }

  dispose() {
    this.group.traverse(child => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    });
  }
}
