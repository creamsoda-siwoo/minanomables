// 캐릭터 목록 (서버·클라이언트 공용 데이터). 3D 모양은 lib/three/characters.js
export const CHARACTERS = [
  { id: 'chick', name: '삐약이', emoji: '🐥', body: '#ffd84d', desc: '세상 해맑은 병아리', skill: '월급 +50만 (병아리 성과급)' },
  { id: 'bunny', name: '토깽이', emoji: '🐰', body: '#fff3f6', desc: '귀가 너무 길어서 불편함', skill: '12% 확률로 주사위가 더블로 변신' },
  { id: 'bear', name: '곰돌쓰', emoji: '🐻', body: '#c98f5a', desc: '꿀보다 마라탕파', skill: '내 땅 통행료 +10%' },
  { id: 'cat', name: '냥아치', emoji: '🐱', body: '#ffb86b', desc: '통행료 받을 때만 애교', skill: '통행료 낼 때 10% 할인' },
  { id: 'frog', name: '개굴맨', emoji: '🐸', body: '#7ed957', desc: '눈이 머리 위에 있음', skill: '화장실 감금 2턴만' },
  { id: 'pig', name: '꿀꿀이', emoji: '🐷', body: '#ffb3c7', desc: '식비로 파산 예정', skill: '미니게임 상금 1.5배' },
  { id: 'penguin', name: '뒤뚱이', emoji: '🐧', body: '#3f4a63', desc: '화장실 감금 전문', skill: '건설비 10% 할인' },
  { id: 'ghost', name: '유령씨', emoji: '👻', body: '#f4f6ff', desc: '파산해도 안 죽음 (이미 죽음)', skill: '땅 강탈당할 때 30% 확률로 저주로 방어' },
];
export const CHAR_IDS = CHARACTERS.map((c) => c.id);
export const charOf = (id) => CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
