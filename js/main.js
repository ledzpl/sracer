import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { TRACK_DEFS, Track } from './tracks.js';
import { CAR_DEFS, Car, BODY_W, BODY_L, COLLISION_RADIUS } from './car.js';
import { AIDriver, AI_DIFFICULTY, AI_PERSONALITIES } from './ai.js';
import { InputManager } from './input.js';
import { RecordManager } from './records.js';

// ── State ──
let state = 'start';
let selectedCarIdx = 0;
let selectedTrackIdx = 0;

let scene, camera, renderer, composer;
let track, playerCar;
let aiCars = [];
let aiDrivers = [];
let allCars = [];
let countdownTimer = 0;
let raceOver = false;

// Particle systems
let speedLines = null;
let tireSmokePool = [];
let sparkPool = [];
let skidMarks = [];

// Menu preview
let menuPreviewTrack = null;
let menuPreviewT = 0;

// Car preview (selection screen)
let carPreviewRenderer = null;
let carPreviewScene = null;
let carPreviewCamera = null;
let carPreviewModel = null;
let carPreviewAngle = 0;

// Screen shake
let shakeIntensity = 0;
let shakeOffset = new THREE.Vector3();

// Headlights
let headlightSpots = [];

// Exhaust & dust
let exhaustPool = [];
let dustPool = [];

// Lap / position tracking
let prevPlayerLap = 0;
let prevPlayerPos = 1;

// Confetti
let confettiParticles = [];
let confettiActive = false;

// Chromatic aberration + radial blur
let chromaticPass = null;
let radialBlurPass = null;

// Finish camera
let finishCamActive = false;
let finishCamAngle = 0;
let finishCamTimer = 0;

// AI name tags
let aiNameSprites = [];

// Neon flicker refs
let neonMeshes = [];

// Rear-view mirror
let rearCamera = null;
let rearRenderTarget = null;
let rearPixelBuffer = null;

// Gear / RPM
let currentGear = 1;
let rpmValue = 0;
let speedoNeedle = 0; // smoothed with spring physics

// Rain particles
let rainPool = [];
let rainEnabled = true;

// Dynamic weather system
let weatherState = 'clear';     // 'clear', 'cloudy', 'rain', 'storm', 'sandstorm'
let weatherTimer = 0;           // time until next weather change
let weatherTransition = 0;      // 0-1 transition progress
let weatherIntensity = 0;       // 0-1 current weather intensity
let nextWeatherState = 'clear';
let lightningTimer = 0;
let lightningFlashIntensity = 0;
let weatherTargetIntensity = 0;
let baseFogNear = 40;
let baseFogFar = 180;
let cachedAmbientLight = null;

// Intro camera sweep
let introSweepT = 0;
let introSweepDone = false;

// Settings
const gameSettings = { quality: 'mid', rain: 'on', difficulty: 'normal' };

// Nitro
let nitroActive = false;
let nitroTimer = 0;
let nitroCooldown = 0;
let nitroCharges = 3;
const NITRO_DURATION = 2.5;
const NITRO_COOLDOWN = 8;

// Heat haze mesh
let hazeMesh = null;

// Wrong way detection
let wrongWayActive = false;

// Tail light trails (city)
let tailTrailPool = [];

// Control hints shown
let hintsShown = false;

// Sound system
let audioCtx = null;
let engineOsc = null;
let engineGain = null;
let soundEnabled = true;

// Film grain
let grainPass = null;

// Ambient sound
let ambientNoiseNode = null, ambientNoiseGain = null;

// Menu BGM
let menuBgmOsc = null, menuBgmGain = null;

// Doppler
let dopplerGains = [];

// Off-road camera vibration
let offRoadShake = 0;

// Frame counter for throttling
let rearMirrorFrame = 0;

// Cached directional light
let cachedDirLight = null;

// Track animated elements
let animatedTrafficLights = [];
let animatedWindmills = [];
let sandParticles = null;

// Loading tips
const LOADING_TIPS = [
  'Brake before corners, accelerate out.',
  'Brake + steer to drift! Release for a speed boost.',
  'The inside line is usually fastest.',
  'Use the minimap to track opponents.',
  'Each car has unique strengths — choose wisely.',
  'Watch the weather — rain makes roads slippery!',
  'Nitro has 3 charges and an 8s cooldown. Use wisely!',
  'Light cars take more collision damage, but handle better.',
];

const input = new InputManager();
const records = new RecordManager();
const clock = new THREE.Clock();

// ── DOM Refs ──
const $ = (id) => document.getElementById(id);
const screens = {
  start: $('screen-start'),
  carSelect: $('screen-car-select'),
  trackSelect: $('screen-track-select'),
  result: $('screen-result'),
  loading: $('screen-loading'),
  settings: $('screen-settings'),
};
const overlays = {
  countdown: $('overlay-countdown'),
  pause: $('overlay-pause'),
};
const hud = $('hud');

