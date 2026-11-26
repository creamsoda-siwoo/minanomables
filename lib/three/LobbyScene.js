// 로비/대기실용 작은 3D 무대: 캐릭터들이 무대 위에서 통통 튐
import * as THREE from 'three';
import { makeCharacter, animateCharacter, toon } from './characters.js';

function labelSprite(text, color, ready) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 96;
  const ctx = cv.getContext('2d');
  ctx.font = 'bold 34px "Noto Sans KR", sans-serif';
  const label = (ready ? '✅ ' : '') + text;
  const w = Math.min(248, ctx.measureText(label).width + 32);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.roundRect((256 - w) / 2, 18, w, 56, 28);
  ctx.fill();
  ctx.lineWidth = 5; ctx.strokeStyle = color; ctx.stroke();
  ctx.fillStyle = '#2a2530';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 47, 230);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(1.6, 0.6, 1);
  return sp;
}

export class LobbyScene {
  constructor(container) {
    this.container = container;
    this.items = [];
    this.key = '';
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.matchMedia('(pointer: coarse)').matches ? 1.5 : 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    this.camera.position.set(0, 2.2, 6.2);
    this.camera.lookAt(0, 0.6, 0);

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#ffd6e7', 1.5));
    const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
    sun.position.set(3, 6, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
    this.scene.add(sun);

    // 무대
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.2, 0.35, 48), toon('#ffe3ee'));
    stage.position.y = -0.18;
    stage.receiveShadow = true;
    this.scene.add(stage);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(3.05, 0.09, 12, 64), toon('#ff8fab'));
    rim.rotation.x = Math.PI / 2;
    this.scene.add(rim);
    // 떠다니는 주사위
    this.floaters = [];
    for (let k = 0; k < 6; k++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 0.35), toon(['#ffd84d', '#7ed957', '#8ec5ff', '#ffb3c7', '#c8a2ff', '#ffb86b'][k]));
      const a = (k / 6) * Math.PI * 2;
      m.position.set(Math.cos(a) * 3.6, 1 + (k % 3) * 0.6, Math.sin(a) * 1.5 - 1.5);
      m.userData.seed = k;
      this.scene.add(m);
      this.floaters.push(m);
    }

    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this._ro = new ResizeObserver(this._onResize);
    this._ro.observe(container);
    this.resize();
    this.clock = new THREE.Clock();
    renderer.setAnimationLoop(() => this.frame());
  }

  resize() {
    const w = this.container.clientWidth || 300, h = this.container.clientHeight || 200;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** list: [{ id, char, color, name, ready, me }] */
  setLineup(list) {
    const key = JSON.stringify(list.map((p) => [p.id, p.char, p.color, p.name, p.ready, p.me]));
    if (key === this.key) return;
    const old = new Map(this.items.map((it) => [it.id, it]));
    this.key = key;
    this.items.forEach((it) => this.scene.remove(it.group));
    const n = list.length;
    const gap = n > 1 ? Math.min(1.5, 4.2 / (n - 1)) : 0;
    this.items = list.map((p, k) => {
      const prev = old.get(p.id);
      const group = new THREE.Group();
      const ch = makeCharacter(p.char, p.color);
      ch.scale.setScalar(n === 1 ? 1.6 : 1.15);
      group.add(ch);
      if (p.name) {
        const lb = labelSprite(p.name, p.color, p.ready);
        lb.position.y = n === 1 ? 2.0 : 1.6;
        group.add(lb);
      }
      group.position.x = (k - (n - 1) / 2) * gap;
      this.scene.add(group);
      // 새로 들어온 캐릭터는 하늘에서 뿅
      const fresh = !prev || prev.char !== p.char;
      return { id: p.id, group, ch, me: p.me, drop: fresh ? 1 : 0, seed: k * 1.3 };
    });
  }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    this.items.forEach((it) => {
      animateCharacter(it.ch, t, dt);
      if (it.drop > 0) it.drop = Math.max(0, it.drop - dt * 2.2);
      const hop = Math.max(0, Math.sin(t * (it.me ? 4 : 2.4) + it.seed)) * (it.me ? 0.35 : 0.15);
      it.ch.position.y = hop + it.drop * it.drop * 4;
      it.ch.rotation.y = Math.sin(t * 0.8 + it.seed) * 0.35;
    });
    this.floaters.forEach((m) => {
      m.rotation.x += dt * 0.6; m.rotation.y += dt * 0.8;
      m.position.y += Math.sin(t * 1.5 + m.userData.seed) * 0.003;
    });
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this._onResize);
    this._ro.disconnect();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
