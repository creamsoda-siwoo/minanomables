import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeCharacter, animateCharacter, gradientMap } from './three/characters.js';

// 카툰 셰이딩 재질 (Standard 재질 옵션 중 Toon에 없는 값은 버림)
const toonMat = (o = {}) => {
  const { roughness, metalness, ...rest } = o;
  return new THREE.MeshToonMaterial({ gradientMap: gradientMap(), ...rest });
};

const CORNER = 2.4;
const W = 1.6;
const SIDE = CORNER * 2 + W * 7;
const H = SIDE / 2;
const TILE_H = 0.3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// 칸 위치/크기 계산 (0번: 오른쪽 아래, 반시계 방향)
export function tileGeom(i) {
  if (i % 8 === 0) {
    const c = H - CORNER / 2;
    const pos = { 0: [c, c], 8: [-c, c], 16: [-c, -c], 24: [c, -c] }[i];
    return { x: pos[0], z: pos[1], w: CORNER, d: CORNER, side: i / 8, corner: true };
  }
  const side = Math.floor(i / 8), k = (i % 8) - 0.5;
  const along = H - CORNER - W * k;
  const edge = H - CORNER / 2;
  switch (side) {
    case 0: return { x: along, z: edge, w: W, d: CORNER, side };
    case 1: return { x: -edge, z: along, w: CORNER, d: W, side };
    case 2: return { x: -along, z: -edge, w: W, d: CORNER, side };
    default: return { x: edge, z: -along, w: CORNER, d: W, side };
  }
}
// 바깥쪽 방향 단위 벡터
const OUT = [[0, 1], [-1, 0], [0, -1], [1, 0]];

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

const ICONS = { start: '🏁', card: '🤪', island: '🚽', festival: '🪩', travel: '🌀', tax: '💸', tourist: '🎡', minigame: '🎮' };
const SPECIAL_BG = { start: '#ffe9a8', island: '#cdeeff', festival: '#ffd6e7', travel: '#dcf5c9', card: '#fff1dc', tax: '#ece1ff', tourist: '#e3f6ff', minigame: '#d9ffe0' };

function tileTexture(b, g, i) {
  const S = 110;
  const cw = Math.round(g.w * S), ch = Math.round(g.d * S);
  const cv = document.createElement('canvas');
  cv.width = cw * 2; cv.height = ch * 2;
  const ctx = cv.getContext('2d');
  ctx.scale(2, 2);
  ctx.fillStyle = SPECIAL_BG[b.type] || '#fffdf8';
  ctx.fillRect(0, 0, cw, ch);
  // 그룹 색 띠 (바깥쪽)
  if (b.groupColor) {
    ctx.fillStyle = b.groupColor;
    const s = 26;
    if (g.side === 0) ctx.fillRect(0, ch - s, cw, s);
    else if (g.side === 2) ctx.fillRect(0, 0, cw, s);
    else if (g.side === 1) ctx.fillRect(0, 0, s, ch);
    else ctx.fillRect(cw - s, 0, s, ch);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, cw - 3, ch - 3);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = cw / 2, cy = ch / 2;
  if (g.corner) {
    ctx.font = '80px sans-serif';
    ctx.fillText(ICONS[b.type], cx, cy - 22);
    ctx.fillStyle = '#333';
    ctx.font = 'bold 40px "Noto Sans KR", sans-serif';
    ctx.fillText(b.name, cx, cy + 62);
    if (b.type === 'start') { ctx.font = 'bold 20px sans-serif'; ctx.fillText('월급 +300만 (스쳐감)', cx, cy + 96); }
  } else {
    if (ICONS[b.type]) {
      ctx.font = '46px sans-serif';
      ctx.fillText(ICONS[b.type], cx, cy - 26);
    }
    ctx.fillStyle = '#222';
    // 칸 너비에 맞게 글자 크기 자동 조절
    let nameSize = 38;
    do { ctx.font = `bold ${nameSize}px "Noto Sans KR", sans-serif`; nameSize -= 2; } while (ctx.measureText(b.name).width > cw - 14 && nameSize > 16);
    ctx.fillText(b.name, cx, ICONS[b.type] ? cy + 22 : cy - 10);
    if (b.price) {
      ctx.fillStyle = '#555';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText(`${b.price}만`, cx, ICONS[b.type] ? cy + 52 : cy + 24);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function diceFaceTexture(n) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fffdf7';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = n === 1 ? '#e53935' : '#222';
  const p = { 1: [[64, 64]], 2: [[34, 34], [94, 94]], 3: [[30, 30], [64, 64], [98, 98]], 4: [[34, 34], [94, 34], [34, 94], [94, 94]],
    5: [[30, 30], [98, 30], [64, 64], [30, 98], [98, 98]], 6: [[34, 28], [94, 28], [34, 64], [94, 64], [34, 100], [94, 100]] }[n];
  for (const [x, y] of p) { ctx.beginPath(); ctx.arc(x, y, n === 1 ? 18 : 12, 0, Math.PI * 2); ctx.fill(); }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// 박스 면 순서: +x,-x,+y,-y,+z,-z
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
const FACE_UP = {
  1: new THREE.Quaternion(),
  6: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI),
  2: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2),
  5: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2),
  3: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2),
  4: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2),
};

