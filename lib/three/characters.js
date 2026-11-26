// 귀여운 3D 캐릭터 (기본 도형으로 만든 오리지널 동물들) + 카툰 셰이딩 재질
import * as THREE from 'three';
import { charOf } from '../game/characters.js';

let _grad;
// 3단계 명암 그라디언트 → 만화 같은 셀 셰이딩
export function gradientMap() {
  if (!_grad) {
    const data = new Uint8Array([90, 90, 90, 255, 180, 180, 180, 255, 255, 255, 255, 255]);
    _grad = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
    _grad.minFilter = THREE.NearestFilter;
    _grad.magFilter = THREE.NearestFilter;
    _grad.generateMipmaps = false;
    _grad.needsUpdate = true;
  }
  return _grad;
}

const matCache = new Map();
export function toon(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshToonMaterial({ color, gradientMap: gradientMap(), ...opts }));
  return matCache.get(key);
}

const sphere = (r, mat, seg = 24) => new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.75)), mat);

/**
 * 캐릭터 생성. 높이 약 1, 발바닥이 y=0.
 * userData: { body, eyes:[], blinkAt, char }
 */
export function makeCharacter(charId, playerColor = '#ff4d6d') {
  const c = charOf(charId);
  const g = new THREE.Group();
  const bodyMat = toon(c.body);
  const dark = toon('#2a2530');
  const white = toon('#ffffff');
  const blushMat = new THREE.MeshBasicMaterial({ color: '#ff8fab', transparent: true, opacity: 0.75 });

  // 몸통 (말랑한 찹쌀떡 모양)
  const body = new THREE.Group();
  const blob = sphere(0.42, bodyMat, 32);
  blob.scale.set(1, 0.9, 0.92);
  blob.position.y = 0.4;
  body.add(blob);

  // 발
  [-1, 1].forEach((s) => {
    const foot = sphere(0.12, c.id === 'chick' || c.id === 'penguin' ? toon('#ff9f43') : toon(shade(c.body, -0.15)), 16);
    foot.scale.set(1.1, 0.55, 1.4);
    foot.position.set(s * 0.17, 0.05, 0.12);
    body.add(foot);
  });

  // 플레이어 색 목도리 (같은 캐릭터여도 구분)
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.07, 12, 32), toon(playerColor));
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 0.2;
  scarf.scale.set(1.05, 1, 1);
  body.add(scarf);
  const tail = sphere(0.08, toon(playerColor), 12);
  tail.position.set(0.2, 0.12, 0.3);
  body.add(tail);

  // 얼굴
  const face = new THREE.Group();
  face.position.set(0, 0.46, 0.36);
  const eyes = [-1, 1].map((s) => {
    const eye = new THREE.Group();
    const ball = sphere(0.065, dark, 16);
    ball.scale.set(0.9, 1.15, 0.6);
    const shine = sphere(0.022, white, 8);
    shine.position.set(0.02, 0.03, 0.035);
    eye.add(ball, shine);
    eye.position.set(s * 0.14, 0, 0);
    face.add(eye);
    return eye;
  });
  [-1, 1].forEach((s) => {
    const blush = new THREE.Mesh(new THREE.CircleGeometry(0.055, 16), blushMat);
    blush.position.set(s * 0.23, -0.07, 0.01);
    blush.scale.y = 0.6;
    blush.rotation.y = s * 0.45;
    face.add(blush);
  });
  // 입 (ω)
  const mouth = new THREE.Group();
  [-1, 1].forEach((s) => {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.009, 6, 12, Math.PI), dark);
    arc.rotation.z = Math.PI;
    arc.position.set(s * 0.028, -0.06, 0.02);
    mouth.add(arc);
  });
  face.add(mouth);
  body.add(face);

  // 캐릭터별 특징
  const extra = (mesh, x, y, z) => { mesh.position.set(x, y, z); body.add(mesh); return mesh; };
  switch (c.id) {
    case 'chick': {
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.12, 12), toon('#ff9f43'));
      beak.rotation.x = Math.PI / 2;
      extra(beak, 0, 0.42, 0.44);
      mouth.visible = false;
      [0, 1, 2].forEach((k) => {
        const tuft = sphere(0.05, bodyMat, 10);
        tuft.scale.set(0.6, 1.6, 0.6);
        tuft.rotation.z = (k - 1) * 0.5;
        extra(tuft, (k - 1) * 0.05, 0.82, 0);
      });
      [-1, 1].forEach((s) => { const w = sphere(0.1, bodyMat, 12); w.scale.set(0.5, 1, 0.9); extra(w, s * 0.4, 0.35, 0); });
      break;
    }
    case 'bunny':
      [-1, 1].forEach((s) => {
        const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.38, 6, 12), bodyMat);
        ear.rotation.z = s * -0.18;
        extra(ear, s * 0.14, 0.95, -0.02);
        const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.28, 4, 8), toon('#ffb3c7'));
        inner.rotation.z = s * -0.18;
        extra(inner, s * 0.145, 0.95, 0.045);
      });
      break;
    case 'bear':
      [-1, 1].forEach((s) => {
        extra(sphere(0.11, bodyMat, 14), s * 0.27, 0.74, -0.02);
        extra(sphere(0.06, toon('#8a5a35'), 10), s * 0.27, 0.74, 0.05);
      });
      extra(sphere(0.09, toon('#f1d3b0'), 14), 0, 0.37, 0.4).scale.set(1.2, 0.8, 0.6);
      break;
    case 'cat':
      [-1, 1].forEach((s) => {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 4), bodyMat);
        ear.rotation.z = s * -0.3;
        extra(ear, s * 0.22, 0.78, 0);
      });
      [0, 1].forEach((k) => {
        const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.025, 6, 24, Math.PI * 0.5), toon('#e08a3c'));
        stripe.rotation.set(Math.PI / 2, 0, Math.PI * 1.25);
        extra(stripe, 0, 0.62 - k * 0.08, -0.02).scale.setScalar(0.7 + k * 0.15);
      });
      break;
    case 'frog':
      eyes.forEach((e, k) => {
        const s = k ? 1 : -1;
        const bump = sphere(0.12, bodyMat, 16);
        extra(bump, s * 0.16, 0.76, 0.12);
        e.parent.remove(e);
        e.position.set(s * 0.16, 0.78, 0.22);
        e.scale.setScalar(1.15);
        e.userData.baseY = 1.15;
        body.add(e);
      });
      mouth.scale.set(2.2, 1.4, 1);
      break;
    case 'pig': {
      const snout = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.06, 20), toon('#ff8fab'));
      snout.rotation.x = Math.PI / 2;
      extra(snout, 0, 0.39, 0.42);
      [-1, 1].forEach((s) => {
        extra(sphere(0.016, dark, 6), s * 0.03, 0.39, 0.455);
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.15, 3), bodyMat);
        ear.rotation.set(0.4, 0, s * -0.5);
        extra(ear, s * 0.24, 0.76, 0);
      });
      mouth.visible = false;
      break;
    }
    case 'penguin': {
      const belly = sphere(0.33, white, 24);
      belly.scale.set(0.95, 0.85, 0.6);
      extra(belly, 0, 0.36, 0.18);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.1, 10), toon('#ff9f43'));
      beak.rotation.x = Math.PI / 2;
      extra(beak, 0, 0.41, 0.44);
      mouth.visible = false;
      eyes.forEach((e) => { e.children[0].material = toon('#111111'); e.position.y += 0.04; });
      [-1, 1].forEach((s) => { const w = sphere(0.11, bodyMat, 12); w.scale.set(0.4, 1.2, 0.8); w.rotation.z = s * 0.3; extra(w, s * 0.42, 0.33, 0); });
      break;
    }
    case 'ghost': {
      // 물결 치마 + 메롱
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const lobe = sphere(0.1, bodyMat, 12);
        extra(lobe, Math.cos(a) * 0.3, 0.1, Math.sin(a) * 0.3);
      }
      const tongue = sphere(0.045, toon('#ff6b81'), 10);
      tongue.scale.set(1, 0.7, 0.5);
      extra(tongue, 0, 0.36, 0.41);
      body.children.forEach((m) => { if (m.material && m.material.color && m.material !== bodyMat && m.geometry.type === 'SphereGeometry' && m.position.y < 0.1) m.visible = false; });
      blob.material = toon(c.body, { transparent: true, opacity: 0.92 });
      break;
    }
  }

  g.add(body);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { body, eyes, blinkAt: 1 + Math.random() * 3, char: c.id };
  return g;
}

// 매 프레임 호출: 눈 깜빡임 + 숨쉬기
export function animateCharacter(ch, time, dt, opts = {}) {
  const u = ch.userData;
  if (!u || !u.body) return;
  u.blinkAt -= dt;
  const blink = u.blinkAt < 0 ? 0.1 : 1;
  if (u.blinkAt < -0.12) u.blinkAt = 2 + Math.random() * 3;
  u.eyes.forEach((e) => { e.scale.y = blink * (e.userData.baseY || 1); });
  if (!opts.still) {
    const breathe = 1 + Math.sin(time * 3 + ch.id) * 0.03;
    u.body.scale.set(1 / Math.sqrt(breathe), breathe, 1 / Math.sqrt(breathe));
  }
}

function shade(hex, amt) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + amt)));
  return '#' + c.getHexString();
}
