import * as THREE from 'three';

export const TRACK_DEFS = [
  {
    id: 'city',
    name: 'CITY NIGHT',
    nameKo: '도심 야간 서킷',
    difficulty: 2,
    laps: 3,
    description: '네온 불빛이 비추는 도심 야간 코스',
    theme: {
      sky: 0x0a0a1a,
      skyTop: '#0a0a2e',
      skyBottom: '#1a1a3a',
      ground: 0x1a1a2e,
      road: 0x333344,
      curb: 0xff6b35,
      ambient: 0x334,
      fog: 0x0a0a1a,
      fogNear: 40,
      fogFar: 180,
      accent: 0xff6b35,
      barrierColor1: '#ff6b35',
      barrierColor2: '#222233',
    },
    points: [
      // 기술적인 시가지 서킷 — 직각 코너 + 짧은 직선 (모나코 스타일)
      [0, 0], [70, 0], [70, -50],                   // 첫 직선 → 90° 우회전
      [100, -50], [100, -110],                       // 짧은 직선 → 90° 우회전
      [60, -130], [20, -130],                        // 시케인 구간
      [0, -110], [-30, -80],                         // S자 구간
      [-60, -80], [-60, -40],                        // 90° 좌회전
      [-40, -10], [-20, 10],                         // 마지막 코너 → 홈스트레이트 복귀
    ],
  },
  {
    id: 'coastal',
    name: 'COASTAL',
    nameKo: '해안 고속도로',
    difficulty: 1,
    laps: 3,
    description: '탁 트인 해안선을 따라 달리는 고속 코스',
    theme: {
      sky: 0x87ceeb,
      skyTop: '#4a90d9',
      skyBottom: '#c8e6ff',
      ground: 0x2d8a4e,
      road: 0x555555,
      curb: 0xf7c948,
      ambient: 0x8ac,
      fog: 0xaaddee,
      fogNear: 60,
      fogFar: 250,
      accent: 0x4ecdc4,
      barrierColor1: '#dddddd',
      barrierColor2: '#888888',
    },
    points: [
      // 고속 해안 서킷 — 긴 직선 + 넓은 스위핑 커브 (스파 스타일)
      [0, 0], [120, 5], [200, -20],                 // 긴 홈스트레이트 + 완만한 우커브
      [240, -80], [220, -140],                       // 넓은 고속 우회전
      [160, -170], [80, -200],                       // 대각선 장직선
      [20, -230], [-40, -210],                       // 헤어핀
      [-60, -160], [-30, -110],                      // 오르막 직선
      [-70, -60], [-80, -10],                        // 연속 커브
      [-50, 20], [-20, 15],                          // 마지막 좌회전 → 홈스트레이트
    ],
  },
  {
    id: 'desert',
    name: 'DESERT CANYON',
    nameKo: '사막 캐니언',
    difficulty: 3,
    laps: 3,
    description: '험준한 협곡 사이를 누비는 고난도 코스',
    theme: {
      sky: 0xe8a848,
      skyTop: '#d4622a',
      skyBottom: '#f0c878',
      ground: 0xc2956a,
      road: 0x8b7355,
      curb: 0xe84500,
      ambient: 0x985,
      fog: 0xd4a060,
      fogNear: 50,
      fogFar: 200,
      accent: 0xe84500,
      barrierColor1: '#e84500',
      barrierColor2: '#f0d8a0',
    },
    points: [
      // 사막 캐니언 — 8자형 교차 코스 + 극단적 헤어핀 (뉘르부르크링 스타일)
      [0, 0], [50, -10], [90, -40],                 // 출발 직선
      [110, -90], [80, -130],                        // 급격한 하강 커브
      [30, -140], [-20, -120],                       // 헤어핀 1
      [-50, -80], [-30, -40],                        // 되돌아오는 대각선 (교차 구간)
      [-60, 10], [-100, 30],                         // 반대편 뻗어나감
      [-120, -10], [-100, -60],                      // 헤어핀 2
      [-70, -50], [-40, -20],                        // 좁은 연속 S커브
      [-20, 10],                                     // 홈스트레이트 복귀
    ],
  },
];

const ROAD_WIDTH = 14;
const ROAD_SEGMENTS = 200;
const CURB_WIDTH = 1.5;

export class Track {
  constructor(def) {
    this.def = def;
    this.group = new THREE.Group();
    this.curve = null;
    this.roadMesh = null;
    this.waterMesh = null; // for animation
    this.barriers = [];
    this.checkpoints = [];
    this._build();
  }

  _build() {
    const pts3d = this.def.points.map(p => new THREE.Vector3(p[0], 0, p[1]));
    this.curve = new THREE.CatmullRomCurve3(pts3d, true, 'catmullrom', 0.5);
    this.totalLength = this.curve.getLength();

    this._buildSkyDome();
    this._buildDistantBackground();
    this._buildCelestialBody();
    this._buildRoad();
    this._buildCurbs();
    this._buildBarriers();
    this._buildGround();
    this._buildScenery();
    this._buildCheckpoints();
  }