function logoTexture() {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 512;
  const ctx = cv.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 104px "Black Han Sans", "Noto Sans KR", sans-serif';
  ctx.lineWidth = 16;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText('킹받는 주사위 월드', 512, 200);
  const grad = ctx.createLinearGradient(0, 120, 0, 280);
  grad.addColorStop(0, '#ff6f61'); grad.addColorStop(1, '#ff3d7f');
  ctx.fillStyle = grad;
  ctx.fillText('킹받는 주사위 월드', 512, 200);
  ctx.font = 'bold 48px sans-serif';
  ctx.fillStyle = '#2b4c7e';
  ctx.fillText('KINGBAT DICE WORLD · 인생은 한 방', 512, 320);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class BoardScene {
  constructor(container, board, opts = {}) {
    this.board = board;
    this.container = container;
    this.pawns = new Map();
    this.pawnPos = new Map();
    this.tileObjs = [];
    this.animating = 0;
    this.highlighted = new Set();
    this.onTileClick = null;
    this.onTileHover = null;
    this.particles = [];

    // 그래픽 품질: 핸드폰은 해상도/그림자를 낮추고, 저사양 모드는 그림자 끔
    const mobile = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 820;
    this.low = !!opts.low;
    const renderer = new THREE.WebGLRenderer({ antialias: !this.low, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.low ? 1 : mobile ? 1.5 : 2));
    renderer.shadowMap.enabled = !this.low;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    const sky = document.createElement('canvas');
    sky.width = 4; sky.height = 256;
    const sctx = sky.getContext('2d');
    const sg = sctx.createLinearGradient(0, 0, 0, 256);
    sg.addColorStop(0, '#7ec8ff'); sg.addColorStop(0.55, '#bfe6ff'); sg.addColorStop(1, '#ffd9ec');
    sctx.fillStyle = sg; sctx.fillRect(0, 0, 4, 256);
    const skyTex = new THREE.CanvasTexture(sky);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    scene.background = skyTex;
    scene.fog = new THREE.Fog('#d7ecff', 45, 95);
    this.scene = scene;

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    this.camera.position.set(0, 42, 48);
    const controls = new OrbitControls(this.camera, renderer.domElement);
    controls.target.set(0, 0, 0.5);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI * 0.45;
    controls.minDistance = 8;
    controls.maxDistance = 45;
    this.controls = controls;

    scene.add(new THREE.HemisphereLight('#ffffff', '#6d8b5a', 1.6));
    const sun = new THREE.DirectionalLight('#fff6e0', 2.2);
    sun.position.set(10, 22, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14 });
    scene.add(sun);

    this.buildWorld();
    this.buildBoard();
    this.buildDice();

    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    const dom = renderer.domElement;
    let downAt = null;
    dom.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
    dom.addEventListener('pointerup', (e) => {
      if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
      const i = this.pick(e);
      if (i != null && this.onTileClick) this.onTileClick(i, e);
    });
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const i = this.pick(e);
      if (this.onTileHover) this.onTileHover(i, e);
    });

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this._ro = new ResizeObserver(this._onResize);
    this._ro.observe(container);
    this.resize();
    this.clock = new THREE.Clock();
    renderer.setAnimationLoop(() => this.frame());
    // 시작 연출: 하늘에서 보드로 슝~
    const from = this.camera.position.clone(), to = new THREE.Vector3(0, 15.5, 20.5);
    this.tween(2200, (t) => {
      const e = 1 - (1 - t) ** 3;
      this.camera.position.lerpVectors(from, to, e);
      this.camera.position.x = Math.sin((1 - e) * Math.PI * 0.8) * 18;
    });
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this._onResize);
    this._ro.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      mats.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  resetCamera() {
    this.camera.position.set(0, 15.5, 20.5);
    this.controls.target.set(0, 0, 0.5);
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth, h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // 세로 화면에서는 더 멀리
    this.camera.fov = w < h ? 62 : 45;
    this.camera.updateProjectionMatrix();
  }

  pick(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const hits = this.raycaster.intersectObjects(this.tileObjs.map((t) => t.mesh), false);
    return hits.length ? hits[0].object.userData.tile : null;
  }

  buildWorld() {
    const s = this.scene;
    // 바다
    const sea = new THREE.Mesh(new THREE.CircleGeometry(80, 64), toonMat({ color: '#4fb3e8', roughness: 0.4 }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = -1.2; sea.receiveShadow = true;
    s.add(sea);
    // 섬(보드 받침)
    const base = new THREE.Mesh(new THREE.CylinderGeometry(SIDE * 0.82, SIDE * 0.9, 1, 48), toonMat({ color: '#7cc95a', roughness: 0.9 }));
    base.position.y = -0.7; base.receiveShadow = true;
    s.add(base);
    const sand = new THREE.Mesh(new THREE.CylinderGeometry(SIDE * 0.9, SIDE * 0.95, 0.4, 48), toonMat({ color: '#f3dca4' }));
    sand.position.y = -1.05;
    s.add(sand);
    // 보드판
    const plate = new THREE.Mesh(new RoundedBoxGeometry(SIDE + 0.6, 0.5, SIDE + 0.6, 4, 0.22), toonMat({ color: '#ff9ec1' }));
    plate.position.y = -0.24; plate.receiveShadow = true; plate.castShadow = true;
    s.add(plate);
    const inner = new THREE.Mesh(new RoundedBoxGeometry(SIDE - CORNER * 2, 0.08, SIDE - CORNER * 2, 2, 0.03), toonMat({ color: '#fff6e9' }));
    inner.position.y = 0.0; inner.receiveShadow = true;
    s.add(inner);
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), new THREE.MeshBasicMaterial({ map: logoTexture(), transparent: true }));
    logo.rotation.x = -Math.PI / 2; logo.position.set(0, 0.05, 2.2);
    s.add(logo);
    // 지구본
    const globe = new THREE.Group();
    const earth = new THREE.Mesh(new THREE.SphereGeometry(1.3, 32, 24), toonMat({ color: '#3d8bff', roughness: 0.5 }));
    globe.add(earth);
    for (let k = 0; k < 7; k++) {
      const land = new THREE.Mesh(new THREE.SphereGeometry(0.35 + Math.random() * 0.35, 12, 8), toonMat({ color: '#58c25d' }));
      const v = new THREE.Vector3().randomDirection().multiplyScalar(1.05);
      land.position.copy(v); land.scale.set(1, 0.5, 1); land.lookAt(0, 0, 0);
      globe.add(land);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.05, 8, 64), toonMat({ color: '#ffd54f', metalness: 0.6, roughness: 0.3 }));
    ring.rotation.x = Math.PI / 2.4;
    globe.add(ring);
    globe.position.set(0, 2.0, -2.2);
    globe.traverse((o) => { o.castShadow = true; });
    s.add(globe);
    this.globe = globe;
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.5, 0.8, 16), toonMat({ color: '#ffd54f', metalness: 0.5 }));
    stand.position.set(0, 0.4, -2.2);
    s.add(stand);
    // 섬 둘레의 동글동글 나무·꽃·버섯
    const R0 = SIDE * 0.62;
    for (let k = 0; k < 26; k++) {
      const ang = (k / 26) * Math.PI * 2 + Math.random() * 0.1;
      const r = R0 + 0.6 + Math.random() * (SIDE * 0.22);
      const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
      if (Math.abs(x) < H + 0.6 && Math.abs(z) < H + 0.6) continue;
      const deco = new THREE.Group();
      const kind = k % 3;
      if (kind === 0) {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.7, 8), toonMat({ color: '#b07a4f' }));
        trunk.position.y = 0.35;
        const crown = new THREE.Mesh(new THREE.SphereGeometry(0.6 + Math.random() * 0.3, 16, 12), toonMat({ color: ['#7ed957', '#5cc96b', '#a3e36b'][k % 3] }));
        crown.position.y = 1.05;
        deco.add(trunk, crown);
      } else if (kind === 1) {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 6), toonMat({ color: '#5cc96b' }));
        stem.position.y = 0.2;
        const petal = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), toonMat({ color: ['#ff8fab', '#ffd84d', '#c8a2ff'][k % 3] }));
        petal.position.y = 0.45; petal.scale.y = 0.6;
        deco.add(stem, petal);
        deco.scale.setScalar(1.6);
      } else {
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.35, 10), toonMat({ color: '#fff3e0' }));
        st.position.y = 0.17;
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), toonMat({ color: '#ff6b6b' }));
        cap.position.y = 0.33;
        deco.add(st, cap);
        deco.scale.setScalar(1.3);
      }
      deco.position.set(x, -0.2, z);
      deco.traverse((o) => { o.castShadow = true; });
      s.add(deco);
    }
    // 구름
    this.clouds = [];
    for (let k = 0; k < 8; k++) {
      const c = new THREE.Group();
      for (let j = 0; j < 4; j++) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.8 + Math.random() * 0.6, 12, 10), toonMat({ color: '#ffffff', roughness: 1 }));
        m.position.set(j * 0.9 - 1.4, Math.random() * 0.4, Math.random() * 0.6);
        c.add(m);
      }
      const a = (k / 8) * Math.PI * 2;
      c.position.set(Math.cos(a) * 26, 7 + Math.random() * 4, Math.sin(a) * 26);
      c.userData.a = a;
      s.add(c);
      this.clouds.push(c);
    }
  }

  buildBoard() {
    const mats = {};
    this.board.forEach((b, i) => {
      const g = tileGeom(i);
      const top = toonMat({ map: tileTexture(b, g, i), roughness: 0.8 });
      const sideM = mats.side || (mats.side = toonMat({ color: '#fff1f6' }));
      const mesh = new THREE.Mesh(new RoundedBoxGeometry(g.w - 0.1, TILE_H, g.d - 0.1, 3, 0.07), [sideM, sideM, top, sideM, sideM, sideM]);
      mesh.position.set(g.x, TILE_H / 2, g.z);
      mesh.receiveShadow = true; mesh.castShadow = true;
      mesh.userData.tile = i;
      this.scene.add(mesh);
      // 소유자 표시 오버레이
      const overlay = new THREE.Mesh(new THREE.PlaneGeometry(g.w - 0.1, g.d - 0.1), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0, depthWrite: false }));
      overlay.rotation.x = -Math.PI / 2;
      overlay.position.set(g.x, TILE_H + 0.012, g.z);
      this.scene.add(overlay);
      // 선택 하이라이트
      const hl = new THREE.Mesh(new THREE.BoxGeometry(g.w - 0.02, 0.05, g.d - 0.02), new THREE.MeshBasicMaterial({ color: '#ffeb3b', transparent: true, opacity: 0 }));
      hl.position.set(g.x, TILE_H + 0.03, g.z);
      this.scene.add(hl);
      const holder = new THREE.Group();
      holder.position.set(g.x, TILE_H, g.z);
      this.scene.add(holder);
      this.tileObjs.push({ mesh, overlay, hl, holder, g, key: '' });
    });
    this.decorateCorners();
  }

  decorateCorners() {
    const std = (c, o = {}) => toonMat({ color: c, ...o });
    const add = (i, obj, dx = 0, dz = 0) => {
      const g = tileGeom(i);
      obj.position.x += g.x + dx; obj.position.z += g.z + dz; obj.position.y += TILE_H;
      obj.traverse((o) => { o.castShadow = true; });
      this.scene.add(obj);
      return obj;
    };
    // 화장실 감금: 변기
    const toilet = new THREE.Group();
    const porcelain = std('#ffffff', { roughness: 0.15, metalness: 0.05 });
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.4, 20), porcelain);
    bowl.position.y = 0.2;
    const seat = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 10, 24), std('#ffd54f'));
    seat.rotation.x = Math.PI / 2; seat.position.y = 0.42;
    const tank = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.22), porcelain);
    tank.position.set(0, 0.55, -0.36);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 20), std('#ffd54f'));
    lid.position.set(0, 0.72, -0.2); lid.rotation.x = -1.2;
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 16), porcelain);
    roll.rotation.z = Math.PI / 2; roll.position.set(0.5, 0.35, -0.1);
    toilet.add(bowl, seat, tank, lid, roll);
    toilet.scale.setScalar(1.3);
    this.toilet = add(8, toilet, -0.6, -0.5);
    // 축제: 풍선
    const balloons = new THREE.Group();
    ['#ff4d6d', '#ffd54f', '#3d8bff', '#66bb6a'].forEach((c, k) => {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), std(c, { roughness: 0.3 }));
      b.position.set(Math.cos(k * 1.6) * 0.3, 1.2 + k * 0.12, Math.sin(k * 1.6) * 0.3);
      b.scale.y = 1.2;
      balloons.add(b);
      const str = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 1.2, 4), std('#fff'));
      str.position.set(b.position.x / 2, 0.6, b.position.z / 2);
      str.lookAt(b.position);
      balloons.add(str);
    });
    this.balloons = add(16, balloons, 0.6, 0.6);
    // 순간이동: 비행기
    const plane = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.9, 6, 12), std('#ffffff'));
    body.rotation.z = Math.PI / 2;
    plane.add(body);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 1.2), std('#3d8bff'));
    plane.add(wing);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.35, 0.04), std('#3d8bff'));
    tail.position.set(-0.5, 0.18, 0);
    plane.add(tail);
    plane.position.y = 1.1;
    this.plane = add(24, plane, 0, 0);
    this.planeBase = this.plane.position.clone();
    // 출발: 화살표
    const arrow = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 0.25), std('#ff7043'));
    arrow.add(shaft);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.45, 3), std('#ff7043'));
    head.rotation.z = Math.PI / 2; head.position.x = -0.6;
    arrow.add(head);
    arrow.position.y = 0.1;
    add(0, arrow, -0.1, -0.85);
  }

  buildDice() {
    const mats = FACE_VALUES.map((n) => toonMat({ map: diceFaceTexture(n), roughness: 0.35 }));
    this.dice = [0, 1].map((k) => {
      const geo = new RoundedBoxGeometry(0.9, 0.9, 0.9, 4, 0.14);
      const m = new THREE.Mesh(geo, mats);
      m.castShadow = true;
      m.position.set(k ? 0.8 : -0.8, 0.45 + 0.05, -0.4);
      this.scene.add(m);
      return m;
    });
  }

  async rollDice(d1, d2) {
    this.animating++;
    const vals = [d1, d2];
    const start = this.dice.map((m) => m.quaternion.clone());
    const spin = this.dice.map(() => new THREE.Vector3(Math.random() * 20 + 10, Math.random() * 20 + 10, Math.random() * 20 + 10));
    const finals = vals.map((v) => {
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.8);
      return yaw.multiply(FACE_UP[v].clone());
    });
    const dur = 700;
    const t0 = performance.now();
    await new Promise((res) => {
      const step = () => {
        const t = Math.min(1, (performance.now() - t0) / dur);
        this.dice.forEach((m, k) => {
          const x = (k ? 0.8 : -0.8) + Math.sin(t * Math.PI) * (k ? 0.6 : -0.6);
          m.position.set(x, 0.5 + Math.abs(Math.sin(t * Math.PI * 3)) * (1 - t) * 2.2, -0.4 + Math.sin(t * Math.PI * 2) * 0.4);
          if (t < 0.7) {
            const e = new THREE.Euler(spin[k].x * t, spin[k].y * t, spin[k].z * t);
            m.quaternion.setFromEuler(e).premultiply(start[k]);
          } else {
            const u = ease((t - 0.7) / 0.3);
            const e = new THREE.Euler(spin[k].x * 0.7, spin[k].y * 0.7, spin[k].z * 0.7);
            const from = new THREE.Quaternion().setFromEuler(e).premultiply(start[k]);
            m.quaternion.slerpQuaternions(from, finals[k], u);
          }
        });
        if (t < 1) requestAnimationFrame(step); else res();
      };
      step();
    });
    this.dice.forEach((m, k) => { m.quaternion.copy(finals[k]); m.position.set(k ? 0.8 : -0.8, 0.5, -0.4); });
    if (d1 === d2) this.burst(new THREE.Vector3(0, 1, -0.4), ['#ffd54f', '#ff4d6d', '#3d8bff'], 40);
    await sleep(100);
    this.animating--;
  }

  // ---------- 말 ----------
  makePawn(color, char) {
    const g = new THREE.Group();
    const ch = makeCharacter(char, color);
    g.add(ch);
    // 현재 차례 표시: 머리 위 통통 튀는 별
    const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), new THREE.MeshBasicMaterial({ color: '#ffe14d' }));
    marker.position.y = 1.35; marker.visible = false;
    g.add(marker);
    g.userData.marker = marker;
    g.userData.ch = ch;
    g.scale.setScalar(0.78);
    return g;
  }

  pawnSpot(i, slot) {
    const g = tileGeom(i);
    const off = [[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]][slot % 4];
    const sc = g.corner ? 1.4 : 1;
    return new THREE.Vector3(g.x + off[0] * sc, TILE_H, g.z + off[1] * sc);
  }

  syncPlayers(players, current) {
    players.forEach((p) => {
      let pawn = this.pawns.get(p.id);
      if (!pawn) {
        pawn = this.makePawn(p.color, p.char);
        pawn.userData.slot = p.idx;
        this.scene.add(pawn);
        this.pawns.set(p.id, pawn);
        pawn.position.copy(this.pawnSpot(p.pos, p.idx));
        this.pawnPos.set(p.id, p.pos);
      }
      pawn.visible = p.alive;
      pawn.userData.marker.visible = p.id === current;
      if (!this.animating && this.pawnPos.get(p.id) !== p.pos) {
        pawn.position.copy(this.pawnSpot(p.pos, p.idx));
        this.pawnPos.set(p.id, p.pos);
      }
    });
  }

  async movePawn(pid, path) {
    const pawn = this.pawns.get(pid);
    if (!pawn) return;
    this.animating++;
    const slot = pawn.userData.slot;
    for (const i of path) {
      const from = pawn.position.clone();
      const to = this.pawnSpot(i, slot);
      pawn.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
      const ch = pawn.userData.ch;
      await this.tween(145, (t) => {
        pawn.position.lerpVectors(from, to, t);
        pawn.position.y = TILE_H + Math.sin(t * Math.PI) * 0.75;
        const st = Math.sin(t * Math.PI);
        ch.scale.set(1 - st * 0.12, 1 + st * 0.22, 1 - st * 0.12);
      });
      this.pawnPos.set(pid, i);
      this.bounceTile(i);
      this.tween(80, (t) => { const q = Math.sin(t * Math.PI); ch.scale.set(1 + q * 0.2, 1 - q * 0.25, 1 + q * 0.2); });
    }
    this.animating--;
  }

  async jumpPawn(pid, to) {
    const pawn = this.pawns.get(pid);
    if (!pawn) return;
    this.animating++;
    const from = pawn.position.clone();
    const dest = this.pawnSpot(to, pawn.userData.slot);
    await this.tween(430, (t) => {
      pawn.position.lerpVectors(from, dest, ease(t));
      pawn.position.y = TILE_H + Math.sin(t * Math.PI) * 4;
      pawn.rotation.y = t * Math.PI * 4;
    });
    pawn.rotation.y = 0;
    this.pawnPos.set(pid, to);
    const ch = pawn.userData.ch;
    await this.tween(180, (t) => { const q = Math.sin(t * Math.PI) * (1 - t); ch.scale.set(1 + q * 0.4, 1 - q * 0.45, 1 + q * 0.4); });
    ch.scale.set(1, 1, 1);
    this.animating--;
  }

  bounceTile(i) {
    const m = this.tileObjs[i].mesh;
    this.tween(180, (t) => { m.position.y = TILE_H / 2 - Math.sin(t * Math.PI) * 0.08; });
  }

  tween(ms, fn) {
    return new Promise((res) => {
      const t0 = performance.now();
      const step = () => {
        const t = Math.min(1, (performance.now() - t0) / ms);
        fn(t);
        if (t < 1) requestAnimationFrame(step); else res();
      };
      step();
    });
  }

  // ---------- 건물 ----------
  makeBuildings(b, st, color, g) {
    const grp = new THREE.Group();
    const own = toonMat({ color, roughness: 0.5 });
    const white = toonMat({ color: '#ffffff', roughness: 0.6 });
    const glass = toonMat({ color: '#bfe6ff', roughness: 0.1, metalness: 0.4 });
    // 건물은 안쪽(보드 중앙 쪽) 절반에 배치
    const o = OUT[g.side];
    const inward = new THREE.Vector3(-o[0], 0, -o[1]).multiplyScalar(g.corner ? 0 : 0.45);
    const lateral = new THREE.Vector3(o[1], 0, -o[0]); // 변 방향
    // 깃발
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.9, 6), white);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.02), own);
    const fp = new THREE.Vector3(o[0], 0, o[1]).multiplyScalar(0.55).add(lateral.clone().multiplyScalar(0.5));
    pole.position.copy(fp).setY(0.45);
    flag.position.copy(fp).setY(0.78).add(new THREE.Vector3(0.16, 0, 0));
    grp.add(pole, flag);
    if (b.type === 'tourist') {
      // 관람차
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.04, 8, 20), own);
      wheel.position.copy(inward).setY(0.5);
      wheel.lookAt(wheel.position.clone().add(new THREE.Vector3(o[0], 0, o[1])));
      const legs = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 3), white);
      legs.position.copy(inward).setY(0.25);
      grp.add(wheel, legs);
      grp.userData.spin = wheel;
      return grp;
    }
    if (st.level === 5) {
      const gold = toonMat({ color: '#ffd54f', metalness: 0.8, roughness: 0.25, emissive: '#5a3d00', emissiveIntensity: 0.4 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.2, 20), own);
      base.position.copy(inward).setY(0.1);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.3, 1.5, 12), gold);
      tower.position.copy(inward).setY(0.95);
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 12), gold);
      top.position.copy(inward).setY(1.95);
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), new THREE.MeshBasicMaterial({ color: '#fff59d' }));
      star.position.copy(inward).setY(2.35);
      grp.add(base, tower, top, star);
      grp.userData.spin = star;
      return grp;
    }
    const slots = [-0.45, 0, 0.45];
    const at = (k) => inward.clone().add(lateral.clone().multiplyScalar(slots[k]));
    if (st.level >= 2) { // 별장
      const house = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.32), white);
      house.position.copy(at(0)).setY(0.13);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.24, 4), own);
      roof.position.copy(at(0)).setY(0.38); roof.rotation.y = Math.PI / 4;
      grp.add(house, roof);
    }
    if (st.level >= 3) { // 빌딩
      const bld = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.7, 0.3), own);
      bld.position.copy(at(1)).setY(0.35);
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.5, 0.2), glass);
      win.position.copy(at(1)).setY(0.38);
      grp.add(bld, win);
    }
    if (st.level >= 4) { // 호텔
      const h1 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.0, 0.34), white);
      h1.position.copy(at(2)).setY(0.5);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.36), own);
      band.position.copy(at(2)).setY(0.9);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), own);
      dome.position.copy(at(2)).setY(1.0);
      grp.add(h1, band, dome);
    }
    return grp;
  }

  makeFestival() {
    const grp = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.05, 8, 32), new THREE.MeshBasicMaterial({ color: '#ff4081' }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.08;
    grp.add(ring);
    for (let k = 0; k < 10; k++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.015), new THREE.MeshBasicMaterial({ color: ['#ff4d6d', '#ffd54f', '#3d8bff', '#66bb6a', '#ab47bc'][k % 5] }));
      c.userData.phase = Math.random() * Math.PI * 2;
      c.userData.r = 0.3 + Math.random() * 0.4;
      grp.add(c);
    }
    const light = new THREE.PointLight('#ff4081', 4, 3);
    light.position.y = 0.8;
    grp.add(light);
    grp.userData.festival = true;
    return grp;
  }

  updateTiles(tiles, players) {
    const colorOf = Object.fromEntries(players.map((p) => [p.id, p.color]));
    tiles.forEach((st, i) => {
      const o = this.tileObjs[i];
      const key = `${st.owner}|${st.level}|${st.festival}`;
      if (o.key === key) return;
      const prevLevel = o.level || 0;
      o.key = key; o.level = st.level;
      o.holder.clear();
      if (st.owner) {
        o.overlay.material.color.set(colorOf[st.owner] || '#fff');
        o.overlay.material.opacity = 0.32;
        const bld = this.makeBuildings(this.board[i], st, colorOf[st.owner] || '#fff', o.g);
        bld.traverse((m) => { m.castShadow = true; });
        o.holder.add(bld);
        o.spin = bld.userData.spin;
        if (st.level > prevLevel) {
          bld.scale.set(1, 0.01, 1);
          this.tween(450, (t) => bld.scale.set(1, Math.max(0.01, ease(t)), 1));
          if (st.level === 5) this.burst(new THREE.Vector3(o.g.x, 1.5, o.g.z), ['#ffd54f', '#fff59d', '#ffffff'], 60);
        }
      } else {
        o.overlay.material.opacity = 0;
        o.spin = null;
      }
      if (st.festival) o.holder.add(this.makeFestival());
    });
  }

  highlight(tiles) {
    this.highlighted = new Set(tiles || []);
  }

  burst(pos, colors, n = 30) {
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.02), new THREE.MeshBasicMaterial({ color: colors[k % colors.length] }));
      m.position.copy(pos);
      m.userData.v = new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 6 + 2, (Math.random() - 0.5) * 6);
      m.userData.life = 1.4;
      this.scene.add(m);
      this.particles.push(m);
    }
  }

  celebrate(color) {
    for (let k = 0; k < 6; k++) setTimeout(() => this.burst(new THREE.Vector3((Math.random() - 0.5) * 10, 2, (Math.random() - 0.5) * 10), [color, '#ffd54f', '#ffffff'], 50), k * 300);
  }

  tileScreenPos(i) {
    const g = tileGeom(i);
    return this.project(new THREE.Vector3(g.x, 0.8, g.z));
  }
  pawnScreenPos(pid) {
    const p = this.pawns.get(pid);
    if (!p) return null;
    return this.project(p.position.clone().add(new THREE.Vector3(0, 1.5, 0)));
  }
  project(v) {
    v.project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }

  frame() {
    // 미니게임 중에는 렌더링을 멈춰 입력이 버벅이지 않게
    if (this.paused) { this.clock.getDelta(); return; }
    const dt = Math.min(0.05, this.clock.getDelta());
    const time = this.clock.elapsedTime;
    this.controls.update();
    this.globe.rotation.y += dt * 0.3;
    this.clouds.forEach((c) => { c.userData.a += dt * 0.02; c.position.x = Math.cos(c.userData.a) * 26; c.position.z = Math.sin(c.userData.a) * 26; });
    if (this.toilet) this.toilet.children[3].rotation.x = -1.2 + Math.max(0, Math.sin(time * 1.3)) * 0.25;
    if (this.plane) this.plane.position.y = this.planeBase.y + Math.sin(time * 2) * 0.12;
    if (this.balloons) this.balloons.position.y = TILE_H + Math.sin(time * 1.5) * 0.08;
    this.tileObjs.forEach((o, i) => {
      if (o.spin) o.spin.rotation.y += dt * 1.5;
      o.hl.material.opacity = this.highlighted.has(i) ? 0.35 + Math.sin(time * 6) * 0.25 : 0;
      o.holder.children.forEach((c) => {
        if (!c.userData.festival) return;
        c.children.forEach((m) => {
          if (m.userData.r == null) return;
          const a = time * 2 + m.userData.phase;
          m.position.set(Math.cos(a) * m.userData.r, 0.5 + Math.sin(time * 3 + m.userData.phase) * 0.35, Math.sin(a) * m.userData.r);
          m.rotation.x = a * 2;
        });
      });
    });
    this.pawns.forEach((p) => {
      animateCharacter(p.userData.ch, time, dt);
      // 가만히 있을 땐 카메라 쪽을 슬쩍 바라봄
      if (!this.animating) p.rotation.y += (Math.sin(time * 0.7 + p.userData.slot) * 0.4 - p.rotation.y) * Math.min(1, dt * 2);
      const mk = p.userData.marker;
      if (mk.visible) { mk.position.y = 1.35 + Math.abs(Math.sin(time * 4)) * 0.25; mk.rotation.y += dt * 3; }
    });
    for (let k = this.particles.length - 1; k >= 0; k--) {
      const m = this.particles[k];
      m.userData.v.y -= 9 * dt;
      m.position.addScaledVector(m.userData.v, dt);
      m.rotation.x += dt * 8; m.rotation.y += dt * 6;
      m.userData.life -= dt;
      if (m.userData.life <= 0) { this.scene.remove(m); m.geometry.dispose(); this.particles.splice(k, 1); }
    }
    this.renderer.render(this.scene, this.camera);
  }
}