// ── Init Three.js ──
function initRenderer() {
  const canvas = $('game-canvas');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 500);

  // Bloom post-processing
  composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.5,   // strength (reduced)
    0.3,   // radius (reduced)
    1.0    // threshold (raised - fewer objects trigger bloom)
  );
  composer.addPass(bloomPass);

  // Chromatic aberration shader
  const ChromaticShader = {
    uniforms: {
      tDiffuse: { value: null },
      amount: { value: 0.0 },
    },
    vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float amount;
      varying vec2 vUv;
      void main(){
        vec2 d=vUv-0.5;
        float dist=length(d);
        float offset=amount*dist*0.02;
        vec4 cr=texture2D(tDiffuse,vUv+d*offset);
        vec4 cg=texture2D(tDiffuse,vUv);
        vec4 cb=texture2D(tDiffuse,vUv-d*offset);
        gl_FragColor=vec4(cr.r,cg.g,cb.b,1.0);
      }`,
  };
  chromaticPass = new ShaderPass(ChromaticShader);
  composer.addPass(chromaticPass);

  // Radial (zoom) blur shader
  const RadialBlurShader = {
    uniforms: {
      tDiffuse: { value: null },
      strength: { value: 0.0 },
    },
    vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float strength;
      varying vec2 vUv;
      void main(){
        vec2 dir=vUv-0.5;
        float d=length(dir);
        vec4 c=vec4(0.0);
        float total=0.0;
        for(int i=0;i<8;i++){
          float t=float(i)/8.0;
          float w=1.0-t*0.5;
          c+=texture2D(tDiffuse,vUv-dir*t*strength*d)*w;
          total+=w;
        }
        gl_FragColor=c/total;
      }`,
  };
  radialBlurPass = new ShaderPass(RadialBlurShader);
  composer.addPass(radialBlurPass);

  // Film grain shader (city night)
  const GrainShader = {
    uniforms: { tDiffuse: { value: null }, amount: { value: 0.0 }, time: { value: 0.0 } },
    vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform float amount; uniform float time;
      varying vec2 vUv;
      float rand(vec2 co){return fract(sin(dot(co,vec2(12.9898,78.233)))*43758.5453);}
      void main(){
        vec4 c=texture2D(tDiffuse,vUv);
        float noise=rand(vUv+vec2(time))*amount;
        gl_FragColor=vec4(c.rgb+vec3(noise-amount*0.5),1.0);
      }`,
  };
  grainPass = new ShaderPass(GrainShader);
  composer.addPass(grainPass);

  // Rear-view mirror camera
  rearCamera = new THREE.PerspectiveCamera(50, 3, 0.5, 150);
  rearRenderTarget = new THREE.WebGLRenderTarget(240, 80);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
  });
}

// ── Particle Systems ──
function initSpeedLines() {
  const count = 80;
  const geom = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const alphas = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    resetSpeedLine(positions, velocities, alphas, i);
  }

  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('alpha', new THREE.BufferAttribute(alphas, 1));

  const mat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 0.08,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  speedLines = new THREE.Points(geom, mat);
  speedLines._velocities = velocities;
  speedLines._count = count;
  speedLines.frustumCulled = false;
  scene.add(speedLines);
}

function resetSpeedLine(pos, vel, alpha, i) {
  const i3 = i * 3;
  pos[i3] = (Math.random() - 0.5) * 12;
  pos[i3 + 1] = Math.random() * 5 + 0.5;
  pos[i3 + 2] = (Math.random() - 0.5) * 30;
  vel[i3] = 0;
  vel[i3 + 1] = 0;
  vel[i3 + 2] = -40 - Math.random() * 30;
  alpha[i] = Math.random();
}

function updateSpeedLines(dt) {
  if (!speedLines || !playerCar) return;

  const speedRatio = Math.min(1, playerCar.getSpeedKmh() / (playerCar.def.topSpeed * 0.7));
  speedLines.material.opacity = speedRatio * 0.3;
  speedLines.material.size = 0.04 + speedRatio * 0.1;

  if (speedRatio < 0.3) { speedLines.visible = false; return; }
  speedLines.visible = true;

  // Position relative to player
  const forward = new THREE.Vector3(Math.sin(playerCar.rotation), 0, Math.cos(playerCar.rotation));
  speedLines.position.copy(playerCar.position).add(forward.clone().multiplyScalar(5));
  speedLines.position.y = 0;
  speedLines.rotation.y = playerCar.rotation;

  const pos = speedLines.geometry.attributes.position.array;
  const vel = speedLines._velocities;
  const alpha = speedLines.geometry.attributes.alpha.array;

  for (let i = 0; i < speedLines._count; i++) {
    const i3 = i * 3;
    pos[i3] += vel[i3] * dt;
    pos[i3 + 1] += vel[i3 + 1] * dt;
    pos[i3 + 2] += vel[i3 + 2] * dt * speedRatio;
    alpha[i] -= dt * 1.5;

    if (pos[i3 + 2] < -20 || alpha[i] <= 0) {
      resetSpeedLine(pos, vel, alpha, i);
    }
  }

  speedLines.geometry.attributes.position.needsUpdate = true;
  speedLines.geometry.attributes.alpha.needsUpdate = true;
}

// Tire smoke
function initTireSmoke() {
  const smokeGeo = new THREE.PlaneGeometry(0.25, 0.25);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xcccccc,
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });

  tireSmokePool = [];
  for (let i = 0; i < 40; i++) {
    const smoke = new THREE.Mesh(smokeGeo, smokeMat.clone());
    smoke.visible = false;
    smoke.userData = { life: 0, maxLife: 0, vel: new THREE.Vector3() };
    scene.add(smoke);
    tireSmokePool.push(smoke);
  }
}

let smokeIdx = 0;
function emitTireSmoke(pos, vel) {
  const smoke = tireSmokePool[smokeIdx % tireSmokePool.length];
  smokeIdx++;
  smoke.position.copy(pos);
  smoke.position.y = 0.1;
  smoke.visible = true;
  smoke.material.opacity = 0.2;
  smoke.scale.setScalar(0.4 + Math.random() * 0.3);
  smoke.userData.life = 0;
  smoke.userData.maxLife = 0.5 + Math.random() * 0.5;
  smoke.userData.vel.copy(vel).multiplyScalar(0.2);
  smoke.userData.vel.y = 1 + Math.random() * 0.5;
  smoke.userData.vel.x += (Math.random() - 0.5) * 2;
  smoke.userData.vel.z += (Math.random() - 0.5) * 2;
}

function updateTireSmoke(dt) {
  for (const smoke of tireSmokePool) {
    if (!smoke.visible) continue;
    smoke.userData.life += dt;
    const t = smoke.userData.life / smoke.userData.maxLife;
    if (t >= 1) { smoke.visible = false; continue; }
    smoke.position.add(smoke.userData.vel.clone().multiplyScalar(dt));
    smoke.userData.vel.y -= dt * 2;
    smoke.material.opacity = 0.2 * (1 - t);
    smoke.scale.setScalar(0.4 + t * 0.8);
    smoke.lookAt(camera.position);
  }

  // Emit smoke when player is drifting
  if (!playerCar) return;
  const inp = input.getInput();
  const speedRatio = playerCar.getSpeedKmh() / playerCar.def.topSpeed;
  const drifting = playerCar.isDrifting || (Math.abs(inp.steer) > 0.5 && speedRatio > 0.4);

  // More intense smoke during drift system activation
  const smokeChance = playerCar.isDrifting ? 0.9 : 0.7;
  if (drifting && Math.random() < smokeChance) {
    const forward = new THREE.Vector3(Math.sin(playerCar.rotation), 0, Math.cos(playerCar.rotation));
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    // Rear wheels
    for (const s of [-1, 1]) {
      const wheelPos = playerCar.position.clone()
        .add(forward.clone().multiplyScalar(-BODY_L * 0.3))
        .add(right.clone().multiplyScalar(s * BODY_W * 0.55));
      emitTireSmoke(wheelPos, forward.clone().multiplyScalar(-playerCar.speed * 0.5));
    }
  }
}

// Collision sparks
function initSparks() {
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  const sparkMat = new THREE.PointsMaterial({
    color: 0xffaa44,
    size: 0.08,
    sizeAttenuation: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  sparkPool = [];
  for (let i = 0; i < 30; i++) {
    const spark = new THREE.Points(sparkGeo.clone(), sparkMat.clone());
    spark.visible = false;
    spark.userData = { life: 0, vel: new THREE.Vector3() };
    scene.add(spark);
    sparkPool.push(spark);
  }
}

let sparkIdx = 0;
function emitSparks(pos, count = 5) {
  for (let i = 0; i < count; i++) {
    const spark = sparkPool[sparkIdx % sparkPool.length];
    sparkIdx++;
    spark.position.copy(pos);
    spark.position.y = 0.5;
    spark.visible = true;
    spark.material.opacity = 1;
    spark.userData.life = 0;
    spark.userData.vel.set(
      (Math.random() - 0.5) * 10,
      2 + Math.random() * 5,
      (Math.random() - 0.5) * 10
    );
  }
}

function updateSparks(dt) {
  for (const spark of sparkPool) {
    if (!spark.visible) continue;
    spark.userData.life += dt;
    if (spark.userData.life > 0.4) { spark.visible = false; continue; }
    spark.position.add(spark.userData.vel.clone().multiplyScalar(dt));
    spark.userData.vel.y -= 15 * dt;
    spark.material.opacity = 1 - spark.userData.life / 0.4;
  }
}

// ── Exhaust Flame ──
function initExhaust() {
  exhaustPool = [];
  const geo = new THREE.PlaneGeometry(0.15, 0.15);
  for (let i = 0; i < 20; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff6622, transparent: true, opacity: 0.6,
      depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    const p = new THREE.Mesh(geo, mat);
    p.visible = false;
    p.userData = { life: 0, vel: new THREE.Vector3() };
    scene.add(p);
    exhaustPool.push(p);
  }
}

let exhaustIdx = 0;
function updateExhaust(dt) {
  if (!playerCar) return;
  const inp = input.getInput();
  const speedRatio = playerCar.getSpeedKmh() / playerCar.def.topSpeed;

  // Emit on high speed or backfire (releasing accel at high speed)
  const emitting = (inp.accel && speedRatio > 0.6) || (!inp.accel && speedRatio > 0.5);
  if (emitting && Math.random() > 0.5) {
    const fwd = new THREE.Vector3(Math.sin(playerCar.rotation), 0, Math.cos(playerCar.rotation));
    const pos = playerCar.position.clone().add(fwd.clone().multiplyScalar(-BODY_L / 2 - 0.2));
    pos.y = 0.35;
    const p = exhaustPool[exhaustIdx % exhaustPool.length];
    exhaustIdx++;
    p.position.copy(pos);
    p.visible = true;
    p.userData.life = 0;
    p.userData.vel.copy(fwd).multiplyScalar(-3 - Math.random() * 3);
    p.userData.vel.y = 0.5 + Math.random();
    p.scale.setScalar(0.3 + Math.random() * 0.4);
    const backfire = !inp.accel && speedRatio > 0.5;
    p.material.color.setHex(backfire ? 0xff4400 : 0xff8844);
    p.material.opacity = backfire ? 0.8 : 0.5;
  }

  for (const p of exhaustPool) {
    if (!p.visible) continue;
    p.userData.life += dt;
    if (p.userData.life > 0.25) { p.visible = false; continue; }
    p.position.add(p.userData.vel.clone().multiplyScalar(dt));
    const t = p.userData.life / 0.25;
    p.material.opacity *= (1 - t * 0.5);
    p.scale.multiplyScalar(1 + dt * 3);
    p.lookAt(camera.position);
  }
}

// ── Off-road Dust ──
function initDust() {
  dustPool = [];
  const geo = new THREE.PlaneGeometry(0.4, 0.4);
  for (let i = 0; i < 25; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xccaa77, transparent: true, opacity: 0.3,
      depthWrite: false, side: THREE.DoubleSide,
    });
    const p = new THREE.Mesh(geo, mat);
    p.visible = false;
    p.userData = { life: 0, maxLife: 0, vel: new THREE.Vector3() };
    scene.add(p);
    dustPool.push(p);
  }
}

let dustIdx = 0;
function updateDust(dt) {
  if (!playerCar || !track) return;
  const onRoad = track.isOnRoad(playerCar.position);
  const speedRatio = playerCar.getSpeedKmh() / playerCar.def.topSpeed;

  if (!onRoad && speedRatio > 0.15 && Math.random() > 0.4) {
    const fwd = new THREE.Vector3(Math.sin(playerCar.rotation), 0, Math.cos(playerCar.rotation));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    for (const s of [-1, 1]) {
      const wp = playerCar.position.clone()
        .add(fwd.clone().multiplyScalar(-BODY_L * 0.3))
        .add(right.clone().multiplyScalar(s * BODY_W * 0.5));
      const p = dustPool[dustIdx % dustPool.length];
      dustIdx++;
      p.position.copy(wp);
      p.position.y = 0.2;
      p.visible = true;
      p.userData.life = 0;
      p.userData.maxLife = 0.6 + Math.random() * 0.5;
      p.userData.vel.set((Math.random() - 0.5) * 2, 1 + Math.random(), (Math.random() - 0.5) * 2);
      p.scale.setScalar(0.4);
      // Color by track theme
      const trackId = TRACK_DEFS[selectedTrackIdx].id;
      p.material.color.setHex(trackId === 'desert' ? 0xccaa66 : trackId === 'coastal' ? 0x558844 : 0x888888);
    }
  }

  for (const p of dustPool) {
    if (!p.visible) continue;
    p.userData.life += dt;
    const t = p.userData.life / p.userData.maxLife;
    if (t >= 1) { p.visible = false; continue; }
    p.position.add(p.userData.vel.clone().multiplyScalar(dt));
    p.userData.vel.y -= dt * 2;
    p.material.opacity = 0.3 * (1 - t);
    p.scale.setScalar(0.4 + t * 1.0);
    p.lookAt(camera.position);
  }
}

// ── Track Animated Elements ──
function initTrackAnimations() {
  animatedTrafficLights = [];
  animatedWindmills = [];
  if (sandParticles) { scene.remove(sandParticles); sandParticles = null; }
  const trackId = TRACK_DEFS[selectedTrackIdx].id;

  if (trackId === 'city' && track) {
    // Find traffic light bulbs in scene
    track.group.traverse(child => {
      if (child.isMesh && child.geometry.type === 'CircleGeometry' &&
          child.material.emissiveIntensity >= 2 && child.position.y > 3) {
        const colors = [0xff0000, 0xffaa00, 0x00ff00];
        animatedTrafficLights.push({ mesh: child, colors, phase: Math.random() * 10 });
      }
    });
  }

  if (trackId === 'coastal' && track) {
    // Add windmills
    const center = { x: 0, z: 0 };
    track.def.points.forEach(p => { center.x += p[0]; center.z += p[1]; });
    center.x /= track.def.points.length;
    center.z /= track.def.points.length;

    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2 + 0.5;
      const dist = 120 + Math.random() * 40;
      const px = center.x + Math.cos(angle) * dist;
      const pz = center.z + Math.sin(angle) * dist;

      // Tower
      const tower = new THREE.Mesh(
        new THREE.CylinderGeometry(0.6, 1, 15, 6),
        new THREE.MeshStandardMaterial({ color: 0xeeeeee })
      );
      tower.position.set(px, 7.5, pz);
      scene.add(tower);

      // Blades group
      const bladeGroup = new THREE.Group();
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(
          new THREE.BoxGeometry(0.4, 8, 0.1),
          new THREE.MeshStandardMaterial({ color: 0xdddddd })
        );
        blade.position.y = 4;
        blade.rotation.z = (b / 3) * Math.PI * 2;
        const pivot = new THREE.Group();
        pivot.add(blade);
        bladeGroup.add(pivot);
      }
      bladeGroup.position.set(px, 15, pz);
      scene.add(bladeGroup);
      animatedWindmills.push(bladeGroup);
    }
  }

  if (trackId === 'desert') {
    // Sand particles blowing
    const count = 200;
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 100;
      positions[i * 3 + 1] = Math.random() * 3;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 100;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xccaa66, size: 0.1, transparent: true, opacity: 0.3,
      depthWrite: false, sizeAttenuation: true,
    });
    sandParticles = new THREE.Points(geo, mat);
    sandParticles.frustumCulled = false;
    scene.add(sandParticles);
  }
}

function updateTrackAnimations(dt) {
  const time = performance.now() * 0.001;

  // Traffic lights cycle
  for (const tl of animatedTrafficLights) {
    const idx = Math.floor((time + tl.phase) / 3) % 3;
    tl.mesh.material.color.setHex(tl.colors[idx]);
    tl.mesh.material.emissive.setHex(tl.colors[idx]);
  }

  // Windmill rotation
  for (const wm of animatedWindmills) {
    wm.rotation.z += dt * 0.5;
  }

  // Sand particles drift
  if (sandParticles && playerCar) {
    sandParticles.position.set(playerCar.position.x, 0, playerCar.position.z);
    const pos = sandParticles.geometry.attributes.position.array;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] += dt * 8; // wind direction
      pos[i + 1] += Math.sin(time + pos[i] * 0.5) * dt * 0.5;
      if (pos[i] > 50) pos[i] = -50;
    }
    sandParticles.geometry.attributes.position.needsUpdate = true;
  }
}

// ── Lap Notification ──
function showLapNotify(text) {
  const el = $('lap-notify');
  el.textContent = text;
  el.classList.remove('hidden');
  el.style.animation = 'none';
  el.offsetHeight; // reflow
  el.style.animation = '';
  setTimeout(() => el.classList.add('hidden'), 1500);
}

// ── Position Change ──
function checkPositionChange(newPos) {
  if (newPos !== prevPlayerPos) {
    const wrap = $('hud-position-wrap');
    wrap.classList.remove('pos-up', 'pos-down');
    void wrap.offsetHeight;
    wrap.classList.add(newPos < prevPlayerPos ? 'pos-up' : 'pos-down');
    setTimeout(() => wrap.classList.remove('pos-up', 'pos-down'), 500);
    prevPlayerPos = newPos;
  }
}

// ── Confetti ──
function startConfetti() {
  const canvas = $('confetti-canvas');
  canvas.classList.remove('hidden');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  confettiActive = true;
  confettiParticles = [];
  const colors = ['#ff6b35', '#f7c948', '#4ecdc4', '#ff44aa', '#44aaff', '#fff'];
  for (let i = 0; i < 150; i++) {
    confettiParticles.push({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * canvas.height * 0.5,
      w: 4 + Math.random() * 6,
      h: 8 + Math.random() * 10,
      color: colors[Math.floor(Math.random() * colors.length)],
      vx: (Math.random() - 0.5) * 3,
      vy: 2 + Math.random() * 4,
      rot: Math.random() * 360,
      rotSpeed: (Math.random() - 0.5) * 10,
    });
  }
}

function updateConfetti() {
  if (!confettiActive) return;
  const canvas = $('confetti-canvas');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  let alive = false;
  for (const p of confettiParticles) {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.05;
    p.rot += p.rotSpeed;
    if (p.y < canvas.height + 20) alive = true;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate((p.rot * Math.PI) / 180);
    ctx.fillStyle = p.color;
    ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    ctx.restore();
  }
  if (!alive) {
    confettiActive = false;
    canvas.classList.add('hidden');
  }
}

function stopConfetti() {
  confettiActive = false;
  $('confetti-canvas').classList.add('hidden');
}

// ── Sound System (Enhanced) ──
let engineOsc2 = null, engineGain2 = null, engineFilter = null, engineFilter2 = null;
let tireNoiseNode = null, tireNoiseGain = null;
let bgmInterval = null;
let prevGear = 1;
let wrongWayBeepTimer = 0;

function initSound() {
  if (audioCtx) return;
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();

    // Engine layer 1: low rumble (sawtooth)
    engineOsc = audioCtx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 80;
    engineFilter = audioCtx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 300;
    engineFilter.Q.value = 2;
    engineGain = audioCtx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(audioCtx.destination);
    engineOsc.start();

    // Engine layer 2: mid harmonic (square, octave up)
    engineOsc2 = audioCtx.createOscillator();
    engineOsc2.type = 'square';
    engineOsc2.frequency.value = 160;
    engineFilter2 = audioCtx.createBiquadFilter();
    engineFilter2.type = 'bandpass';
    engineFilter2.frequency.value = 500;
    engineFilter2.Q.value = 3;
    engineGain2 = audioCtx.createGain();
    engineGain2.gain.value = 0;
    engineOsc2.connect(engineFilter2);
    engineFilter2.connect(engineGain2);
    engineGain2.connect(audioCtx.destination);
    engineOsc2.start();

    // Tire screech: filtered noise
    const bufferSize = audioCtx.sampleRate;
    const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    tireNoiseNode = audioCtx.createBufferSource();
    tireNoiseNode.buffer = noiseBuffer;
    tireNoiseNode.loop = true;
    const tireFilter = audioCtx.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.frequency.value = 3000;
    tireFilter.Q.value = 5;
    tireNoiseGain = audioCtx.createGain();
    tireNoiseGain.gain.value = 0;
    tireNoiseNode.connect(tireFilter);
    tireFilter.connect(tireNoiseGain);
    tireNoiseGain.connect(audioCtx.destination);
    tireNoiseNode.start();

    prevGear = 1;
  } catch (e) { soundEnabled = false; }
}

function updateSound(dt) {
  if (!audioCtx || !playerCar || !soundEnabled) return;
  const speed = playerCar.getSpeedKmh();
  const maxSpeed = playerCar.def.topSpeed;
  const ratio = Math.min(1, speed / maxSpeed);
  const rpm = rpmValue || 0;

  // Engine layer 1: low rumble
  const baseFreq = 55 + rpm * 100 + ratio * 60;
  engineOsc.frequency.value = baseFreq;
  engineFilter.frequency.value = 250 + ratio * 400;
  engineFilter.Q.value = 1.5 + rpm * 3;
  engineGain.gain.value = Math.min(0.05, 0.008 + ratio * 0.04);

  // Engine layer 2: harmonic
  engineOsc2.frequency.value = baseFreq * 2.02;
  engineFilter2.frequency.value = 400 + rpm * 600;
  engineGain2.gain.value = Math.min(0.025, 0.003 + rpm * 0.02);

  // Tire screech on drift/hard brake
  const inp = input.getInput();
  const drifting = playerCar.isDrifting || (Math.abs(inp.steer) > 0.5 && ratio > 0.3);
  const hardBrake = inp.brake && ratio > 0.4;
  const driftVol = playerCar.isDrifting ? 0.04 + playerCar.driftIntensity * 0.02 : (drifting ? 0.03 : 0);
  const tireVol = driftVol + (hardBrake ? 0.02 : 0);
  tireNoiseGain.gain.value += (tireVol - tireNoiseGain.gain.value) * 0.15;

  // Gear shift sound
  if (currentGear !== prevGear) {
    playSound(1800, 0.04, 'square', 0.04);
    // Brief engine dip
    engineGain.gain.value *= 0.3;
    prevGear = currentGear;
  }

  // Wrong way beep
  if (wrongWayActive) {
    wrongWayBeepTimer -= dt;
    if (wrongWayBeepTimer <= 0) {
      playSound(400, 0.15, 'square', 0.06);
      wrongWayBeepTimer = 0.6;
    }
  } else {
    wrongWayBeepTimer = 0;
  }
}

function playSound(freq, duration, type = 'square', volume = 0.08) {
  if (!audioCtx || !soundEnabled) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.value = volume;
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

function playCollisionSound() {
  playSound(80, 0.1, 'sawtooth', 0.1);
  playSound(150, 0.08, 'square', 0.06);
}
function playCountdownBeep() { playSound(800, 0.1, 'sine', 0.05); }
function playGoSound() { playSound(1200, 0.25, 'sine', 0.07); playSound(1600, 0.15, 'sine', 0.04); }
function playLapSound() { playSound(600, 0.15, 'sine', 0.05); setTimeout(() => playSound(900, 0.12, 'sine', 0.04), 100); }
function playNitroSound() { playSound(60, 0.5, 'sawtooth', 0.08); playSound(120, 0.3, 'sine', 0.04); }
function playDriftBoostSound() { playSound(200, 0.3, 'sawtooth', 0.06); playSound(400, 0.2, 'sine', 0.04); }
function playUIClick() { playSound(1000, 0.03, 'sine', 0.03); }
function playVictoryFanfare() {
  const notes = [523, 659, 784, 1047]; // C E G C
  notes.forEach((f, i) => setTimeout(() => playSound(f, 0.3, 'sine', 0.06), i * 150));
}

// ── BGM (Procedural Synthwave) ──
let bgmOscs = [];
let bgmGainNode = null;
let bgmBassOsc = null;
let bgmBeat = 0;

function startBGM() {
  if (!audioCtx || !soundEnabled) return;
  stopBGM(); stopDrums(); stopAmbientSound();
  bgmGainNode = audioCtx.createGain();
  bgmGainNode.gain.value = 0.02;
  bgmGainNode.connect(audioCtx.destination);

  // Pad chord (2 detuned saws through LP filter)
  const chords = [
    [130.8, 164.8, 196.0],  // C minor
    [116.5, 146.8, 174.6],  // Bb major
    [103.8, 130.8, 155.6],  // Ab major
    [116.5, 146.8, 174.6],  // Bb major
  ];
  let chordIdx = 0;

  // Create pad oscillators
  for (let i = 0; i < 3; i++) {
    const osc = audioCtx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = chords[0][i];
    const f = audioCtx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 600;
    f.Q.value = 1;
    osc.connect(f);
    f.connect(bgmGainNode);
    osc.start();
    bgmOscs.push({ osc, filter: f });
  }

  // Bass
  bgmBassOsc = audioCtx.createOscillator();
  bgmBassOsc.type = 'square';
  bgmBassOsc.frequency.value = chords[0][0] / 2;
  const bassGain = audioCtx.createGain();
  bassGain.gain.value = 0.03;
  const bassFilter = audioCtx.createBiquadFilter();
  bassFilter.type = 'lowpass';
  bassFilter.frequency.value = 200;
  bgmBassOsc.connect(bassFilter);
  bassFilter.connect(bassGain);
  bassGain.connect(audioCtx.destination);
  bgmBassOsc.start();

  // Chord progression timer
  bgmInterval = setInterval(() => {
    chordIdx = (chordIdx + 1) % chords.length;
    const c = chords[chordIdx];
    bgmOscs.forEach((o, i) => {
      o.osc.frequency.setTargetAtTime(c[i], audioCtx.currentTime, 0.1);
    });
    bgmBassOsc.frequency.setTargetAtTime(c[0] / 2, audioCtx.currentTime, 0.1);
  }, 2000);
}

function stopBGM() {
  if (bgmInterval) { clearInterval(bgmInterval); bgmInterval = null; }
  bgmOscs.forEach(o => { try { o.osc.stop(); } catch(e){} });
  bgmOscs = [];
  if (bgmBassOsc) { try { bgmBassOsc.stop(); } catch(e){} bgmBassOsc = null; }
}

// ── BGM Drums ──
let drumInterval = null;
let drumBeat = 0;

function startDrums() {
  if (!audioCtx || !soundEnabled) return;
  stopDrums();
  const bpm = 128;
  const beatMs = 60000 / bpm / 2; // 8th notes
  drumBeat = 0;
  drumInterval = setInterval(() => {
    const step = drumBeat % 8;
    // Kick on 0, 4
    if (step === 0 || step === 4) {
      const osc = audioCtx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 60;
      osc.frequency.exponentialRampToValueAtTime(30, audioCtx.currentTime + 0.1);
      const g = audioCtx.createGain();
      g.gain.value = 0.07;
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);
      osc.connect(g); g.connect(audioCtx.destination);
      osc.start(); osc.stop(audioCtx.currentTime + 0.15);
    }
    // Hihat on every beat, accent on odd
    const buf = audioCtx.createBuffer(1, 1200, audioCtx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < 1200; i++) d[i] = Math.random() * 2 - 1;
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    const hf = audioCtx.createBiquadFilter();
    hf.type = 'highpass'; hf.frequency.value = 7000;
    const hg = audioCtx.createGain();
    hg.gain.value = step % 2 === 0 ? 0.03 : 0.015;
    hg.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.05);
    src.connect(hf); hf.connect(hg); hg.connect(audioCtx.destination);
    src.start(); src.stop(audioCtx.currentTime + 0.05);
    drumBeat++;
  }, beatMs);
}

function stopDrums() {
  if (drumInterval) { clearInterval(drumInterval); drumInterval = null; }
}

// ── Track Ambient Sound ──
function startAmbientSound(trackId) {
  stopAmbientSound();
  if (!audioCtx || !soundEnabled) return;

  const bufSize = audioCtx.sampleRate * 2;
  const buf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

  ambientNoiseNode = audioCtx.createBufferSource();
  ambientNoiseNode.buffer = buf;
  ambientNoiseNode.loop = true;

  const filter = audioCtx.createBiquadFilter();
  ambientNoiseGain = audioCtx.createGain();

  if (trackId === 'city') {
    filter.type = 'lowpass'; filter.frequency.value = 400;
    ambientNoiseGain.gain.value = 0.015; // distant traffic hum
  } else if (trackId === 'coastal') {
    filter.type = 'bandpass'; filter.frequency.value = 300; filter.Q.value = 0.5;
    ambientNoiseGain.gain.value = 0.025; // ocean waves
  } else {
    filter.type = 'bandpass'; filter.frequency.value = 800; filter.Q.value = 0.3;
    ambientNoiseGain.gain.value = 0.012; // desert wind
  }

  ambientNoiseNode.connect(filter);
  filter.connect(ambientNoiseGain);
  ambientNoiseGain.connect(audioCtx.destination);
  ambientNoiseNode.start();
}

function stopAmbientSound() {
  if (ambientNoiseNode) { try { ambientNoiseNode.stop(); } catch(e){} ambientNoiseNode = null; }
}

// ── Menu BGM ──
function startMenuBGM() {
  if (!audioCtx || !soundEnabled || menuBgmOsc) return;
  menuBgmOsc = audioCtx.createOscillator();
  menuBgmOsc.type = 'sine';
  menuBgmOsc.frequency.value = 110;
  const f = audioCtx.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = 200;
  menuBgmGain = audioCtx.createGain();
  menuBgmGain.gain.value = 0.02;
  menuBgmOsc.connect(f); f.connect(menuBgmGain); menuBgmGain.connect(audioCtx.destination);
  menuBgmOsc.start();
  // Slow pitch drift
  const lfo = audioCtx.createOscillator();
  lfo.type = 'sine'; lfo.frequency.value = 0.1;
  const lfoGain = audioCtx.createGain();
  lfoGain.gain.value = 15;
  lfo.connect(lfoGain); lfoGain.connect(menuBgmOsc.frequency);
  lfo.start();
}

function stopMenuBGM() {
  if (menuBgmOsc) { try { menuBgmOsc.stop(); } catch(e){} menuBgmOsc = null; }
}

// ── Car-specific Engine Tuning ──
function applyCarEngineProfile(carDef) {
  if (!audioCtx || !engineOsc) return;
  // Different cars have different base tones
  if (carDef.id === 'super') {
    engineOsc.type = 'sawtooth'; // aggressive
    engineFilter.Q.value = 3;
  } else if (carDef.id === 'light') {
    engineOsc.type = 'triangle'; // lighter, smoother
    engineFilter.Q.value = 1;
  } else {
    engineOsc.type = 'sawtooth'; // balanced
    engineFilter.Q.value = 2;
  }
}

// ── Doppler Effect for AI ──
function updateDoppler() {
  if (!audioCtx || !playerCar || !soundEnabled) return;
  for (const aiCar of aiCars) {
    const dx = aiCar.position.x - playerCar.position.x;
    const dz = aiCar.position.z - playerCar.position.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist < 20 && dist > 2 && aiCar.speed > 5) {
      // Relative velocity along the line between cars
      const nx = dx / dist, nz = dz / dist;
      const playerFwd = new THREE.Vector3(Math.sin(playerCar.rotation), 0, Math.cos(playerCar.rotation));
      const aiFwd = new THREE.Vector3(Math.sin(aiCar.rotation), 0, Math.cos(aiCar.rotation));
      const relVel = (aiFwd.x * nx + aiFwd.z * nz) * aiCar.speed -
                     (playerFwd.x * nx + playerFwd.z * nz) * playerCar.speed;
      // Quick doppler whoosh
      const vol = Math.max(0, (20 - dist) / 20) * 0.015;
      const pitch = 200 + relVel * 3;
      if (Math.abs(relVel) > 8 && Math.random() > 0.9) {
        playSound(Math.max(80, Math.min(500, pitch)), 0.08, 'sawtooth', vol);
      }
    }
  }
}

// ── Wrong Way Detection ──
function updateWrongWay() {
  if (!playerCar || !track) return;
  const t = track.getClosestT(playerCar.position);
  const trackTan = track.getTangentAt(t);
  const carFwd = new THREE.Vector3(Math.sin(playerCar.rotation), 0, Math.cos(playerCar.rotation));
  const dot = carFwd.dot(trackTan);
  const isWrong = dot < -0.3 && Math.abs(playerCar.speed) > 2;
  const el = $('wrong-way');
  if (isWrong && !wrongWayActive) {
    el.classList.remove('hidden');
    wrongWayActive = true;
  } else if (!isWrong && wrongWayActive) {
    el.classList.add('hidden');
    wrongWayActive = false;
  }
}

// ── Collision Flash & Vignette ──
function triggerHitFlash() {
  const el = $('hit-flash');
  el.classList.remove('hidden');
  el.style.animation = 'none';
  el.offsetHeight;
  el.style.animation = '';
  setTimeout(() => el.classList.add('hidden'), 300);
}

let vignetteOpacity = 0;
function triggerHitVignette(intensity) {
  vignetteOpacity = Math.min(1, vignetteOpacity + intensity);
}

function updateHitVignette(dt) {
  if (vignetteOpacity > 0) {
    vignetteOpacity -= dt * 2;
    if (vignetteOpacity < 0) vignetteOpacity = 0;
  }
  const el = $('hit-vignette');
  if (el) el.style.opacity = vignetteOpacity;
}

// ── Lap Split ──
let lastLapTime = 0;
let bestLapTime = Infinity;
function showLapSplit(currentLapTime) {
  const el = $('lap-split');
  if (!el) return;
  if (bestLapTime < Infinity) {
    const diff = currentLapTime - bestLapTime;
    const sign = diff >= 0 ? '+' : '-';
    const abs = Math.abs(diff).toFixed(2);
    el.textContent = `${sign}${abs}s`;
    el.className = `lap-split ${diff >= 0 ? 'slower' : 'faster'}`;
  } else {
    el.textContent = `${currentLapTime.toFixed(2)}s`;
    el.className = 'lap-split faster';
  }
  el.style.animation = 'none';
  el.offsetHeight;
  el.style.animation = '';
  setTimeout(() => el.classList.add('hidden'), 1500);
  if (currentLapTime < bestLapTime) bestLapTime = currentLapTime;
  lastLapTime = currentLapTime;
}

// ── Tail Light Trails (City) ──
function initTailTrails() {
  tailTrailPool.forEach(m => scene.remove(m));
  tailTrailPool = [];
  if (TRACK_DEFS[selectedTrackIdx].id !== 'city') return;
  // Create trail meshes for player car
  for (let i = 0; i < 20; i++) {
    const geo = new THREE.PlaneGeometry(0.08, 0.5);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff2200, transparent: true, opacity: 0,
      depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(geo, mat);
    m.visible = false;
    m.userData = { life: 0 };
    scene.add(m);
    tailTrailPool.push(m);
  }
}

let trailIdx = 0;
function updateTailTrails(dt) {
  if (!tailTrailPool.length || !playerCar) return;
  const speedRatio = playerCar.getSpeedKmh() / playerCar.def.topSpeed;
  if (speedRatio > 0.3) {
    const fwd = new THREE.Vector3(Math.sin(playerCar.rotation), 0, Math.cos(playerCar.rotation));
    for (const xOff of [-0.5, 0.5]) {
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const pos = playerCar.position.clone()
        .add(fwd.clone().multiplyScalar(-BODY_L / 2 - 0.1))
        .add(right.clone().multiplyScalar(xOff));
      pos.y = 0.52;
      const m = tailTrailPool[trailIdx % tailTrailPool.length];
      trailIdx++;
      m.position.copy(pos);
      m.rotation.y = playerCar.rotation;
      m.visible = true;
      m.material.opacity = speedRatio * 0.3;
      m.userData.life = 0;
    }
  }
  for (const m of tailTrailPool) {
    if (!m.visible) continue;
    m.userData.life += dt;
    m.material.opacity *= 0.92;
    if (m.userData.life > 0.3) m.visible = false;
  }
}

// ── Control Hints ──
function showControlHints() {
  if (hintsShown) return;
  hintsShown = true;
  const el = $('control-hints');
  if (el) {
    el.classList.remove('hidden');
    el.style.animation = 'none';
    el.offsetHeight;
    el.style.animation = '';
    setTimeout(() => el.classList.add('hidden'), 4000);
  }
}

// ── Rain System ──
function initRain() {
  rainPool.forEach(p => scene.remove(p));
  rainPool = [];
  if (TRACK_DEFS[selectedTrackIdx].id !== 'city' || gameSettings.rain !== 'on') return;
  const geo = new THREE.BufferGeometry();
  const count = 250;
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 80;
    positions[i * 3 + 1] = Math.random() * 30;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 80;
    velocities[i] = 20 + Math.random() * 15;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xaabbcc, size: 0.06, transparent: true, opacity: 0.4,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  });
  const rain = new THREE.Points(geo, mat);
  rain._velocities = velocities;
  rain._count = count;
  rain.frustumCulled = false;
  scene.add(rain);
  rainPool.push(rain);
}

function updateRain(dt) {
  if (!rainPool.length || !playerCar) return;
  const rain = rainPool[0];
  if (rain.material.opacity < 0.01) return; // skip update when invisible
  rain.position.set(playerCar.position.x, 0, playerCar.position.z);
  const pos = rain.geometry.attributes.position.array;
  const vel = rain._velocities;
  for (let i = 0; i < rain._count; i++) {
    pos[i * 3 + 1] -= vel[i] * dt;
    if (pos[i * 3 + 1] < 0) {
      pos[i * 3 + 1] = 25 + Math.random() * 5;
      pos[i * 3] = (Math.random() - 0.5) * 80;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
  }
  rain.geometry.attributes.position.needsUpdate = true;
}

// ── Dynamic Weather System ──
const WEATHER_SEQUENCES = {
  city:    ['clear', 'cloudy', 'rain', 'storm', 'rain', 'cloudy', 'clear'],
  coastal: ['clear', 'cloudy', 'rain', 'cloudy', 'clear'],
  desert:  ['clear', 'sandstorm', 'clear'],
};

const WEATHER_INTENSITY_TARGET = {
  clear: 0, cloudy: 0.3, rain: 0.6, storm: 1.0, sandstorm: 0.8,
};

function initWeatherSystem() {
  const trackId = TRACK_DEFS[selectedTrackIdx].id;
  weatherState = 'clear';
  nextWeatherState = 'clear';
  weatherIntensity = 0;
  weatherTargetIntensity = 0;
  weatherTransition = 1;
  lightningTimer = 0;
  lightningFlashIntensity = 0;
  weatherTimer = 30 + Math.random() * 30; // 30-60s until first change

  // Store base fog values for current track
  const trackDef = TRACK_DEFS[selectedTrackIdx];
  baseFogNear = trackDef.theme.fogNear;
  baseFogFar = trackDef.theme.fogFar;

  // If rain setting is off, disable weather rain/storm for city
  // (sandstorm for desert still works since that's not "rain")

  // Spawn rain particles for any track (hidden initially, opacity 0)
  if (gameSettings.rain === 'on' && (trackId === 'city' || trackId === 'coastal')) {
    initRainForWeather();
  }
}

function initRainForWeather() {
  // Remove any existing rain
  rainPool.forEach(p => scene.remove(p));
  rainPool = [];

  const geo = new THREE.BufferGeometry();
  const count = 250;
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 80;
    positions[i * 3 + 1] = Math.random() * 30;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 80;
    velocities[i] = 20 + Math.random() * 15;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xaabbcc, size: 0.06, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  });
  const rain = new THREE.Points(geo, mat);
  rain._velocities = velocities;
  rain._count = count;
  rain.frustumCulled = false;
  scene.add(rain);
  rainPool.push(rain);
}

function getNextWeatherState() {
  const trackId = TRACK_DEFS[selectedTrackIdx].id;
  const seq = WEATHER_SEQUENCES[trackId] || WEATHER_SEQUENCES.coastal;

  // If rain is off, skip rain/storm states
  if (gameSettings.rain !== 'on' && (trackId === 'city' || trackId === 'coastal')) {
    return 'clear';
  }

  const currentIdx = seq.indexOf(weatherState);
  if (currentIdx === -1 || currentIdx >= seq.length - 1) {
    return seq[1] || 'clear'; // wrap around: go to second element (first transition)
  }
  return seq[currentIdx + 1];
}

function updateWeatherSystem(dt) {
  if (!track || !playerCar) return;

  // Count down weather timer
  weatherTimer -= dt;
  if (weatherTimer <= 0) {
    // Start transition to next weather state
    nextWeatherState = getNextWeatherState();
    weatherState = nextWeatherState;
    weatherTargetIntensity = WEATHER_INTENSITY_TARGET[weatherState] || 0;
    weatherTransition = 0;
    weatherTimer = 30 + Math.random() * 60; // 30-90s until next change
  }

  // Lerp transition progress
  if (weatherTransition < 1) {
    weatherTransition = Math.min(1, weatherTransition + dt / 10); // 10s transition
  }

  // Lerp weather intensity toward target
  const lerpSpeed = dt * 0.15;
  if (weatherIntensity < weatherTargetIntensity) {
    weatherIntensity = Math.min(weatherTargetIntensity, weatherIntensity + lerpSpeed);
  } else if (weatherIntensity > weatherTargetIntensity) {
    weatherIntensity = Math.max(weatherTargetIntensity, weatherIntensity - lerpSpeed);
  }

  const trackId = TRACK_DEFS[selectedTrackIdx].id;
  const isRaining = weatherState === 'rain' || weatherState === 'storm';
  const isSandstorm = weatherState === 'sandstorm';

  // ── Apply visual effects ──

  // Fog adjustments
  if (scene.fog) {
    let fogNearTarget = baseFogNear;
    let fogFarTarget = baseFogFar;

    if (weatherState === 'cloudy') {
      fogNearTarget = baseFogNear - weatherIntensity * 10;
      fogFarTarget = baseFogFar - weatherIntensity * 20;
    } else if (weatherState === 'rain') {
      fogNearTarget = baseFogNear - weatherIntensity * 20;
      fogFarTarget = baseFogFar - weatherIntensity * 50;
    } else if (weatherState === 'storm') {
      fogNearTarget = baseFogNear - weatherIntensity * 25;
      fogFarTarget = baseFogFar - weatherIntensity * 70;
    } else if (weatherState === 'sandstorm') {
      fogNearTarget = baseFogNear - weatherIntensity * 30;
      fogFarTarget = baseFogFar - weatherIntensity * 100;
    }

    scene.fog.near += (fogNearTarget - scene.fog.near) * dt * 2;
    scene.fog.far += (fogFarTarget - scene.fog.far) * dt * 2;
  }

  // Ambient light adjustments
  if (cachedAmbientLight) {
    let ambientTarget = 0.6;
    if (weatherState === 'cloudy') ambientTarget = 0.6 - weatherIntensity * 0.12;
    else if (weatherState === 'rain') ambientTarget = 0.6 - weatherIntensity * 0.18;
    else if (weatherState === 'storm') ambientTarget = 0.6 - weatherIntensity * 0.25;
    else if (weatherState === 'sandstorm') ambientTarget = 0.6 - weatherIntensity * 0.15;

    cachedAmbientLight.intensity += (ambientTarget - cachedAmbientLight.intensity) * dt * 2;
  }

  // Rain particle opacity
  if (rainPool.length > 0 && isRaining) {
    const rainOpacity = weatherState === 'storm' ? weatherIntensity * 0.5 : weatherIntensity * 0.35;
    rainPool[0].material.opacity += (rainOpacity - rainPool[0].material.opacity) * dt * 3;
  } else if (rainPool.length > 0 && !isRaining) {
    rainPool[0].material.opacity += (0 - rainPool[0].material.opacity) * dt * 3;
  }

  // Road wetness (rain/storm)
  if (isRaining && track.roadMesh && track.roadMesh.material) {
    const targetRoughness = 0.3 - weatherIntensity * 0.15;
    const targetMetalness = 0.4 + weatherIntensity * 0.2;
    track.roadMesh.material.roughness += (targetRoughness - track.roadMesh.material.roughness) * dt * 2;
    track.roadMesh.material.metalness += (targetMetalness - track.roadMesh.material.metalness) * dt * 2;
  } else if (!isRaining && track.roadMesh && track.roadMesh.material) {
    track.roadMesh.material.roughness += (0.3 - track.roadMesh.material.roughness) * dt * 0.5;
    track.roadMesh.material.metalness += (0.4 - track.roadMesh.material.metalness) * dt * 0.5;
  }

  // Sandstorm: increase sand particle opacity and count visibility
  if (isSandstorm && sandParticles) {
    sandParticles.material.opacity += (0.3 + weatherIntensity * 0.5 - sandParticles.material.opacity) * dt * 2;
    sandParticles.material.size += (0.1 + weatherIntensity * 0.15 - sandParticles.material.size) * dt * 2;
  } else if (!isSandstorm && sandParticles) {
    sandParticles.material.opacity += (0.3 - sandParticles.material.opacity) * dt * 0.5;
    sandParticles.material.size += (0.1 - sandParticles.material.size) * dt * 0.5;
  }

  // ── Lightning (storm only) ──
  if (weatherState === 'storm') {
    lightningTimer -= dt;
    if (lightningTimer <= 0) {
      lightningFlashIntensity = 1.0;
      playSound(40, 0.8, 'sawtooth', 0.1);
      lightningTimer = 5 + Math.random() * 10; // 5-15s
    }
  }

  // Decay lightning flash
  if (lightningFlashIntensity > 0) {
    lightningFlashIntensity = Math.max(0, lightningFlashIntensity - dt / 0.3);
    // Flash ambient light
    if (cachedAmbientLight) {
      cachedAmbientLight.intensity += lightningFlashIntensity * 1.5;
    }
    // Flash tone mapping exposure
    renderer.toneMappingExposure = 1.0 + lightningFlashIntensity * 1.0;
  } else {
    renderer.toneMappingExposure += (1.0 - renderer.toneMappingExposure) * dt * 5;
  }

  // ── Friction effects on cars ──
  if (isRaining || weatherState === 'storm') {
    const frictionMod = weatherIntensity * 0.015;
    playerCar.friction = 0.985 - frictionMod;
    for (const ai of aiCars) {
      ai.friction = 0.985 - frictionMod;
    }
  } else if (isSandstorm) {
    // Slight speed penalty from headwind in sandstorm (reduce friction slightly)
    const frictionMod = weatherIntensity * 0.008;
    playerCar.friction = 0.985 - frictionMod;
    for (const ai of aiCars) {
      ai.friction = 0.985 - frictionMod;
    }
  } else {
    // Restore normal friction
    playerCar.friction = 0.985;
    for (const ai of aiCars) {
      ai.friction = 0.985;
    }
  }

  // Update HUD weather indicator
  const weatherEl = $('hud-weather');
  if (weatherEl) {
    const icons = { clear: '\u2600\uFE0F', cloudy: '\u2601\uFE0F', rain: '\uD83C\uDF27\uFE0F', storm: '\u26C8\uFE0F', sandstorm: '\uD83C\uDF2A\uFE0F' };
    weatherEl.textContent = icons[weatherState] || '\u2600\uFE0F';
  }
}

// ── Gear / RPM ──
function updateGearRPM() {
  if (!playerCar) return;
  const speed = playerCar.getSpeedKmh();
  const maxSpeed = playerCar.def.topSpeed;
  const ratio = Math.min(1, speed / maxSpeed);

  // 5-speed gearbox
  const gearRanges = [0, 0.15, 0.35, 0.55, 0.75, 1.01];
  let gear = 1;
  for (let g = 1; g < gearRanges.length; g++) {
    if (ratio >= gearRanges[g]) gear = g + 1;
  }
  currentGear = Math.min(5, gear);

  // RPM within current gear range
  const gearLow = gearRanges[currentGear - 1];
  const gearHigh = gearRanges[currentGear];
  rpmValue = (ratio - gearLow) / (gearHigh - gearLow);
  rpmValue = Math.max(0, Math.min(1, rpmValue));

  $('hud-gear').textContent = currentGear;

  // Draw RPM bar
  const canvas = $('rpm-gauge');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // BG
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(0, 0, w, h);

  // RPM segments
  const segments = 12;
  const segW = (w - 4) / segments;
  for (let s = 0; s < segments; s++) {
    const filled = s / segments < rpmValue;
    if (!filled) continue;
    const t = s / segments;
    ctx.fillStyle = t < 0.6 ? '#4ecdc4' : t < 0.8 ? '#f7c948' : '#ff4444';
    ctx.fillRect(2 + s * segW, 3, segW - 2, h - 6);
  }

  // Border
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0, 0, w, h);
}

// ── Rear Mirror ──
function updateRearMirror() {
  if (!playerCar || !rearCamera || !track) return;
  const canvas = $('rear-mirror');
  if (!canvas) return;

  const forward = new THREE.Vector3(Math.sin(playerCar.rotation), 0, Math.cos(playerCar.rotation));
  rearCamera.position.copy(playerCar.position)
    .add(forward.clone().multiplyScalar(-1))
    .add(new THREE.Vector3(0, 2.5, 0));
  rearCamera.lookAt(
    playerCar.position.x - forward.x * 20,
    1.5,
    playerCar.position.z - forward.z * 20
  );

  renderer.setRenderTarget(rearRenderTarget);
  renderer.render(scene, rearCamera);
  renderer.setRenderTarget(null);

  // Copy to 2D canvas
  const ctx = canvas.getContext('2d');
  if (!rearPixelBuffer) rearPixelBuffer = new Uint8Array(240 * 80 * 4);
  const pixels = rearPixelBuffer;
  renderer.readRenderTargetPixels(rearRenderTarget, 0, 0, 240, 80, pixels);
  const imgData = ctx.createImageData(240, 80);
  // Flip vertically and mirror horizontally
  for (let y = 0; y < 80; y++) {
    for (let x = 0; x < 240; x++) {
      const srcIdx = ((79 - y) * 240 + (239 - x)) * 4;
      const dstIdx = (y * 240 + x) * 4;
      imgData.data[dstIdx] = pixels[srcIdx];
      imgData.data[dstIdx + 1] = pixels[srcIdx + 1];
      imgData.data[dstIdx + 2] = pixels[srcIdx + 2];
      imgData.data[dstIdx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  // Tint overlay
  ctx.fillStyle = 'rgba(0,0,30,0.15)';
  ctx.fillRect(0, 0, 240, 80);
}

// ── Heat Haze ──
function initHaze() {
  if (hazeMesh) { scene.remove(hazeMesh); hazeMesh = null; }
  if (TRACK_DEFS[selectedTrackIdx].id !== 'desert') return;
  const geo = new THREE.PlaneGeometry(20, 3, 20, 4);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.03,
    side: THREE.DoubleSide, depthWrite: false,
  });
  hazeMesh = new THREE.Mesh(geo, mat);
  hazeMesh.userData.basePositions = geo.attributes.position.array.slice();
  scene.add(hazeMesh);
}

function updateHaze(dt) {
  if (!hazeMesh || !playerCar) return;
  const forward = new THREE.Vector3(Math.sin(playerCar.rotation), 0, Math.cos(playerCar.rotation));
  hazeMesh.position.copy(playerCar.position).add(forward.clone().multiplyScalar(15));
  hazeMesh.position.y = 0.5;
  hazeMesh.lookAt(camera.position.x, 0.5, camera.position.z);

  const time = performance.now() * 0.003;
  const base = hazeMesh.userData.basePositions;
  const pos = hazeMesh.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const bx = base[i * 3], by = base[i * 3 + 1];
    pos.array[i * 3] = bx + Math.sin(time * 2 + by * 3) * 0.15;
    pos.array[i * 3 + 1] = by + Math.sin(time * 3 + bx * 2) * 0.1;
  }
  pos.needsUpdate = true;
  hazeMesh.material.opacity = 0.02 + Math.sin(time) * 0.01;
}

// ── Nitro ──
function activateNitro() {
  if (nitroActive || nitroCooldown > 0 || nitroCharges <= 0) return;
  nitroActive = true;
  nitroTimer = NITRO_DURATION;
  nitroCharges--;
  playNitroSound();
}

function updateNitro(dt) {
  if (nitroCooldown > 0) nitroCooldown = Math.max(0, nitroCooldown - dt);
  if (!nitroActive || !playerCar) return;
  nitroTimer -= dt;
  if (nitroTimer <= 0) {
    nitroActive = false;
    nitroCooldown = NITRO_COOLDOWN;
    return;
  }
  playerCar.speed = Math.min(playerCar.maxSpeed * 1.25, playerCar.speed + 15 * dt);
}

// ── Skid Marks ──
const MAX_SKID_MARKS = 60;
function initSkidMarks() {
  skidMarks = [];
}

function emitSkidMark(pos) {
  const geom = new THREE.PlaneGeometry(0.35, 1.2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x111111, transparent: true, opacity: 0.5,
    depthWrite: false, side: THREE.DoubleSide,
  });
  const mark = new THREE.Mesh(geom, mat);
  mark.rotation.x = -Math.PI / 2;
  mark.position.set(pos.x, 0.015, pos.z);
  mark.rotation.z = playerCar ? playerCar.rotation : 0;
  mark.userData.life = 0;
  scene.add(mark);
  skidMarks.push(mark);
  // Remove oldest
  if (skidMarks.length > MAX_SKID_MARKS) {
    const old = skidMarks.shift();
    scene.remove(old);
    old.geometry.dispose();
    old.material.dispose();
  }
}

function updateSkidMarks(dt) {
  // Emit when drifting
  if (!playerCar) return;
  const inp = input.getInput();
  const speedRatio = playerCar.getSpeedKmh() / playerCar.def.topSpeed;
  const drifting = Math.abs(inp.steer) > 0.5 && speedRatio > 0.35;
  if (drifting) {
    const forward = new THREE.Vector3(Math.sin(playerCar.rotation), 0, Math.cos(playerCar.rotation));
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    for (const s of [-1, 1]) {
      const wp = playerCar.position.clone()
        .add(forward.clone().multiplyScalar(-BODY_L * 0.3))
        .add(right.clone().multiplyScalar(s * BODY_W * 0.5));
      emitSkidMark(wp);
    }
  }
  // Fade old marks
  for (const mark of skidMarks) {
    mark.userData.life += dt;
    if (mark.userData.life > 4) {
      mark.material.opacity = Math.max(0, 0.5 - (mark.userData.life - 4) * 0.1);
    }
  }
}

// ── Screen Shake ──
function triggerShake(intensity) {
  shakeIntensity = Math.max(shakeIntensity, intensity);
}

function updateShake(dt) {
  if (shakeIntensity > 0.001) {
    shakeOffset.set(
      (Math.random() - 0.5) * shakeIntensity,
      (Math.random() - 0.5) * shakeIntensity * 0.5,
      (Math.random() - 0.5) * shakeIntensity * 0.3
    );
    shakeIntensity *= 0.85; // decay
  } else {
    shakeOffset.set(0, 0, 0);
    shakeIntensity = 0;
  }
}

// ── Screen Management ──
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  Object.values(overlays).forEach(o => o.classList.add('hidden'));
  hud.classList.add('hidden');
  if (screens[name]) screens[name].classList.add('active');
}
function showOverlay(name) {
  Object.values(overlays).forEach(o => o.classList.add('hidden'));
  if (overlays[name]) overlays[name].classList.remove('hidden');
}
function hideOverlays() {
  Object.values(overlays).forEach(o => o.classList.add('hidden'));
}

// ── Car Select ──
function buildCarSelect() {
  const grid = $('car-grid');
  grid.innerHTML = '';
  CAR_DEFS.forEach((def, i) => {
    const card = document.createElement('div');
    card.className = `select-card${i === selectedCarIdx ? ' selected' : ''}`;
    card.innerHTML = `
      <div class="card-name" style="color:${new THREE.Color(def.color).getStyle()}">${def.name}</div>
      <div class="card-desc">${def.nameKo}</div>
    `;
    card.onclick = () => {
      selectedCarIdx = i;
      grid.querySelectorAll('.select-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      updateCarStats();
      updateCarPreview();
    };
    grid.appendChild(card);
  });
  updateCarStats();
  initCarPreview();
  updateCarPreview();
}

// ── Car 3D Preview ──
function initCarPreview() {
  const canvas = $('car-preview-canvas');
  if (!carPreviewRenderer) {
    carPreviewRenderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    carPreviewRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    carPreviewRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    carPreviewScene = new THREE.Scene();
    carPreviewCamera = new THREE.PerspectiveCamera(40, canvas.width / canvas.height, 0.1, 50);
    carPreviewCamera.position.set(4, 2.5, 4);
    carPreviewCamera.lookAt(0, 0.3, 0);
    carPreviewScene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const dl = new THREE.DirectionalLight(0xffffff, 1.2);
    dl.position.set(3, 5, 3);
    carPreviewScene.add(dl);
    carPreviewScene.add(new THREE.HemisphereLight(0x8888ff, 0x333333, 0.4));
  }
  carPreviewRenderer.setSize(canvas.width, canvas.height);
}

function updateCarPreview() {
  if (!carPreviewScene) return;
  if (carPreviewModel) {
    carPreviewScene.remove(carPreviewModel.group);
    carPreviewModel.dispose();
  }
  carPreviewModel = new Car(CAR_DEFS[selectedCarIdx], true);
  carPreviewModel.group.position.set(0, 0, 0);
  carPreviewScene.add(carPreviewModel.group);
  carPreviewAngle = 0;
}

function renderCarPreview(dt) {
  if (!carPreviewRenderer || !carPreviewModel || state !== 'car-select') return;
  carPreviewAngle += dt * 0.8;
  carPreviewModel.group.rotation.y = carPreviewAngle;
  carPreviewRenderer.render(carPreviewScene, carPreviewCamera);
}

function updateCarStats() {
  const def = CAR_DEFS[selectedCarIdx];
  const stats = $('car-stats');
  const bars = [
    { label: 'SPEED', value: def.topSpeed / 230 },
    { label: 'ACCEL', value: def.acceleration },
    { label: 'HANDLE', value: def.handling },
    { label: 'BRAKE', value: def.braking },
  ];
  stats.innerHTML = bars.map(b => `
    <div class="stat-row">
      <span class="stat-label">${b.label}</span>
      <div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${b.value * 100}%"></div></div>
    </div>
  `).join('');
}

// ── Track Select ──
function buildTrackSelect() {
  const grid = $('track-grid');
  grid.innerHTML = '';
  TRACK_DEFS.forEach((def, i) => {
    const card = document.createElement('div');
    card.className = `select-card${i === selectedTrackIdx ? ' selected' : ''}`;
    const best = records.getBest(def.id);
    card.innerHTML = `
      <div class="card-name">${def.name}</div>
      <div class="card-desc">${def.nameKo}</div>
      <div class="card-desc">${'★'.repeat(def.difficulty)}${'☆'.repeat(3 - def.difficulty)}</div>
      <div class="card-desc">${best ? 'BEST: ' + records.formatTime(best) : ''}</div>
    `;
    card.onclick = () => {
      playUIClick();
      selectedTrackIdx = i;
      grid.querySelectorAll('.select-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      updateTrackInfo();
      switchMenuPreviewTrack(i);
    };
    grid.appendChild(card);
  });
  updateTrackInfo();
}

function updateTrackInfo() {
  $('track-info').textContent = TRACK_DEFS[selectedTrackIdx].description;
}

// ── Menu Preview ──
function initMenuPreview() {
  clearScene();
  const def = TRACK_DEFS[0]; // City night for cool menu background
  menuPreviewTrack = new Track(def);
  scene.add(menuPreviewTrack.group);
  scene.background = new THREE.Color(def.theme.sky);
  scene.fog = new THREE.Fog(def.theme.fog, def.theme.fogNear, def.theme.fogFar);
  scene.add(new THREE.AmbientLight(def.theme.ambient, 0.6));
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.0);
  dirLight.position.set(50, 80, 30);
  scene.add(dirLight);
  if (def.id === 'city') {
    scene.add(new THREE.HemisphereLight(0x1a1a3e, 0x0a0a1a, 0.4));
  }
  menuPreviewT = 0;
}

function switchMenuPreviewTrack(idx) {
  clearScene();
  const def = TRACK_DEFS[idx];
  menuPreviewTrack = new Track(def);
  scene.add(menuPreviewTrack.group);
  scene.background = new THREE.Color(def.theme.sky);
  scene.fog = new THREE.Fog(def.theme.fog, def.theme.fogNear, def.theme.fogFar);
  scene.add(new THREE.AmbientLight(def.theme.ambient, 0.6));
  const dl = new THREE.DirectionalLight(0xffffff, 1.0);
  dl.position.set(50, 80, 30);
  scene.add(dl);
  if (def.id === 'city') scene.add(new THREE.HemisphereLight(0x1a1a3e, 0x0a0a1a, 0.4));
  else scene.add(new THREE.HemisphereLight(0xffffff, def.theme.ground, 0.5));
  menuPreviewT = 0;
}

function updateMenuPreview(dt) {
  if (!menuPreviewTrack) return;
  menuPreviewT = (menuPreviewT + dt * 0.02) % 1;
  const p = menuPreviewTrack.curve.getPointAt(menuPreviewT);
  const lookT = (menuPreviewT + 0.03) % 1;
  const lookP = menuPreviewTrack.curve.getPointAt(lookT);
  camera.position.set(p.x, 12, p.z);
  camera.lookAt(lookP.x, 2, lookP.z);
}

function clearScene() {
  scene.traverse(child => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach(m => m.dispose());
      else child.material.dispose();
    }
  });
  while (scene.children.length) {
    scene.remove(scene.children[0]);
  }
  if (menuPreviewTrack) { menuPreviewTrack.dispose(); menuPreviewTrack = null; }
}

// ── Race Setup ──
function showLoading(callback) {
  const trackDef = TRACK_DEFS[selectedTrackIdx];
  $('loading-track-name').textContent = trackDef.name;
  $('loading-tip').textContent = LOADING_TIPS[Math.floor(Math.random() * LOADING_TIPS.length)];
  $('loading-bar').style.width = '0%';
  showScreen('loading');

  let progress = 0;
  const steps = [20, 45, 70, 90, 100];
  let step = 0;
  const advance = () => {
    if (step < steps.length) {
      progress = steps[step++];
      $('loading-bar').style.width = progress + '%';
      if (progress < 100) {
        setTimeout(advance, 150 + Math.random() * 200);
      } else {
        setTimeout(callback, 200);
      }
    }
  };
  setTimeout(advance, 100);
}

function startRace() {
  // Cleanup
  clearScene();
  allCars.forEach(c => c.dispose());
  aiCars = [];
  aiDrivers = [];
  allCars = [];

  const trackDef = TRACK_DEFS[selectedTrackIdx];
  track = new Track(trackDef);
  scene.add(track.group);

  // Lighting
  scene.background = new THREE.Color(trackDef.theme.sky);
  scene.fog = new THREE.Fog(trackDef.theme.fog, trackDef.theme.fogNear, trackDef.theme.fogFar);

  const ambientLight = new THREE.AmbientLight(trackDef.theme.ambient, 0.6);
  scene.add(ambientLight);
  cachedAmbientLight = ambientLight;

  const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
  dirLight.position.set(50, 80, 30);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(1024, 1024);
  dirLight.shadow.camera.near = 1;
  dirLight.shadow.camera.far = 200;
  dirLight.shadow.camera.left = -60;
  dirLight.shadow.camera.right = 60;
  dirLight.shadow.camera.top = 60;
  dirLight.shadow.camera.bottom = -60;
  scene.add(dirLight);
  cachedDirLight = dirLight;

  if (trackDef.id === 'city') {
    scene.add(new THREE.HemisphereLight(0x1a1a3e, 0x0a0a1a, 0.4));
  } else {
    scene.add(new THREE.HemisphereLight(0xffffff, trackDef.theme.ground, 0.5));
  }

  // Player car
  playerCar = new Car(CAR_DEFS[selectedCarIdx], true);
  const startPos = track.getPositionAt(0);
  const startTan = track.getTangentAt(0);
  const startRot = Math.atan2(startTan.x, startTan.z);
  const startRight = track.getRightAt(0);
  playerCar.setPosition(startPos.clone().add(startRight.clone().multiplyScalar(2)), startRot);
  scene.add(playerCar.group);

  // AI cars
  const aiDefs = CAR_DEFS.filter((_, i) => i !== selectedCarIdx);
  const extraDef = CAR_DEFS[Math.floor(Math.random() * CAR_DEFS.length)];
  const allAIDefs = [...aiDefs, extraDef];

  allAIDefs.forEach((def, i) => {
    const aiCar = new Car({ ...def, color: adjustColor(def.color, i) }, false);
    const laneOffset = (i % 2 === 0) ? -3 : 3;
    const behindDist = 0.995 - i * 0.008;
    const aiStartPos = track.getPositionAt(behindDist);
    const aiRight = track.getRightAt(behindDist);
    aiCar.setPosition(
      aiStartPos.add(aiRight.clone().multiplyScalar(laneOffset)),
      Math.atan2(track.getTangentAt(behindDist).x, track.getTangentAt(behindDist).z)
    );
    aiCar.trackT = behindDist;
    scene.add(aiCar.group);
    aiCars.push(aiCar);
    const diff = AI_DIFFICULTY[gameSettings.difficulty] || AI_DIFFICULTY.normal;
    const skill = diff.skillRange[0] + Math.random() * (diff.skillRange[1] - diff.skillRange[0]);
    const ai = new AIDriver(aiCar, track, skill);
    ai.rubberBandStrength = diff.rubberBand;
    aiDrivers.push(ai);
  });

  allCars = [playerCar, ...aiCars];

  // Reset state
  raceOver = false;
  playerCar.lap = 0;
  playerCar.raceTime = 0;
  playerCar.finished = false;
  playerCar.lapTimes = [];
  playerCar.speed = 0;

  // Enable shadows on cars and road
  allCars.forEach(car => {
    car.group.traverse(child => { if (child.isMesh) child.castShadow = true; });
  });
  if (track.roadMesh) track.roadMesh.receiveShadow = true;

  // Update dir light to follow player
  dirLight.target = playerCar.group;

  // Headlights (city night)
  headlightSpots = [];
  if (trackDef.id === 'city') {
    for (const xOff of [-0.55, 0.55]) {
      const spot = new THREE.SpotLight(0xffffcc, 3, 35, Math.PI / 6, 0.5, 1.5);
      spot.position.set(xOff, 0.5, BODY_L / 2 + 0.2);
      spot.target.position.set(xOff, -0.5, BODY_L / 2 + 10);
      playerCar.group.add(spot);
      playerCar.group.add(spot.target);
      headlightSpots.push(spot);
    }
  }

  // Particles
  initSpeedLines();
  initTireSmoke();
  initSparks();
  initSkidMarks();
  initExhaust();
  initDust();
  shakeIntensity = 0;
  prevPlayerLap = 0;
  prevPlayerPos = 1;
  stopConfetti();
  lastLitCount = 0;
  finishCamActive = false;

  // AI name tags
  aiNameSprites.forEach(s => scene.remove(s));
  aiNameSprites = [];
  aiCars.forEach((car, idx) => {
    const canvas = document.createElement('canvas');
    canvas.width = 160; canvas.height = 40;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, 160, 40);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 14px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(car.def.name, 80, 16);
    // Show personality tag
    const personality = aiDrivers[idx] ? aiDrivers[idx].personality : null;
    if (personality) {
      ctx.fillStyle = '#ffcc44';
      ctx.font = '11px Arial';
      ctx.fillText(personality.nameTag, 80, 32);
    }
    const tex = new THREE.CanvasTexture(canvas);
    const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(2.8, 0.7, 1);
    sprite.userData.car = car;
    scene.add(sprite);
    aiNameSprites.push(sprite);
  });

  // Collect neon sign meshes for flickering (city only)
  neonMeshes = [];
  if (TRACK_DEFS[selectedTrackIdx].id === 'city') {
    track.group.traverse(child => {
      if (child.isMesh && child.material && child.material.emissiveIntensity >= 1.4 &&
          child.material.emissiveMap) {
        neonMeshes.push({ mesh: child, baseIntensity: child.material.emissiveIntensity, phase: Math.random() * 100 });
      }
    });
  }

  // HUD
  const best = records.getBest(trackDef.id);
  $('hud-best').textContent = records.formatTime(best);
  $('hud-total-laps').textContent = trackDef.laps;

  // Rain
  initRain();
  initHaze();
  initTailTrails();
  initTrackAnimations();
  nitroActive = false;
  nitroCooldown = 0;
  nitroCharges = 3;
  wrongWayActive = false;
  bestLapTime = Infinity;
  offRoadShake = 0;
  lastLapTime = 0;
  speedoNeedle = 0;
  vignetteOpacity = 0;
  smokeIdx = 0;
  exhaustIdx = 0;
  dustIdx = 0;
  sparkIdx = 0;
  trailIdx = 0;
  $('wrong-way').classList.add('hidden');
  $('hit-vignette').style.opacity = 0;

  // Skip intro sweep, go straight to countdown
  state = 'countdown';
  countdownTimer = 3.5;
  lastLitCount = 0;
  // Reset F1 lights to off state
  document.querySelectorAll('.f1-light').forEach(l => { l.classList.remove('on'); l.classList.remove('go'); });
  $('countdown-go').classList.add('hidden');
  // showScreen first (it hides all overlays), then showOverlay to re-show countdown
  showScreen(null);
  showOverlay('countdown');
  hud.classList.remove('hidden');
  input.disable();
  smoothCamPos = null;
  smoothFov = BASE_FOV;
  initWeatherSystem();
  clock.start();
}

// ── Car-to-Car Collision ──
function projectOBB(corners, axis) {
  let min = Infinity, max = -Infinity;
  for (const c of corners) {
    const d = c.x * axis.x + c.z * axis.z;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return { min, max };
}

function obbOverlap(cornersA, cornersB) {
  const axes = [];
  for (const corners of [cornersA, cornersB]) {
    for (let i = 0; i < 2; i++) {
      const edge = new THREE.Vector3().subVectors(corners[i + 1], corners[i]);
      axes.push(new THREE.Vector3(-edge.z, 0, edge.x).normalize());
    }
  }
  let minOverlap = Infinity, minAxis = null;
  for (const axis of axes) {
    const pA = projectOBB(cornersA, axis);
    const pB = projectOBB(cornersB, axis);
    const overlap = Math.min(pA.max - pB.min, pB.max - pA.min);
    if (overlap <= 0) return null;
    if (overlap < minOverlap) { minOverlap = overlap; minAxis = axis; }
  }
  return { depth: minOverlap, axis: minAxis };
}

function resolveCarCollisions(cars) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      const dx = a.position.x - b.position.x;
      const dz = a.position.z - b.position.z;
      if (dx * dx + dz * dz > (COLLISION_RADIUS * 2) ** 2) continue;

      const cornersA = a.getOBBCorners();
      const cornersB = b.getOBBCorners();
      const result = obbOverlap(cornersA, cornersB);
      if (!result) continue;

      const centerDiff = new THREE.Vector3().subVectors(b.position, a.position);
      if (centerDiff.dot(result.axis) < 0) result.axis.negate();

      const pushDist = result.depth * 0.55;
      a.position.add(result.axis.clone().multiplyScalar(-pushDist));
      b.position.add(result.axis.clone().multiplyScalar(pushDist));
      a.group.position.copy(a.position);
      b.group.position.copy(b.position);

      const forwardA = new THREE.Vector3(Math.sin(a.rotation), 0, Math.cos(a.rotation));
      const forwardB = new THREE.Vector3(Math.sin(b.rotation), 0, Math.cos(b.rotation));
      const dotA = forwardA.dot(result.axis);
      const dotB = forwardB.dot(result.axis);
      const impactForce = Math.abs(a.speed - b.speed) * 0.4;
      a.speed -= impactForce * dotA;
      b.speed += impactForce * dotB;

      const sideHitA = Math.abs(new THREE.Vector3(-forwardA.z, 0, forwardA.x).dot(result.axis));
      const sideHitB = Math.abs(new THREE.Vector3(-forwardB.z, 0, forwardB.x).dot(result.axis));
      a.rotation += sideHitA * Math.sign(dotA) * 0.05;
      b.rotation -= sideHitB * Math.sign(dotB) * 0.05;

      // Emit sparks at collision point
      const midPoint = a.position.clone().add(b.position).multiplyScalar(0.5);
      emitSparks(midPoint, 6);

      // Apply damage based on impact speed, scaled by car durability
      const impactBase = Math.min(25, Math.abs(a.speed - b.speed) * 1.5);
      const durabilityA = a.def.id === 'super' ? 0.7 : a.def.id === 'light' ? 1.3 : 1.0;
      const durabilityB = b.def.id === 'super' ? 0.7 : b.def.id === 'light' ? 1.3 : 1.0;
      a.applyDamage(impactBase * durabilityA);
      b.applyDamage(impactBase * durabilityB);

      // Screen shake if player involved
      if (a.isPlayer || b.isPlayer) {
        const hitForce = Math.min(0.8, Math.abs(a.speed - b.speed) * 0.04);
        triggerShake(hitForce);
        triggerHitFlash();
        triggerHitVignette(hitForce);
        playCollisionSound();
      }
    }
  }
}

function adjustColor(color, index) {
  const c = new THREE.Color(color);
  c.offsetHSL(0.05 * (index + 1), -0.1, -0.05);
  return c.getHex();
}

// ── Game Loop ──
let frameCount = 0;
function gameLoop() {
  requestAnimationFrame(gameLoop);
  frameCount++;
  const dt = Math.min(clock.getDelta(), 0.05);

  switch (state) {
    case 'start':
    case 'track-select':
    case 'settings':
      updateMenuPreview(dt);
      break;
    case 'car-select':
      updateMenuPreview(dt);
      renderCarPreview(dt);
      break;
    case 'intro':
      updateIntroSweep(dt);
      break;
    case 'countdown':
      updateCountdown(dt);
      break;
    case 'racing':
      updateRacing(dt);
      break;
    case 'paused':
    case 'result':
      break;
  }

  // Render with post-processing
  if (scene.children.length > 0) {
    if (state === 'countdown' || state === 'racing') {
      updateCamera(dt);
    }
    composer.render();
  }
}

// ── Intro Camera Sweep ──
function updateIntroSweep(dt) {
  if (!track) return;
  introSweepT += dt * 0.12;
  const t = Math.min(introSweepT, 0.3);
  const p = track.curve.getPointAt(t % 1);
  const lookT = (t + 0.05) % 1;
  const lookP = track.curve.getPointAt(lookT);
  camera.position.set(p.x, 8 + Math.sin(introSweepT * 3) * 2, p.z);
  camera.lookAt(lookP.x, 1, lookP.z);
  camera.fov = 60;
  camera.updateProjectionMatrix();

  if (introSweepT > 2.5) {
    // Transition to countdown
    state = 'countdown';
    countdownTimer = 3.5;
    lastLitCount = 0;
    showOverlay('countdown');
    hud.classList.remove('hidden');
  }
}

let lastLitCount = 0;
function updateCountdown(dt) {
  countdownTimer -= dt;
  const lights = document.querySelectorAll('.f1-light');
  const goEl = $('countdown-go');

  if (countdownTimer > 0.5) {
    // Light up sequentially: 5 lights over ~2.5s (0.5s each)
    const elapsed = 3.5 - countdownTimer; // 0..3.0
    const litCount = Math.min(5, Math.floor(elapsed / 0.5));
    if (litCount !== lastLitCount) {
      lastLitCount = litCount;
      playCountdownBeep();
      lights.forEach((l, i) => {
        l.classList.toggle('on', i < litCount);
        l.classList.remove('go');
      });
    }
    goEl.classList.add('hidden');
  } else if (countdownTimer > 0) {
    // All off → GO!
    lights.forEach(l => { l.classList.remove('on'); l.classList.add('go'); });
    goEl.classList.remove('hidden');
    playGoSound();
  } else {
    hideOverlays();
    state = 'racing';
    input.enable();
    initSound();
    stopMenuBGM();
    startBGM();
    startDrums();
    startAmbientSound(TRACK_DEFS[selectedTrackIdx].id);
    applyCarEngineProfile(CAR_DEFS[selectedCarIdx]);
    showControlHints();
    lastLitCount = 0;
  }
}

function updateRacing(dt) {
  if (input.isPausePressed()) {
    state = 'paused';
    showOverlay('pause');
    input.keys['Escape'] = false;
    clock.stop();
    return;
  }

  // Player
  const wasBoosting = playerCar.driftBoostActive;
  playerCar.update(dt, input.getInput(), track);
  if (playerCar.driftBoostActive && !wasBoosting) playDriftBoostSound();
  if (input.touch.nitro) { input.touch.nitro = false; activateNitro(); }

  // AI
  // AI update with rubber-banding
  const totalLaps = TRACK_DEFS[selectedTrackIdx].laps;
  const playerProg = playerCar.getProgress(totalLaps);
  for (const ai of aiDrivers) {
    const aiProg = ai.car.getProgress(totalLaps);
    ai.updateRubberBand(playerProg, aiProg, totalLaps);
    ai.update(dt, playerCar);
  }

  // Collisions
  resolveCarCollisions(allCars);

  // Particles & effects
  updateSparks(dt);
  updateSkidMarks(dt);
  updateShake(dt);
  updateRain(dt);
  updateHaze(dt);
  updateNitro(dt);
  updateWrongWay();
  updateHitVignette(dt);
  updateTailTrails(dt);
  updateSound(dt);
  updateDoppler();
  updateTrackAnimations(dt);
  updateWeatherSystem(dt);

  // Off-road camera vibration
  if (playerCar && track && !track.isOnRoad(playerCar.position) && playerCar.getSpeedKmh() > 10) {
    offRoadShake = 0.15;
  } else {
    offRoadShake *= 0.9;
  }

  // Film grain disabled for performance (was city night only)
  if (grainPass) {
    grainPass.enabled = false;
  }

  // Animate trackside flags (every 3rd frame)
  if (track && track.flags && rearMirrorFrame % 3 === 1) {
    const time = performance.now() * 0.003;
    for (const flag of track.flags) {
      const base = flag.userData.basePositions;
      const pos = flag.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const bx = base[i * 3];
        pos.array[i * 3] = bx + Math.sin(time + flag.userData.phase + bx * 3) * 0.08 * (bx + 0.6);
      }
      pos.needsUpdate = true;
    }
  }

  // Water animation with vertex waves (every 2nd frame)
  if (track && track.waterMesh && rearMirrorFrame % 2 === 0) {
    if (track.waterMesh.material.map) {
      track.waterMesh.material.map.offset.x += dt * 0.02;
      track.waterMesh.material.map.offset.y += dt * 0.01;
    }
    const wPos = track.waterMesh.geometry.attributes.position;
    if (!track.waterMesh.userData.baseY) {
      track.waterMesh.userData.baseY = new Float32Array(wPos.count);
      for (let i = 0; i < wPos.count; i++) track.waterMesh.userData.baseY[i] = wPos.getY(i);
    }
    const wTime = performance.now() * 0.001;
    for (let i = 0; i < wPos.count; i++) {
      const x = wPos.getX(i), base = track.waterMesh.userData.baseY[i];
      wPos.setY(i, base + Math.sin(wTime * 1.5 + x * 0.3) * 0.3 + Math.sin(wTime * 2.3 + x * 0.7) * 0.15);
    }
    wPos.needsUpdate = true;
  }

  // Dynamic weather is now handled by updateWeatherSystem(dt) above

  // Shadow light follows player
  if (cachedDirLight && playerCar) {
    cachedDirLight.position.set(playerCar.position.x + 30, 60, playerCar.position.z + 20);
  }

  // Post-processing based on speed
  const speedRatio = Math.min(1, playerCar.getSpeedKmh() / (playerCar.def.topSpeed * 0.9));
  if (chromaticPass) {
    chromaticPass.uniforms.amount.value = speedRatio > 0.7 ? (speedRatio - 0.7) * 3.3 : 0;
  }
  if (radialBlurPass) {
    radialBlurPass.uniforms.strength.value = speedRatio > 0.6 ? (speedRatio - 0.6) * 0.8 : 0;
  }

  // AI name tags follow cars
  for (const sprite of aiNameSprites) {
    const car = sprite.userData.car;
    sprite.position.set(car.position.x, 2.5, car.position.z);
  }

  // Neon flicker (city) - throttled: update only every 4th frame
  if (neonMeshes.length > 0 && (frameCount & 3) === 0) {
    const time = performance.now() * 0.001;
    for (const n of neonMeshes) {
      const flicker = Math.sin(time * 3 + n.phase) * 0.3 + Math.sin(time * 7.3 + n.phase * 2) * 0.2;
      n.mesh.material.emissiveIntensity = n.baseIntensity + flicker;
    }
  }

  // Lap notification
  if (playerCar.lap > prevPlayerLap && playerCar.lap > 0) {
    const totalLaps = TRACK_DEFS[selectedTrackIdx].laps;
    // Lap split time
    const lapTimes = playerCar.lapTimes;
    if (lapTimes.length >= 2) {
      const thisLap = lapTimes[lapTimes.length - 1] - lapTimes[lapTimes.length - 2];
      showLapSplit(thisLap);
    } else if (lapTimes.length === 1) {
      showLapSplit(lapTimes[0]);
    }
    playLapSound();
    if (playerCar.lap < totalLaps) {
      showLapNotify(`LAP ${playerCar.lap + 1}`);
    } else {
      showLapNotify('FINAL LAP!');
    }
    prevPlayerLap = playerCar.lap;
  }

  // HUD
  updateHUD();
  updateSpeedometer();
  updateGearRPM();
  updateMinimap();
  updateConfetti();
  // Rear mirror (every other frame for performance)
  if (rearMirrorFrame++ % 3 === 0) updateRearMirror();

  // Finish check
  if (playerCar.lap >= totalLaps && !playerCar.finished) {
    playerCar.finished = true;
    playerCar.finishTime = playerCar.raceTime;
  }
  for (const ai of aiCars) {
    if (ai.lap >= totalLaps && !ai.finished) {
      ai.finished = true;
      ai.finishTime = ai.raceTime;
    }
  }
  if (playerCar.finished && !raceOver) {
    raceOver = true;
    finishCamActive = true;
    finishCamAngle = 0;
    finishCamTimer = 0;
    showLapNotify('FINISH!');
    setTimeout(() => { finishCamActive = false; showResults(); }, 3000);
  }
}

function updateHUD() {
  $('hud-speed').textContent = Math.round(playerCar.getSpeedKmh());
  const totalLaps = TRACK_DEFS[selectedTrackIdx].laps;
  $('hud-lap').textContent = Math.min(playerCar.lap + 1, totalLaps);
  $('hud-time').textContent = records.formatTime(playerCar.raceTime);

  const sorted = [...allCars].sort((a, b) => b.getProgress(totalLaps) - a.getProgress(totalLaps));
  const pos = sorted.indexOf(playerCar) + 1;
  $('hud-position').textContent = pos;
  const suffixes = ['st', 'nd', 'rd', 'th'];
  $('hud-position').nextElementSibling.textContent = suffixes[Math.min(pos - 1, 3)];
  checkPositionChange(pos);

  // Drift boost charge bar
  const driftBar = $('drift-bar');
  const driftLabel = $('drift-label');
  if (driftBar) {
    const charge = playerCar.driftBoostCharge || 0;
    const boosting = playerCar.driftBoostActive;
    driftBar.style.width = (boosting ? 100 : charge * 100) + '%';
    driftBar.style.background = boosting ? '#ff6b35' : charge > 0.6 ? '#4ecdc4' : charge > 0.3 ? '#f7c948' : '#888';
    if (driftLabel) driftLabel.textContent = boosting ? 'BOOST!' : playerCar.isDrifting ? 'DRIFT!' : 'DRIFT';
  }

  // Damage bar
  const dmgBar = $('damage-bar');
  if (dmgBar) {
    const dmg = playerCar.damage || 0;
    dmgBar.style.width = dmg + '%';
    dmgBar.style.background = dmg > 75 ? '#ff2222' : dmg > 50 ? '#ff6b35' : dmg > 25 ? '#f7c948' : '#4ecdc4';
  }

  // Nitro charges
  const nitroEl = $('hud-nitro');
  if (nitroEl) {
    let nitroText = '';
    for (let i = 0; i < 3; i++) nitroText += i < nitroCharges ? '●' : '○';
    if (nitroActive) nitroText = 'BOOST!';
    else if (nitroCooldown > 0) nitroText += ` ${Math.ceil(nitroCooldown)}s`;
    nitroEl.textContent = nitroText;
    nitroEl.style.color = nitroActive ? '#ff6b35' : nitroCooldown > 0 ? '#888' : '#4ecdc4';
  }
}

// ── Speedometer Gauge ──
function updateSpeedometer() {
  if (!playerCar) return;
  const canvas = $('speedometer');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2, cy = h - 5;
  const radius = 68;
  const startAngle = Math.PI * 1.15;
  const endAngle = Math.PI * -0.15;
  const speed = playerCar.getSpeedKmh();
  const maxSpeed = playerCar.def.topSpeed;
  const targetRatio = Math.min(1, speed / maxSpeed);
  // Spring bounce for needle
  const diff = targetRatio - speedoNeedle;
  speedoNeedle += diff * 0.15 + (diff > 0 ? 0.003 : -0.002);
  speedoNeedle = Math.max(0, Math.min(1.0, speedoNeedle));
  const ratio = speedoNeedle;

  // Background arc
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, endAngle, true);
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.stroke();

  // Speed arc
  const speedAngle = startAngle + (endAngle - startAngle) * ratio;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, speedAngle, true);
  ctx.lineWidth = 6;
  const grad = ctx.createLinearGradient(0, h, w, 0);
  grad.addColorStop(0, '#4ecdc4');
  grad.addColorStop(0.6, '#f7c948');
  grad.addColorStop(1, '#ff6b35');
  ctx.strokeStyle = grad;
  ctx.stroke();

  // Tick marks
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 10; i++) {
    const a = startAngle + (endAngle - startAngle) * (i / 10);
    const cos = Math.cos(a), sin = Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(cx + cos * (radius - 8), cy + sin * (radius - 8));
    ctx.lineTo(cx + cos * (radius + 2), cy + sin * (radius + 2));
    ctx.stroke();
  }

  // Needle
  const needleAngle = startAngle + (endAngle - startAngle) * ratio;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(needleAngle) * (radius - 12), cy + Math.sin(needleAngle) * (radius - 12));
  ctx.lineWidth = 2;
  ctx.strokeStyle = ratio > 0.8 ? '#ff6b35' : '#fff';
  ctx.stroke();

  // Center dot
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
}

// ── Minimap ──
function updateMinimap() {
  if (!track || !allCars.length) return;
  const canvas = $('minimap');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Calculate bounds
  const pts = track.def.points;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of pts) {
    if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1];
  }
  const pad = 30;
  minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
  const rangeX = maxX - minX, rangeZ = maxZ - minZ;
  const scale = Math.min((w - 10) / rangeX, (h - 10) / rangeZ);
  const offX = (w - rangeX * scale) / 2, offY = (h - rangeZ * scale) / 2;
  const toScreen = (x, z) => [offX + (x - minX) * scale, offY + (z - minZ) * scale];

  // Draw track line
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i <= 100; i++) {
    const t = i / 100;
    const p = track.curve.getPointAt(t);
    const [sx, sy] = toScreen(p.x, p.z);
    if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.stroke();

  // Draw AI cars
  for (const car of aiCars) {
    const [sx, sy] = toScreen(car.position.x, car.position.z);
    ctx.fillStyle = '#888';
    ctx.beginPath();
    ctx.arc(sx, sy, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Draw player as directional triangle
  const [px, py] = toScreen(playerCar.position.x, playerCar.position.z);
  const rot = playerCar.rotation;
  const sz = 6;
  ctx.fillStyle = '#ff6b35';
  ctx.beginPath();
  ctx.moveTo(px + Math.sin(rot) * sz, py + Math.cos(rot) * sz);
  ctx.lineTo(px + Math.sin(rot + 2.4) * sz * 0.6, py + Math.cos(rot + 2.4) * sz * 0.6);
  ctx.lineTo(px + Math.sin(rot - 2.4) * sz * 0.6, py + Math.cos(rot - 2.4) * sz * 0.6);
  ctx.closePath();
  ctx.fill();
}

// ── Camera ──
const BASE_FOV = 65;
const MAX_FOV = 88;
const CAM_HEIGHT = 4.5;
const CAM_DIST = -8.5;
const LOOK_AHEAD = 6;
let smoothCamPos = null;
let smoothFov = BASE_FOV;

function updateCamera(dt) {
  if (!playerCar) return;

  // Finish camera: orbit around car
  if (finishCamActive) {
    finishCamAngle += dt * 1.2;
    finishCamTimer += dt;
    const orbitR = 8;
    const orbitH = 3 + Math.sin(finishCamTimer * 0.5) * 1;
    camera.position.set(
      playerCar.position.x + Math.cos(finishCamAngle) * orbitR,
      orbitH,
      playerCar.position.z + Math.sin(finishCamAngle) * orbitR
    );
    camera.lookAt(playerCar.position.x, 1, playerCar.position.z);
    camera.fov = 50;
    camera.updateProjectionMatrix();
    return;
  }

  const carForward = new THREE.Vector3(Math.sin(playerCar.rotation), 0, Math.cos(playerCar.rotation));
  const speedRatio = Math.min(1, playerCar.getSpeedKmh() / (playerCar.def.topSpeed * 0.9));

  const dynDist = CAM_DIST - speedRatio * 2.5;
  const dynHeight = CAM_HEIGHT + speedRatio * 0.8;

  const targetPos = playerCar.position.clone()
    .add(carForward.clone().multiplyScalar(dynDist))
    .add(new THREE.Vector3(0, dynHeight, 0));

  if (!smoothCamPos) smoothCamPos = targetPos.clone();
  smoothCamPos.lerp(targetPos, Math.min(1, 6 * dt));
  // Add off-road vibration to shake
  const totalShake = shakeOffset.clone();
  if (offRoadShake > 0.01) {
    totalShake.x += (Math.random() - 0.5) * offRoadShake;
    totalShake.y += (Math.random() - 0.5) * offRoadShake * 0.7;
  }
  camera.position.copy(smoothCamPos).add(totalShake);

  const lookAt = playerCar.position.clone()
    .add(carForward.clone().multiplyScalar(LOOK_AHEAD + speedRatio * 3))
    .add(new THREE.Vector3(0, 1, 0));
  camera.lookAt(lookAt.add(shakeOffset.clone().multiplyScalar(0.5)));

  const targetFov = BASE_FOV + (MAX_FOV - BASE_FOV) * speedRatio;
  smoothFov += (targetFov - smoothFov) * Math.min(1, 4 * dt);
  camera.fov = smoothFov;
  camera.updateProjectionMatrix();
}

// ── Results ──
function showResults() {
  state = 'result';
  input.disable();

  const totalLaps = TRACK_DEFS[selectedTrackIdx].laps;
  const sorted = [...allCars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.getProgress(totalLaps) - a.getProgress(totalLaps);
  });

  const playerPos = sorted.indexOf(playerCar) + 1;
  const suffix = ['st', 'nd', 'rd', 'th'][Math.min(playerPos - 1, 3)];

  $('result-position').textContent = `${playerPos}${suffix}`;
  $('result-time').textContent = records.formatTime(playerCar.finishTime || playerCar.raceTime);

  const trackId = TRACK_DEFS[selectedTrackIdx].id;
  const finishTime = playerCar.finishTime || playerCar.raceTime;
  const isNewBest = records.trySetBest(trackId, finishTime);
  $('result-best').textContent = isNewBest ? 'NEW BEST RECORD!' : `BEST: ${records.formatTime(records.getBest(trackId))}`;

  const standingsEl = $('result-standings');
  standingsEl.innerHTML = sorted.map((car, i) => {
    const name = car.isPlayer ? 'YOU' : car.def.name;
    const time = car.finished ? records.formatTime(car.finishTime) : 'DNF';
    const cls = car.isPlayer ? ' class="player-row"' : '';
    return `<div${cls}>${i + 1}. ${name} - ${time}</div>`;
  }).join('');

  // Show per-lap times for player
  if (playerCar.lapTimes.length > 1) {
    let lapHtml = '<div style="margin-top:0.8rem;font-size:0.8rem;color:#aaa">';
    for (let i = 0; i < playerCar.lapTimes.length; i++) {
      const lt = i === 0 ? playerCar.lapTimes[0] : playerCar.lapTimes[i] - playerCar.lapTimes[i - 1];
      const isBest = lt === Math.min(...playerCar.lapTimes.map((t, j) => j === 0 ? t : playerCar.lapTimes[j] - playerCar.lapTimes[j - 1]));
      lapHtml += `<div style="${isBest ? 'color:#4ecdc4;font-weight:700' : ''}">Lap ${i + 1}: ${records.formatTime(lt)}</div>`;
    }
    lapHtml += '</div>';
    standingsEl.innerHTML += lapHtml;
  }

  $('result-title').textContent = playerPos === 1 ? 'YOU WIN!' : 'RACE COMPLETE';
  stopBGM(); stopDrums(); stopAmbientSound();
  if (playerPos === 1) { startConfetti(); playVictoryFanfare(); }

  showScreen('result');
  hud.classList.add('hidden');
}

// ── Button Handlers ──
function setupButtons() {
  $('btn-start').onclick = () => {
    if (!audioCtx) { initSound(); startMenuBGM(); }
    playUIClick();
    state = 'car-select';
    buildCarSelect();
    showScreen('carSelect');
  };
  $('btn-settings').onclick = () => {
    state = 'settings';
    showScreen('settings');
  };
  $('btn-settings-back').onclick = () => {
    state = 'start';
    showScreen('start');
  };
  // Settings option buttons
  document.querySelectorAll('.setting-opt').forEach(btn => {
    btn.onclick = () => {
      const setting = btn.dataset.setting;
      const val = btn.dataset.val;
      gameSettings[setting] = val;
      btn.parentElement.querySelectorAll('.setting-opt').forEach(b => {
        b.classList.remove('selected');
        b.className = b.className.replace('btn-primary', 'btn-secondary');
      });
      btn.classList.add('selected');
      btn.className = btn.className.replace('btn-secondary', 'btn-primary');
    };
  });
  $('btn-car-next').onclick = () => {
    state = 'track-select';
    buildTrackSelect();
    showScreen('trackSelect');
  };
  $('btn-car-back').onclick = () => {
    state = 'start';
    showScreen('start');
  };
  $('btn-track-next').onclick = () => showLoading(() => startRace());
  $('btn-track-back').onclick = () => {
    state = 'car-select';
    buildCarSelect();
    showScreen('carSelect');
  };
  $('btn-resume').onclick = () => {
    state = 'racing';
    hideOverlays();
    clock.start();
  };
  $('btn-quit').onclick = () => {
    stopBGM(); stopDrums(); stopAmbientSound();
    state = 'start';
    hideOverlays();
    input.disable();
    initMenuPreview();
    showScreen('start');
  };
  $('btn-restart').onclick = () => { stopConfetti(); showLoading(() => startRace()); };
  $('btn-result-menu').onclick = () => {
    stopConfetti();
    state = 'start';
    initMenuPreview();
    showScreen('start');
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && state === 'paused') {
      state = 'racing';
      hideOverlays();
      clock.start();
    }
    if (e.code === 'ShiftLeft' && state === 'racing') {
      activateNitro();
    }
  });
}

// ── Boot ──
function init() {
  initRenderer();
  setupButtons();
  showScreen('start');
  initMenuPreview();
  clock.start();
  gameLoop();
}

init();