  _buildSkyDome() {
    const { skyTop, skyBottom } = this.def.theme;
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, skyTop);
    grad.addColorStop(0.5, skyBottom);
    grad.addColorStop(1, skyTop);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 512);

    // Stars for city night
    if (this.def.id === 'city') {
      ctx.fillStyle = '#fff';
      for (let i = 0; i < 60; i++) {
        const x = Math.random() * 16;
        const y = Math.random() * 200;
        const s = Math.random() * 1.5 + 0.5;
        ctx.globalAlpha = Math.random() * 0.6 + 0.4;
        ctx.fillRect(x, y, s, s);
      }
      ctx.globalAlpha = 1;
    }

    // Clouds for coastal
    if (this.def.id === 'coastal') {
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      for (let i = 0; i < 8; i++) {
        const x = Math.random() * 16;
        const y = 80 + Math.random() * 100;
        ctx.beginPath();
        ctx.ellipse(x, y, 6 + Math.random() * 8, 2 + Math.random() * 3, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    const geom = new THREE.SphereGeometry(350, 16, 16);
    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, depthWrite: false });
    const dome = new THREE.Mesh(geom, mat);
    // Center on track
    const center = this._getTrackCenter();
    dome.position.set(center.x, 0, center.z);
    this.group.add(dome);
  }

  _buildDistantBackground() {
    const center = this._getTrackCenter();
    const isCity = this.def.id === 'city';
    const isCoastal = this.def.id === 'coastal';
    const isDesert = this.def.id === 'desert';
    const dist = 250;

    if (isCity) {
      // Distant skyline silhouette (reduced count: step 0.16 instead of 0.08)
      const mat = new THREE.MeshBasicMaterial({ color: 0x0c0c1e, fog: true });
      for (let a = 0; a < Math.PI * 2; a += 0.16) {
        const h = 10 + Math.random() * 35;
        const w = 6 + Math.random() * 14;
        const geom = new THREE.BoxGeometry(w, h, 3);
        const bldg = new THREE.Mesh(geom, mat);
        const r = dist + (Math.random() - 0.5) * 40;
        bldg.position.set(center.x + Math.cos(a) * r, h / 2, center.z + Math.sin(a) * r);
        bldg.rotation.y = a + Math.random() * 0.5;
        this.group.add(bldg);
      }
      // Distant window glow (reduced count: step 0.4 instead of 0.2)
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xffaa44, transparent: true, opacity: 0.15, fog: true,
      });
      for (let a = 0; a < Math.PI * 2; a += 0.4) {
        const h = 15 + Math.random() * 25;
        const geom = new THREE.PlaneGeometry(12, h);
        const glow = new THREE.Mesh(geom, glowMat);
        const r = dist - 5;
        glow.position.set(center.x + Math.cos(a) * r, h / 2, center.z + Math.sin(a) * r);
        glow.lookAt(center.x, h / 2, center.z);
        this.group.add(glow);
      }
    }

    if (isCoastal) {
      // Mountain range
      const mtMat = new THREE.MeshBasicMaterial({ color: 0x446655, fog: true });
      for (let a = Math.PI * 0.2; a < Math.PI * 1.3; a += 0.06) {
        const h = 20 + Math.random() * 50;
        const w = 15 + Math.random() * 25;
        const geom = new THREE.ConeGeometry(w / 2, h, 4);
        const mt = new THREE.Mesh(geom, mtMat);
        const r = dist + (Math.random() - 0.5) * 30;
        mt.position.set(center.x + Math.cos(a) * r, h * 0.35, center.z + Math.sin(a) * r);
        mt.rotation.y = Math.random();
        this.group.add(mt);
      }
      // Snow caps
      const snowMat = new THREE.MeshBasicMaterial({ color: 0xeeeeff, fog: true });
      for (let a = Math.PI * 0.3; a < Math.PI * 1.2; a += 0.15) {
        const h = 8;
        const geom = new THREE.ConeGeometry(5, h, 4);
        const snow = new THREE.Mesh(geom, snowMat);
        const r = dist;
        const baseH = 30 + Math.random() * 20;
        snow.position.set(center.x + Math.cos(a) * r, baseH, center.z + Math.sin(a) * r);
        this.group.add(snow);
      }
    }

    if (isDesert) {
      // Mesa / butte formations
      const mesaMat = new THREE.MeshStandardMaterial({
        color: 0x8b5a2b, roughness: 1, flatShading: true, fog: true,
      });
      for (let a = 0; a < Math.PI * 2; a += 0.25) {
        const h = 15 + Math.random() * 40;
        const w = 10 + Math.random() * 20;
        const geom = new THREE.CylinderGeometry(w * 0.7, w, h, 5, 1);
        const mesa = new THREE.Mesh(geom, mesaMat);
        const r = dist + (Math.random() - 0.5) * 50;
        mesa.position.set(center.x + Math.cos(a) * r, h / 2 - 2, center.z + Math.sin(a) * r);
        mesa.rotation.y = Math.random() * Math.PI;
        this.group.add(mesa);
      }
    }
  }

  _buildCelestialBody() {
    const center = this._getTrackCenter();
    const isCity = this.def.id === 'city';
    const isCoastal = this.def.id === 'coastal';

    if (isCity) {
      // Moon
      const moonGeom = new THREE.CircleGeometry(12, 32);
      const moonMat = new THREE.MeshBasicMaterial({
        color: 0xeeeedd, transparent: true, opacity: 0.8, depthWrite: false,
      });
      const moon = new THREE.Mesh(moonGeom, moonMat);
      moon.position.set(center.x + 200, 180, center.z - 100);
      moon.lookAt(center.x, 0, center.z);
      this.group.add(moon);
      // Moon glow
      const glowGeom = new THREE.CircleGeometry(20, 32);
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xccccaa, transparent: true, opacity: 0.15, depthWrite: false,
      });
      const glow = new THREE.Mesh(glowGeom, glowMat);
      glow.position.copy(moon.position);
      glow.lookAt(center.x, 0, center.z);
      this.group.add(glow);
    }

    if (isCoastal) {
      // Sun
      const sunGeom = new THREE.CircleGeometry(18, 32);
      const sunMat = new THREE.MeshBasicMaterial({
        color: 0xffffcc, transparent: true, opacity: 0.9, depthWrite: false,
      });
      const sun = new THREE.Mesh(sunGeom, sunMat);
      sun.position.set(center.x + 150, 150, center.z + 200);
      sun.lookAt(center.x, 0, center.z);
      this.group.add(sun);
      // Sun glow (lens flare effect)
      for (let r = 25; r <= 45; r += 10) {
        const fGeom = new THREE.CircleGeometry(r, 32);
        const fMat = new THREE.MeshBasicMaterial({
          color: 0xffeeaa, transparent: true, opacity: 0.06, depthWrite: false,
        });
        const flare = new THREE.Mesh(fGeom, fMat);
        flare.position.copy(sun.position);
        flare.lookAt(center.x, 0, center.z);
        this.group.add(flare);
      }
    }

    if (this.def.id === 'desert') {
      // Setting sun (low, large, orange)
      const sunGeom = new THREE.CircleGeometry(30, 32);
      const sunMat = new THREE.MeshBasicMaterial({
        color: 0xff6622, transparent: true, opacity: 0.7, depthWrite: false,
      });
      const sun = new THREE.Mesh(sunGeom, sunMat);
      sun.position.set(center.x - 200, 60, center.z + 250);
      sun.lookAt(center.x, 0, center.z);
      this.group.add(sun);
      // Orange glow ring
      const glowGeom = new THREE.RingGeometry(30, 55, 32);
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xff8833, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide,
      });
      const glow = new THREE.Mesh(glowGeom, glowMat);
      glow.position.copy(sun.position);
      glow.lookAt(center.x, 0, center.z);
      this.group.add(glow);
    }
  }

  _getTrackCenter() {
    const center = new THREE.Vector3();
    this.def.points.forEach(p => { center.x += p[0]; center.z += p[1]; });
    center.divideScalar(this.def.points.length);
    return center;
  }

  _buildRoad() {
    const { road } = this.def.theme;
    const geom = new THREE.BufferGeometry();
    const verts = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= ROAD_SEGMENTS; i++) {
      const t = i / ROAD_SEGMENTS;
      const p = this.curve.getPointAt(t);
      const tan = this.curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3(-tan.z, 0, tan.x);

      const left = p.clone().add(right.clone().multiplyScalar(-ROAD_WIDTH / 2));
      const rt = p.clone().add(right.clone().multiplyScalar(ROAD_WIDTH / 2));

      verts.push(left.x, 0.01, left.z, rt.x, 0.01, rt.z);
      uvs.push(0, t * 20, 1, t * 20);

      if (i < ROAD_SEGMENTS) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();

    // Detailed road texture with grain, lanes, markings
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const r = (road >> 16) & 0xff, g = (road >> 8) & 0xff, b = road & 0xff;

    // Base
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, 0, 256, 512);

    // Asphalt grain noise
    const imgData = ctx.getImageData(0, 0, 256, 512);
    for (let px = 0; px < imgData.data.length; px += 4) {
      const noise = (Math.random() - 0.5) * 15;
      imgData.data[px] = Math.max(0, Math.min(255, imgData.data[px] + noise));
      imgData.data[px + 1] = Math.max(0, Math.min(255, imgData.data[px + 1] + noise));
      imgData.data[px + 2] = Math.max(0, Math.min(255, imgData.data[px + 2] + noise));
    }
    ctx.putImageData(imgData, 0, 0);

    // Center dashes
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let y = 0; y < 512; y += 40) {
      ctx.fillRect(125, y, 6, 22);
    }

    // Edge lines (solid)
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(8, 0, 3, 512);
    ctx.fillRect(245, 0, 3, 512);

    // Braking zone markers (every ~quarter of texture)
    ctx.fillStyle = 'rgba(255,100,50,0.25)';
    for (let y = 0; y < 512; y += 128) {
      for (let row = 0; row < 5; row++) {
        const bw = 14 - row * 2;
        ctx.fillRect(20, y + row * 6, bw, 4);
        ctx.fillRect(256 - 20 - bw, y + row * 6, bw, 4);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;

    // City night: wet road reflection look
    const isWet = this.def.id === 'city';
    // Neon reflection env map for wet city road
    let roadEnvMap = null;
    if (isWet) {
      const envSize = 32;
      const faces = [];
      for (let f = 0; f < 6; f++) {
        const c = document.createElement('canvas');
        c.width = envSize; c.height = envSize;
        const cx = c.getContext('2d');
        const g = cx.createLinearGradient(0, 0, envSize, envSize);
        g.addColorStop(0, '#1a0a2e');
        g.addColorStop(0.3, '#ff6b35');
        g.addColorStop(0.5, '#0a0a1a');
        g.addColorStop(0.7, '#4ecdc4');
        g.addColorStop(1, '#1a0a2e');
        cx.fillStyle = g;
        cx.fillRect(0, 0, envSize, envSize);
        faces.push(c);
      }
      roadEnvMap = new THREE.CubeTexture(faces);
      roadEnvMap.needsUpdate = true;
    }
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: isWet ? 0.25 : 0.75,
      metalness: isWet ? 0.5 : 0.05,
      envMap: roadEnvMap,
      envMapIntensity: isWet ? 0.4 : 0,
    });
    this.roadMesh = new THREE.Mesh(geom, mat);
    this.group.add(this.roadMesh);

    // Store road edge points for collision
    this.leftEdge = [];
    this.rightEdge = [];
    for (let i = 0; i <= ROAD_SEGMENTS; i++) {
      const t = i / ROAD_SEGMENTS;
      const p = this.curve.getPointAt(t);
      const tan = this.curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3(-tan.z, 0, tan.x);
      this.leftEdge.push(p.clone().add(right.clone().multiplyScalar(-ROAD_WIDTH / 2)));
      this.rightEdge.push(p.clone().add(right.clone().multiplyScalar(ROAD_WIDTH / 2)));
    }
  }

  _buildCurbs() {
    const { curb } = this.def.theme;
    for (const side of [-1, 1]) {
      const verts = [];
      const indices = [];
      const uvs = [];
      for (let i = 0; i <= ROAD_SEGMENTS; i++) {
        const t = i / ROAD_SEGMENTS;
        const p = this.curve.getPointAt(t);
        const tan = this.curve.getTangentAt(t).normalize();
        const right = new THREE.Vector3(-tan.z, 0, tan.x);
        const offset = (ROAD_WIDTH / 2) * side;
        const inner = p.clone().add(right.clone().multiplyScalar(offset));
        const outer = p.clone().add(right.clone().multiplyScalar(offset + CURB_WIDTH * side));
        verts.push(inner.x, 0.02, inner.z, outer.x, 0.02, outer.z);
        uvs.push(0, t * 30, 1, t * 30);
        if (i < ROAD_SEGMENTS) {
          const base = i * 2;
          indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geom.setIndex(indices);
      geom.computeVertexNormals();

      const canvas = document.createElement('canvas');
      canvas.width = 32; canvas.height = 64;
      const ctx = canvas.getContext('2d');
      const cr = (curb >> 16) & 0xff, cg = (curb >> 8) & 0xff, cb = curb & 0xff;
      for (let y = 0; y < 64; y += 8) {
        ctx.fillStyle = (y / 8) % 2 === 0 ? `rgb(${cr},${cg},${cb})` : '#ffffff';
        ctx.fillRect(0, y, 32, 8);
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;

      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
      this.group.add(new THREE.Mesh(geom, mat));
    }
  }

  _buildBarriers() {
    const { barrierColor1, barrierColor2 } = this.def.theme;
    const barrierH = 1.5;
    const isCity = this.def.id === 'city';

    // Barrier texture
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    if (isCity) {
      // Concrete wall with subtle lines
      ctx.fillStyle = '#3a3a44';
      ctx.fillRect(0, 0, 64, 128);
      ctx.strokeStyle = '#2a2a34';
      ctx.lineWidth = 1;
      for (let y = 0; y < 128; y += 16) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(64, y); ctx.stroke();
      }
      // Top stripe
      ctx.fillStyle = barrierColor1;
      ctx.fillRect(0, 0, 64, 8);
    } else {
      // Diagonal stripes
      ctx.fillStyle = barrierColor2;
      ctx.fillRect(0, 0, 64, 128);
      ctx.fillStyle = barrierColor1;
      for (let y = -64; y < 192; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y); ctx.lineTo(64, y + 64);
        ctx.lineTo(64, y + 80); ctx.lineTo(0, y + 16);
        ctx.fill();
      }
    }

    const barrierTex = new THREE.CanvasTexture(canvas);
    barrierTex.wrapS = barrierTex.wrapT = THREE.RepeatWrapping;

    for (const side of [-1, 1]) {
      const verts = [];
      const indices = [];
      const uvs = [];
      for (let i = 0; i <= ROAD_SEGMENTS; i++) {
        const t = i / ROAD_SEGMENTS;
        const p = this.curve.getPointAt(t);
        const tan = this.curve.getTangentAt(t).normalize();
        const right = new THREE.Vector3(-tan.z, 0, tan.x);
        const offset = (ROAD_WIDTH / 2 + CURB_WIDTH + 0.5) * side;
        const base3d = p.clone().add(right.clone().multiplyScalar(offset));
        verts.push(base3d.x, 0, base3d.z, base3d.x, barrierH, base3d.z);
        uvs.push(t * 15, 0, t * 15, 1);
        if (i < ROAD_SEGMENTS) {
          const base = i * 2;
          if (side === 1) {
            indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
          } else {
            indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
          }
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geom.setIndex(indices);
      geom.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ map: barrierTex.clone(), roughness: 0.7 });
      this.group.add(new THREE.Mesh(geom, mat));
    }

    // City: Add lamp posts along barriers (optimized - shared materials, fewer point lights)
    if (isCity) {
      const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x444444 });
      const lampBulbMat = new THREE.MeshStandardMaterial({ color: 0xffaa44, emissive: 0xffaa44, emissiveIntensity: 2 });
      const lampPoleGeom = new THREE.CylinderGeometry(0.08, 0.08, 5, 4);
      const lampBulbGeom = new THREE.SphereGeometry(0.25, 4, 4);
      for (let i = 0; i < ROAD_SEGMENTS; i += 12) {
        const t = i / ROAD_SEGMENTS;
        const p = this.curve.getPointAt(t);
        const tan = this.curve.getTangentAt(t).normalize();
        const right = new THREE.Vector3(-tan.z, 0, tan.x);
        for (const side of [-1, 1]) {
          const offset = (ROAD_WIDTH / 2 + CURB_WIDTH + 1.5) * side;
          const pos = p.clone().add(right.clone().multiplyScalar(offset));
          const pole = new THREE.Mesh(lampPoleGeom, lampPoleMat);
          pole.position.set(pos.x, 2.5, pos.z);
          this.group.add(pole);
          const lamp = new THREE.Mesh(lampBulbGeom, lampBulbMat);
          lamp.position.set(pos.x, 5, pos.z);
          this.group.add(lamp);
          // Point light only every 48 segments, one side only — 4 total instead of 16
          if (i % 48 === 0 && side === 1) {
            const light = new THREE.PointLight(0xffaa44, 1.0, 35, 2);
            light.position.set(pos.x, 4.8, pos.z);
            this.group.add(light);
          }
        }
      }
    }
  }

  _buildGround() {
    const { ground } = this.def.theme;
    const isCoastal = this.def.id === 'coastal';
    const isDesert = this.def.id === 'desert';

    // Textured ground
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const gr = (ground >> 16) & 0xff, gg = (ground >> 8) & 0xff, gb = ground & 0xff;
    ctx.fillStyle = `rgb(${gr},${gg},${gb})`;
    ctx.fillRect(0, 0, 256, 256);

    // Noise detail
    const imgData = ctx.getImageData(0, 0, 256, 256);
    for (let px = 0; px < imgData.data.length; px += 4) {
      const noise = (Math.random() - 0.5) * 20;
      imgData.data[px] = Math.max(0, Math.min(255, imgData.data[px] + noise));
      imgData.data[px + 1] = Math.max(0, Math.min(255, imgData.data[px + 1] + noise));
      imgData.data[px + 2] = Math.max(0, Math.min(255, imgData.data[px + 2] + noise));
    }
    ctx.putImageData(imgData, 0, 0);

    if (!isCoastal && !isDesert) {
      // City: dark grid lines
      ctx.strokeStyle = 'rgba(60,60,80,0.3)';
      ctx.lineWidth = 1;
      for (let x = 0; x < 256; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke(); }
      for (let y = 0; y < 256; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(20, 20);

    const geom = new THREE.PlaneGeometry(800, 800);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1 });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -0.05;
    const center = this._getTrackCenter();
    mesh.position.x = center.x;
    mesh.position.z = center.z;
    this.group.add(mesh);

    // Coastal: water plane on one side
    if (isCoastal) {
      const waterCanvas = document.createElement('canvas');
      waterCanvas.width = 128; waterCanvas.height = 128;
      const wCtx = waterCanvas.getContext('2d');
      const wGrad = wCtx.createLinearGradient(0, 0, 128, 128);
      wGrad.addColorStop(0, '#1a6b8a');
      wGrad.addColorStop(0.5, '#2a8baa');
      wGrad.addColorStop(1, '#1a7b9a');
      wCtx.fillStyle = wGrad;
      wCtx.fillRect(0, 0, 128, 128);
      // Subtle wave lines
      wCtx.strokeStyle = 'rgba(255,255,255,0.1)';
      wCtx.lineWidth = 1;
      for (let y = 0; y < 128; y += 12) {
        wCtx.beginPath();
        for (let x = 0; x < 128; x += 4) {
          wCtx.lineTo(x, y + Math.sin(x * 0.1) * 3);
        }
        wCtx.stroke();
      }
      const waterTex = new THREE.CanvasTexture(waterCanvas);
      waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
      waterTex.repeat.set(15, 15);
      const waterGeom = new THREE.PlaneGeometry(500, 400);
      const waterMat = new THREE.MeshStandardMaterial({
        map: waterTex, roughness: 0.2, metalness: 0.3,
        transparent: true, opacity: 0.85, color: 0x3399bb,
      });
      this.waterMesh = new THREE.Mesh(waterGeom, waterMat);
      this.waterMesh.rotation.x = -Math.PI / 2;
      this.waterMesh.position.set(center.x + 150, -0.3, center.z);
      this.group.add(this.waterMesh);
    }
  }

  _buildScenery() {
    const isCity = this.def.id === 'city';
    const isCoastal = this.def.id === 'coastal';
    const isDesert = this.def.id === 'desert';

    // Shared materials (reuse for performance)
    const treeTrunkMat = new THREE.MeshStandardMaterial({ color: 0x8b4513, roughness: 0.9 });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x9b7653, roughness: 1, flatShading: true });
    const cactusMat = new THREE.MeshStandardMaterial({ color: 0x2d6b2d, roughness: 0.8 });

    // Pre-build shared city assets for performance
    if (isCity) {
      this._initCityAssets();
    }

    for (let i = 0; i < ROAD_SEGMENTS; i += 3) {
      const t = i / ROAD_SEGMENTS;
      const p = this.curve.getPointAt(t);
      const tan = this.curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3(-tan.z, 0, tan.x);

      for (const side of [-1, 1]) {
        const dist = ROAD_WIDTH / 2 + 8 + Math.random() * 18;
        const pos = p.clone().add(right.clone().multiplyScalar(dist * side));

        if (isCity) {
          this._buildCityObject(pos, i, side);
        } else if (isCoastal) {
          this._buildCoastalObject(pos, i, side, treeTrunkMat);
        } else if (isDesert) {
          this._buildDesertObject(pos, i, side, rockMat, cactusMat);
        }
      }
    }

    // Start/finish line
    this._buildStartLine();
    this._buildTracksideFlags();
    this._buildCornerMarkers();
  }

  _initCityAssets() {
    // Pre-build shared window textures (8 variants instead of one per building)
    this._cityWindowTextures = [];
    for (let v = 0; v < 8; v++) {
      const canvas = document.createElement('canvas');
      canvas.width = 32; canvas.height = 64;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, 32, 64);
      for (let wy = 2; wy < 60; wy += 7) {
        for (let wx = 2; wx < 28; wx += 7) {
          if (Math.random() > 0.35) {
            const colors = ['#ff6b35', '#f7c948', '#66aaff', '#ff44aa', '#44ffaa'];
            ctx.fillStyle = colors[Math.floor(Math.random() * colors.length)];
            ctx.globalAlpha = 0.4 + Math.random() * 0.5;
            ctx.fillRect(wx, wy, 5, 5);
          }
        }
      }
      ctx.globalAlpha = 1;
      this._cityWindowTextures.push(new THREE.CanvasTexture(canvas));
    }

    // Pre-build shared building materials (6 color variants)
    this._cityBuildingMats = [];
    for (let i = 0; i < 6; i++) {
      const hue = 0.6 + (i / 6) * 0.15;
      const lightness = 0.08 + (i / 6) * 0.08;
      this._cityBuildingMats.push(new THREE.MeshStandardMaterial({
        color: new THREE.Color().setHSL(hue, 0.2, lightness), roughness: 0.7,
      }));
    }

    // Shared window overlay material (one per texture variant)
    this._cityWindowMats = this._cityWindowTextures.map(tex =>
      new THREE.MeshStandardMaterial({
        map: tex, emissive: 0x443322, emissiveIntensity: 0.6,
        transparent: true, opacity: 0.9, depthWrite: false,
      })
    );

    // Pre-build neon sign textures (one per text/color combo)
    this._cityNeonTextures = [];
    this._cityNeonMats = [];
    const neonColors = ['#ff6b35', '#4ecdc4', '#ff44aa', '#44aaff', '#f7c948'];
    const texts = ['BAR', 'HOTEL', 'CLUB', 'CAFE', 'SHOP', '24H'];
    for (let i = 0; i < texts.length; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 128; canvas.height = 64;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#111';
      ctx.fillRect(0, 0, 128, 64);
      ctx.fillStyle = neonColors[i % neonColors.length];
      ctx.font = 'bold 28px Arial';
      ctx.fillText(texts[i], 10, 42);
      const tex = new THREE.CanvasTexture(canvas);
      this._cityNeonTextures.push(tex);
      this._cityNeonMats.push(new THREE.MeshStandardMaterial({
        map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.5,
      }));
    }

    // Shared geometries
    this._citySignGeom = new THREE.PlaneGeometry(2.5, 1.2);
    this._cityAntGeom = new THREE.CylinderGeometry(0.03, 0.03, 3, 3);
    this._cityBlinkGeom = new THREE.SphereGeometry(0.1, 4, 4);
    this._cityPoleGeom = new THREE.CylinderGeometry(0.06, 0.06, 3.5, 4);
    this._cityTlBoxGeom = new THREE.BoxGeometry(0.3, 0.8, 0.3);
    this._cityBulbGeom = new THREE.CircleGeometry(0.08, 6);

    // Shared misc materials
    this._cityAntMat = new THREE.MeshStandardMaterial({ color: 0x888888 });
    this._cityBlinkMat = new THREE.MeshStandardMaterial({ color: 0xff0000, emissive: 0xff0000, emissiveIntensity: 3 });
    this._cityPoleMat = new THREE.MeshStandardMaterial({ color: 0x555555 });
    this._cityTlBoxMat = new THREE.MeshStandardMaterial({ color: 0x222222 });
  }

  _buildCityObject(pos, index, side) {
    const rand = Math.random();

    if (rand < 0.65) {
      // Building - reuse shared materials & textures
      const h = 6 + Math.random() * 30;
      const w = 3 + Math.random() * 6;
      const d = 3 + Math.random() * 4;
      const geom = new THREE.BoxGeometry(w, h, d);
      const mat = this._cityBuildingMats[Math.floor(Math.random() * this._cityBuildingMats.length)];
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(pos.x, h / 2, pos.z);
      this.group.add(mesh);

      // Window overlay - reuse shared texture & material
      const winIdx = Math.floor(Math.random() * this._cityWindowTextures.length);
      const winGeom = new THREE.BoxGeometry(w + 0.1, h, d + 0.1);
      const winMesh = new THREE.Mesh(winGeom, this._cityWindowMats[winIdx]);
      winMesh.position.copy(mesh.position);
      this.group.add(winMesh);

      // Rooftop antenna (tall buildings only)
      if (h > 20) {
        const ant = new THREE.Mesh(this._cityAntGeom, this._cityAntMat);
        ant.position.set(pos.x, h + 1.5, pos.z);
        this.group.add(ant);
        const blink = new THREE.Mesh(this._cityBlinkGeom, this._cityBlinkMat);
        blink.position.set(pos.x, h + 3, pos.z);
        this.group.add(blink);
      }
    } else if (rand < 0.8) {
      // Neon sign - reuse shared textures
      const neonIdx = Math.floor(Math.random() * this._cityNeonMats.length);
      const sign = new THREE.Mesh(this._citySignGeom, this._cityNeonMats[neonIdx]);
      sign.position.set(pos.x, 4 + Math.random() * 6, pos.z);
      sign.rotation.y = Math.random() * Math.PI;
      this.group.add(sign);
    } else {
      // Traffic light / pole - reuse shared geometries & materials
      const poleH = 3.5;
      const pole = new THREE.Mesh(this._cityPoleGeom, this._cityPoleMat);
      pole.position.set(pos.x, poleH / 2, pos.z);
      this.group.add(pole);
      const box = new THREE.Mesh(this._cityTlBoxGeom, this._cityTlBoxMat);
      box.position.set(pos.x, poleH, pos.z);
      this.group.add(box);
      const colors = [0xff0000, 0xffaa00, 0x00ff00];
      const c = colors[Math.floor(Math.random() * 3)];
      const bulb = new THREE.Mesh(
        this._cityBulbGeom,
        new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2 })
      );
      bulb.position.set(pos.x, poleH + 0.1, pos.z + 0.16);
      this.group.add(bulb);
    }
  }

  _buildCoastalObject(pos, index, side, trunkMat) {
    const rand = Math.random();

    if (rand < 0.5) {
      // Palm tree (curved trunk)
      const segments = 6;
      const trunkH = 5 + Math.random() * 4;
      const curve = Math.random() * 0.3;
      for (let s = 0; s < segments; s++) {
        const frac = s / segments;
        const radius = 0.25 - frac * 0.12;
        const seg = new THREE.Mesh(
          new THREE.CylinderGeometry(radius * 0.8, radius, trunkH / segments, 5),
          trunkMat
        );
        seg.position.set(
          pos.x + Math.sin(frac * curve * 4) * frac * 2,
          frac * trunkH + trunkH / segments / 2,
          pos.z
        );
        seg.rotation.z = Math.sin(frac * 2) * curve;
        this.group.add(seg);
      }
      // Palm leaves
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x33aa33, side: THREE.DoubleSide });
      for (let l = 0; l < 7; l++) {
        const angle = (l / 7) * Math.PI * 2;
        const leafGeom = new THREE.PlaneGeometry(0.8, 3);
        const leaf = new THREE.Mesh(leafGeom, leafMat);
        leaf.position.set(
          pos.x + Math.cos(angle) * 1.2,
          trunkH + 0.5,
          pos.z + Math.sin(angle) * 1.2
        );
        leaf.rotation.x = -0.6;
        leaf.rotation.y = angle;
        leaf.rotation.z = 0.3;
        this.group.add(leaf);
      }
    } else if (rand < 0.7) {
      // Flower bush
      const bushMat = new THREE.MeshStandardMaterial({ color: 0x228833, roughness: 0.9 });
      const bush = new THREE.Mesh(new THREE.SphereGeometry(1.2, 6, 5), bushMat);
      bush.position.set(pos.x, 0.8, pos.z);
      bush.scale.y = 0.6;
      this.group.add(bush);
      // Flowers
      const flowerColors = [0xff6688, 0xffaa44, 0xffff66, 0xff44aa];
      for (let f = 0; f < 5; f++) {
        const flower = new THREE.Mesh(
          new THREE.SphereGeometry(0.15, 4, 4),
          new THREE.MeshStandardMaterial({
            color: flowerColors[Math.floor(Math.random() * flowerColors.length)],
            emissive: 0x332211, emissiveIntensity: 0.3,
          })
        );
        flower.position.set(
          pos.x + (Math.random() - 0.5) * 2,
          1 + Math.random() * 0.5,
          pos.z + (Math.random() - 0.5) * 2
        );
        this.group.add(flower);
      }
    } else if (rand < 0.85) {
      // Rock cluster
      for (let r = 0; r < 3; r++) {
        const s = 0.5 + Math.random() * 1.5;
        const rock = new THREE.Mesh(
          new THREE.DodecahedronGeometry(s, 0),
          new THREE.MeshStandardMaterial({ color: 0x889988, roughness: 1, flatShading: true })
        );
        rock.position.set(
          pos.x + (Math.random() - 0.5) * 3,
          s * 0.4,
          pos.z + (Math.random() - 0.5) * 3
        );
        rock.rotation.set(Math.random(), Math.random(), Math.random());
        this.group.add(rock);
      }
    } else {
      // Lighthouse (rare)
      if (index % 30 === 0 && side === 1) {
        const lhMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee });
        const lh = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.2, 10, 8), lhMat);
        lh.position.set(pos.x, 5, pos.z);
        this.group.add(lh);
        // Red stripe
        const stripe = new THREE.Mesh(
          new THREE.CylinderGeometry(0.85, 1.05, 2, 8),
          new THREE.MeshStandardMaterial({ color: 0xcc3333 })
        );
        stripe.position.set(pos.x, 7, pos.z);
        this.group.add(stripe);
        // Top light
        const topLight = new THREE.Mesh(
          new THREE.SphereGeometry(0.6, 6, 6),
          new THREE.MeshStandardMaterial({ color: 0xffffaa, emissive: 0xffffaa, emissiveIntensity: 3 })
        );
        topLight.position.set(pos.x, 10.5, pos.z);
        this.group.add(topLight);
      }
    }
  }

  _buildDesertObject(pos, index, side, rockMat, cactusMat) {
    const rand = Math.random();

    if (rand < 0.4) {
      // Rock formation
      const numRocks = 1 + Math.floor(Math.random() * 4);
      for (let r = 0; r < numRocks; r++) {
        const s = 1 + Math.random() * 5;
        const colorVar = 0.9 + Math.random() * 0.2;
        const rock = new THREE.Mesh(
          new THREE.DodecahedronGeometry(s, 0),
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(0.6 * colorVar, 0.45 * colorVar, 0.33 * colorVar),
            roughness: 1, flatShading: true
          })
        );
        rock.position.set(
          pos.x + (Math.random() - 0.5) * 4,
          s * 0.35,
          pos.z + (Math.random() - 0.5) * 4
        );
        rock.rotation.set(Math.random(), Math.random(), Math.random());
        this.group.add(rock);
      }
    } else if (rand < 0.65) {
      // Cactus
      const h = 2 + Math.random() * 3;
      // Main stem
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.25, 0.3, h, 6),
        cactusMat
      );
      stem.position.set(pos.x, h / 2, pos.z);
      this.group.add(stem);
      // Arms
      if (Math.random() > 0.3) {
        for (let a = 0; a < 2; a++) {
          const armH = 1 + Math.random() * 1.5;
          const armY = h * 0.4 + Math.random() * h * 0.3;
          const armSide = a === 0 ? 1 : -1;
          // Horizontal part
          const hArm = new THREE.Mesh(
            new THREE.CylinderGeometry(0.15, 0.18, 0.8, 5),
            cactusMat
          );
          hArm.rotation.z = Math.PI / 2 * armSide;
          hArm.position.set(pos.x + armSide * 0.5, armY, pos.z);
          this.group.add(hArm);
          // Vertical part
          const vArm = new THREE.Mesh(
            new THREE.CylinderGeometry(0.14, 0.16, armH, 5),
            cactusMat
          );
          vArm.position.set(pos.x + armSide * 0.9, armY + armH / 2, pos.z);
          this.group.add(vArm);
        }
      }
    } else if (rand < 0.8) {
      // Dead tree / skeleton structure
      const treeH = 2 + Math.random() * 3;
      const deadMat = new THREE.MeshStandardMaterial({ color: 0x8b7355, roughness: 1 });
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.2, treeH, 4),
        deadMat
      );
      trunk.position.set(pos.x, treeH / 2, pos.z);
      trunk.rotation.z = (Math.random() - 0.5) * 0.3;
      this.group.add(trunk);
      // Branches
      for (let b = 0; b < 3; b++) {
        const brLen = 0.5 + Math.random() * 1.5;
        const branch = new THREE.Mesh(
          new THREE.CylinderGeometry(0.04, 0.08, brLen, 3),
          deadMat
        );
        const brY = treeH * 0.5 + Math.random() * treeH * 0.4;
        const angle = Math.random() * Math.PI * 2;
        branch.position.set(
          pos.x + Math.cos(angle) * brLen * 0.3,
          brY,
          pos.z + Math.sin(angle) * brLen * 0.3
        );
        branch.rotation.z = (Math.random() - 0.5) * 1.2;
        branch.rotation.y = angle;
        this.group.add(branch);
      }
    } else {
      // Skull / bone (rare detail)
      const skull = new THREE.Mesh(
        new THREE.SphereGeometry(0.3, 5, 5),
        new THREE.MeshStandardMaterial({ color: 0xe8dcc8, roughness: 0.8 })
      );
      skull.position.set(pos.x, 0.2, pos.z);
      skull.scale.set(1, 0.8, 1.1);
      this.group.add(skull);
    }
  }

  _buildStartLine() {
    const startP = this.curve.getPointAt(0);
    const startTan = this.curve.getTangentAt(0).normalize();
    const lineGeom = new THREE.PlaneGeometry(ROAD_WIDTH, 2.5);
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 32;
    const ctx = canvas.getContext('2d');
    for (let x = 0; x < 128; x += 8) {
      for (let y = 0; y < 32; y += 8) {
        ctx.fillStyle = ((x + y) / 8) % 2 === 0 ? '#fff' : '#111';
        ctx.fillRect(x, y, 8, 8);
      }
    }
    const lineTex = new THREE.CanvasTexture(canvas);
    const lineMat = new THREE.MeshStandardMaterial({ map: lineTex, transparent: true, opacity: 0.9 });
    const lineMesh = new THREE.Mesh(lineGeom, lineMat);
    lineMesh.rotation.x = -Math.PI / 2;
    lineMesh.position.set(startP.x, 0.03, startP.z);
    lineMesh.lookAt(startP.x + startTan.x, 0.03, startP.z + startTan.z);
    lineMesh.rotateX(-Math.PI / 2);
    this.group.add(lineMesh);

    // Start arch
    const archRight = new THREE.Vector3(-startTan.z, 0, startTan.x);
    for (const s of [-1, 1]) {
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 6, 0.4),
        new THREE.MeshStandardMaterial({ color: 0xcccccc })
      );
      const pPos = startP.clone().add(archRight.clone().multiplyScalar(s * ROAD_WIDTH / 2));
      pillar.position.set(pPos.x, 3, pPos.z);
      this.group.add(pillar);
    }
    // Banner
    const bannerGeom = new THREE.PlaneGeometry(ROAD_WIDTH, 1.5);
    const bCanvas = document.createElement('canvas');
    bCanvas.width = 256; bCanvas.height = 48;
    const bCtx = bCanvas.getContext('2d');
    const bGrad = bCtx.createLinearGradient(0, 0, 256, 0);
    bGrad.addColorStop(0, '#ff6b35');
    bGrad.addColorStop(0.5, '#f7c948');
    bGrad.addColorStop(1, '#ff6b35');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(0, 0, 256, 48);
    bCtx.fillStyle = '#fff';
    bCtx.font = 'bold 30px Arial';
    bCtx.textAlign = 'center';
    bCtx.fillText('START / FINISH', 128, 35);
    const bTex = new THREE.CanvasTexture(bCanvas);
    const banner = new THREE.Mesh(bannerGeom, new THREE.MeshStandardMaterial({
      map: bTex, emissive: 0x442200, emissiveIntensity: 0.4, side: THREE.DoubleSide,
    }));
    banner.position.set(startP.x, 5.5, startP.z);
    banner.lookAt(startP.x + startTan.x, 5.5, startP.z + startTan.z);
    this.group.add(banner);

    // Grid position markings on road
    for (let g = 0; g < 4; g++) {
      const row = Math.floor(g / 2);
      const col = (g % 2 === 0) ? 1 : -1;
      const gridT = (1 - (row + 1) * 0.008) % 1;
      const gp = this.curve.getPointAt(gridT);
      const gr = this.getRightAt(gridT);
      const gPos = gp.clone().add(gr.clone().multiplyScalar(col * 2.5));

      const gridCanvas = document.createElement('canvas');
      gridCanvas.width = 64; gridCanvas.height = 64;
      const gCtx = gridCanvas.getContext('2d');
      gCtx.fillStyle = 'rgba(255,255,255,0.4)';
      gCtx.font = 'bold 48px Arial';
      gCtx.textAlign = 'center';
      gCtx.fillText(String(g + 1), 32, 50);
      // Grid box outline
      gCtx.strokeStyle = 'rgba(255,255,255,0.3)';
      gCtx.lineWidth = 3;
      gCtx.strokeRect(6, 6, 52, 52);
      const gridTex = new THREE.CanvasTexture(gridCanvas);
      const gridMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.MeshBasicMaterial({ map: gridTex, transparent: true, depthWrite: false })
      );
      gridMesh.rotation.x = -Math.PI / 2;
      gridMesh.position.set(gPos.x, 0.025, gPos.z);
      this.group.add(gridMesh);
    }

    // Ground detail: small objects near road edges
    this._buildGroundDetail();
  }

  _buildGroundDetail() {
    const isCity = this.def.id === 'city';
    const isCoastal = this.def.id === 'coastal';
    const isDesert = this.def.id === 'desert';

    for (let i = 0; i < ROAD_SEGMENTS; i += 5) {
      const t = i / ROAD_SEGMENTS;
      const p = this.curve.getPointAt(t);
      const tan = this.curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3(-tan.z, 0, tan.x);

      for (const side of [-1, 1]) {
        const dist = ROAD_WIDTH / 2 + CURB_WIDTH + 1.5 + Math.random() * 3;
        const pos = p.clone().add(right.clone().multiplyScalar(dist * side));

        if (isCoastal && Math.random() > 0.6) {
          // Grass tufts
          const grassH = 0.2 + Math.random() * 0.3;
          const grass = new THREE.Mesh(
            new THREE.ConeGeometry(0.15, grassH, 4),
            new THREE.MeshStandardMaterial({ color: 0x33aa33 + Math.floor(Math.random() * 0x002200), roughness: 1 })
          );
          grass.position.set(pos.x, grassH / 2, pos.z);
          this.group.add(grass);
        }

        if (isDesert && Math.random() > 0.7) {
          // Small gravel/pebbles
          const peb = new THREE.Mesh(
            new THREE.SphereGeometry(0.1 + Math.random() * 0.15, 4, 3),
            new THREE.MeshStandardMaterial({ color: 0xaa8855, roughness: 1, flatShading: true })
          );
          peb.position.set(pos.x + (Math.random() - 0.5), 0.05, pos.z + (Math.random() - 0.5));
          this.group.add(peb);
        }

        if (isCity && Math.random() > 0.85) {
          // Puddle (dark reflective patch) - shared material
          if (!this._puddleMat) {
            this._puddleMat = new THREE.MeshStandardMaterial({
              color: 0x222233, roughness: 0.1, metalness: 0.8,
              transparent: true, opacity: 0.6,
            });
            this._puddleGeom = new THREE.CircleGeometry(0.5, 6);
          }
          const puddle = new THREE.Mesh(this._puddleGeom, this._puddleMat);
          puddle.rotation.x = -Math.PI / 2;
          puddle.position.set(pos.x, 0.02, pos.z);
          const s = 0.8 + Math.random() * 1.2;
          puddle.scale.set(s, s, 1);
          this.group.add(puddle);
        }
      }
    }
  }

  _buildCornerMarkers() {
    // Find high-curvature points and label them T1, T2, etc.
    const step = 0.005;
    const corners = [];
    for (let t = 0; t < 1; t += step) {
      const t2 = (t + step) % 1;
      const t3 = (t + step * 2) % 1;
      const p1 = this.curve.getPointAt(t);
      const p2 = this.curve.getPointAt(t2);
      const p3 = this.curve.getPointAt(t3);
      const d1 = new THREE.Vector3().subVectors(p2, p1).normalize();
      const d2 = new THREE.Vector3().subVectors(p3, p2).normalize();
      const curvature = 1 - d1.dot(d2);
      if (curvature > 0.015) {
        if (corners.length === 0 || t - corners[corners.length - 1] > 0.06) {
          corners.push(t);
        }
      }
    }

    corners.forEach((ct, idx) => {
      if (idx >= 12) return;
      const p = this.curve.getPointAt(ct);
      const tan = this.curve.getTangentAt(ct).normalize();
      const right = new THREE.Vector3(-tan.z, 0, tan.x);
      const pos = p.clone().add(right.clone().multiplyScalar(ROAD_WIDTH / 2 + CURB_WIDTH + 2));

      const canvas = document.createElement('canvas');
      canvas.width = 64; canvas.height = 64;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#222';
      ctx.fillRect(0, 0, 64, 64);
      ctx.fillStyle = '#ff6b35';
      ctx.font = 'bold 36px Arial';
      ctx.textAlign = 'center';
      ctx.fillText(`T${idx + 1}`, 32, 44);
      const tex = new THREE.CanvasTexture(canvas);

      // Sign post
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 2.5, 4),
        new THREE.MeshStandardMaterial({ color: 0x666666 })
      );
      pole.position.set(pos.x, 1.25, pos.z);
      this.group.add(pole);

      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(1.2, 1.2),
        new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide })
      );
      sign.position.set(pos.x, 2.8, pos.z);
      sign.lookAt(p.x, 2.8, p.z);
      this.group.add(sign);
    });
  }

  _buildTracksideFlags() {
    this.flags = []; // store for animation
    const flagColors = [0xff6b35, 0xf7c948, 0x4ecdc4, 0xff44aa, 0x44aaff];

    for (let i = 0; i < ROAD_SEGMENTS; i += 15) {
      const t = i / ROAD_SEGMENTS;
      const p = this.curve.getPointAt(t);
      const tan = this.curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3(-tan.z, 0, tan.x);

      const side = (i % 30 === 0) ? 1 : -1;
      const offset = (ROAD_WIDTH / 2 + CURB_WIDTH + 2.5) * side;
      const pos = p.clone().add(right.clone().multiplyScalar(offset));

      // Pole
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 3, 4),
        new THREE.MeshStandardMaterial({ color: 0x888888 })
      );
      pole.position.set(pos.x, 1.5, pos.z);
      this.group.add(pole);

      // Flag (plane with vertex displacement for waving)
      const flagW = 1.2, flagH = 0.8;
      const flagGeom = new THREE.PlaneGeometry(flagW, flagH, 8, 1);
      const color = flagColors[Math.floor(Math.random() * flagColors.length)];
      const flagMat = new THREE.MeshStandardMaterial({
        color, side: THREE.DoubleSide, roughness: 0.8,
      });
      const flag = new THREE.Mesh(flagGeom, flagMat);
      flag.position.set(pos.x + side * 0.6, 2.7, pos.z);
      flag.rotation.y = Math.atan2(tan.x, tan.z);
      flag.userData.basePositions = flagGeom.attributes.position.array.slice();
      flag.userData.phase = Math.random() * Math.PI * 2;
      this.group.add(flag);
      this.flags.push(flag);
    }

    // Ad banners along barriers (every ~quarter of track)
    const bannerTexts = ['VELOCITY', 'SPEED+', 'TURBO', 'RACE ON'];
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.5) / 4;
      const p = this.curve.getPointAt(t);
      const tan = this.curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3(-tan.z, 0, tan.x);
      const side = (i % 2 === 0) ? 1 : -1;
      const offset = (ROAD_WIDTH / 2 + CURB_WIDTH + 0.6) * side;
      const pos = p.clone().add(right.clone().multiplyScalar(offset));

      const bCanvas = document.createElement('canvas');
      bCanvas.width = 256; bCanvas.height = 48;
      const bCtx = bCanvas.getContext('2d');
      const colors = ['#ff6b35', '#4ecdc4', '#f7c948', '#ff44aa'];
      bCtx.fillStyle = colors[i % colors.length];
      bCtx.fillRect(0, 0, 256, 48);
      bCtx.fillStyle = '#fff';
      bCtx.font = 'bold 28px Arial';
      bCtx.textAlign = 'center';
      bCtx.fillText(bannerTexts[i], 128, 35);
      const bTex = new THREE.CanvasTexture(bCanvas);

      const bGeom = new THREE.PlaneGeometry(8, 1.2);
      const bMat = new THREE.MeshStandardMaterial({
        map: bTex, side: THREE.DoubleSide,
        emissive: 0x222222, emissiveIntensity: 0.3,
      });
      const banner = new THREE.Mesh(bGeom, bMat);
      banner.position.set(pos.x, 1.2, pos.z);
      banner.lookAt(pos.x - right.x * side, 1.2, pos.z - right.z * side);
      this.group.add(banner);
    }
  }

  _buildCheckpoints() {
    const NUM_CHECKPOINTS = 10;
    this.checkpoints = [];
    for (let i = 0; i < NUM_CHECKPOINTS; i++) {
      const t = i / NUM_CHECKPOINTS;
      this.checkpoints.push({ t, point: this.curve.getPointAt(t) });
    }
  }

  getPositionAt(t) {
    return this.curve.getPointAt(((t % 1) + 1) % 1);
  }
  getTangentAt(t) {
    return this.curve.getTangentAt(((t % 1) + 1) % 1);
  }
  getRightAt(t) {
    const tan = this.getTangentAt(t).normalize();
    return new THREE.Vector3(-tan.z, 0, tan.x);
  }
  getClosestT(pos) {
    let bestT = 0, bestDist = Infinity;
    for (let i = 0; i < 200; i++) {
      const t = i / 200;
      const d = pos.distanceToSquared(this.curve.getPointAt(t));
      if (d < bestDist) { bestDist = d; bestT = t; }
    }
    return bestT;
  }
  getDistFromCenter(pos) {
    const t = this.getClosestT(pos);
    const center = this.getPositionAt(t);
    const right = this.getRightAt(t);
    return pos.clone().sub(center).dot(right);
  }
  isOnRoad(pos) {
    return Math.abs(this.getDistFromCenter(pos)) < ROAD_WIDTH / 2 + 1;
  }
  dispose() {
    this.group.traverse(child => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (child.material.map) child.material.map.dispose();
        child.material.dispose();
      }
    });
  }
}
