import { sha256Hex } from './sha256.js';

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 저장 불가 환경 */ } },
};
export { store };

// 비밀 토큰은 이 브라우저에만 저장. 다른 사람에게 보이는 ID는 토큰의 해시입니다.
export function getSession() {
  let token = store.get('dwt-token');
  if (!token || token.length < 16) {
    const rnd = new Uint8Array(24);
    (globalThis.crypto || window.msCrypto).getRandomValues(rnd);
    token = Array.from(rnd, (b) => b.toString(16).padStart(2, '0')).join('');
    store.set('dwt-token', token);
  }
  return { token, pid: sha256Hex('dwt:' + token).slice(0, 24) };
}
