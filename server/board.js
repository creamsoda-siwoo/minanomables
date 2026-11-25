// 보드 정의 (32칸). 0=출발, 8=무인도, 16=축제, 24=세계여행
// 금액 단위: 만원

const GROUPS = {
  A: { color: '#8bc34a', name: '아시아 1' },
  B: { color: '#26c6da', name: '중동·아프리카' },
  C: { color: '#42a5f5', name: '아시아 2' },
  D: { color: '#7e57c2', name: '남미' },
  E: { color: '#ec407a', name: '동유럽' },
  F: { color: '#ff7043', name: '서유럽' },
  G: { color: '#fbc02d', name: '대서양' },
  H: { color: '#e53935', name: '서울' },
};

const t = (type, name, extra = {}) => ({ type, name, ...extra });
const city = (name, group, price) => t('city', name, { group, price });
const tour = (name) => t('tourist', name, { price: 100 });

const BOARD = [
  t('start', '출발'),
  city('방콕', 'A', 50),
  city('베이징', 'A', 60),
  t('card', '행운카드'),
  tour('제주도'),
  city('타이베이', 'B', 80),
  city('두바이', 'B', 80),
  city('카이로', 'B', 90),
  t('island', '무인도'),
  city('발리', 'C', 100),
  city('도쿄', 'C', 100),
  city('시드니', 'C', 110),
  t('card', '행운카드'),
  tour('하와이'),
  city('상파울루', 'D', 120),
  city('퀘벡', 'D', 130),
  t('festival', '축제'),
  city('프라하', 'E', 140),
  tour('푸켓'),
  city('베를린', 'E', 140),
  t('card', '행운카드'),
  city('모스크바', 'E', 150),
  city('제네바', 'F', 160),
  city('로마', 'F', 170),
  t('travel', '세계여행'),
  city('런던', 'G', 180),
  t('card', '행운카드'),
  city('파리', 'G', 180),
  city('뉴욕', 'G', 190),
  t('tax', '국세청'),
  tour('타히티'),
  city('서울', 'H', 220),
];
BOARD.forEach((b, i) => { b.i = i; if (b.group) b.groupColor = GROUPS[b.group].color; });

// 레벨: 0 없음, 1 땅, 2 별장, 3 빌딩, 4 호텔, 5 랜드마크
const LEVEL_NAMES = ['', '땅', '별장', '빌딩', '호텔', '랜드마크'];
const BUILD_COST_MULT = [0, 1.0, 0.5, 1.0, 1.5, 2.0]; // 해당 레벨로 올리는 비용 (도시 가격 대비)
const TOLL_MULT = [0, 0.3, 1.2, 3.0, 5.5, 9.0];        // 해당 레벨에서의 통행료 (도시 가격 대비)

const CARDS = [
  { id: 'angel', name: '천사 카드', desc: '다음 통행료 1회 면제 (보관)', w: 2 },
  { id: 'discount', name: '할인 쿠폰', desc: '다음 통행료 50% 할인 (보관)', w: 2 },
  { id: 'escape', name: '무인도 탈출권', desc: '무인도에서 즉시 탈출 (보관)', w: 2 },
  { id: 'bonus', name: '복권 당첨', desc: '200만 획득!', w: 2 },
  { id: 'donate', name: '자선 기부', desc: '100만을 기부합니다', w: 1 },
  { id: 'gostart', name: '출발지로!', desc: '출발 칸으로 이동해 월급을 받습니다', w: 1 },
  { id: 'goisland', name: '표류', desc: '무인도로 떠내려갑니다', w: 1 },
  { id: 'gotravel', name: '비행기 티켓', desc: '세계여행 칸으로 이동', w: 1 },
  { id: 'festival', name: '축제 개최권', desc: '내 도시 하나에서 축제 개최 (통행료 2배)', w: 1 },
  { id: 'back3', name: '뒤로 3칸', desc: '뒤로 세 칸 이동합니다', w: 1 },
  { id: 'forcesell', name: '강제 매각', desc: '상대 도시 하나를 강제로 매각 (랜드마크 제외)', w: 1 },
  { id: 'typhoon', name: '태풍', desc: '무작위 상대 도시의 건물 1단계 파괴', w: 1 },
];

// 라인(변) 구성: 각 변의 구매 가능한 칸
const LINES = [
  [1, 2, 4, 5, 6, 7],
  [9, 10, 11, 13, 14, 15],
  [17, 18, 19, 21, 22, 23],
  [25, 27, 28, 30, 31],
];

module.exports = { BOARD, GROUPS, LEVEL_NAMES, BUILD_COST_MULT, TOLL_MULT, CARDS, LINES };
