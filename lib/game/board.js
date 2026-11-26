// 보드 정의 (32칸). 0=출발, 8=무인도, 16=축제, 24=세계여행
// 금액 단위: 만원

export const GROUPS = {
  A: { color: '#8bc34a', name: '집순이 세트' },
  B: { color: '#26c6da', name: '방방 세트' },
  C: { color: '#42a5f5', name: '학교 세트' },
  D: { color: '#7e57c2', name: '직장인의 비애' },
  E: { color: '#ec407a', name: '가족 모임' },
  F: { color: '#ff7043', name: '야식 세트' },
  G: { color: '#fbc02d', name: '부동산 불패' },
  H: { color: '#e53935', name: '우주 프리미엄' },
};

const t = (type, name, extra = {}) => ({ type, name, ...extra });
const city = (name, group, price) => t('city', name, { group, price });
const tour = (name) => t('tourist', name, { price: 100 });
const card = () => t('card', '아무말 카드');

export const BOARD = [
  t('start', '출발'),
  city('방구석', 'A', 50),
  city('편의점', 'A', 60),
  card(),
  tour('한강라면'),
  city('PC방', 'B', 80),
  city('노래방', 'B', 80),
  city('찜질방', 'B', 90),
  t('island', '화장실 감금'),
  city('급식실', 'C', 100),
  city('교무실', 'C', 100),
  city('매점', 'C', 110),
  card(),
  tour('동네놀이터'),
  city('월요일', 'D', 120),
  city('출근길', 'D', 130),
  t('festival', '파티각'),
  city('할머니댁', 'E', 140),
  tour('목욕탕'),
  city('아빠개그', 'E', 140),
  t('minigame', '돌발 미션'),
  city('엄마잔소리', 'E', 150),
  city('치킨집', 'F', 160),
  city('마라탕집', 'F', 170),
  t('travel', '순간이동'),
  city('강남', 'G', 180),
  card(),
  city('판교', 'G', 180),
  city('여의도', 'G', 190),
  t('tax', '통장털림'),
  tour('화성'),
  city('달나라', 'H', 220),
];
BOARD.forEach((b, i) => { b.i = i; if (b.group) b.groupColor = GROUPS[b.group].color; });

// 레벨: 0 없음, 1 땅, 2 별장, 3 빌딩, 4 호텔, 5 랜드마크
export const LEVEL_NAMES = ['', '땅', '별장', '빌딩', '호텔', '랜드마크'];
export const BUILD_COST_MULT = [0, 1.0, 0.5, 1.0, 1.5, 2.0]; // 해당 레벨로 올리는 비용 (도시 가격 대비)
export const TOLL_MULT = [0, 0.3, 1.2, 3.0, 5.5, 9.0];        // 해당 레벨에서의 통행료 (도시 가격 대비)

export const CARDS = [
  { id: 'angel', name: '엄마 카드', desc: '엄마가 대신 내줌! 다음 통행료 1회 면제 (보관)', w: 2 },
  { id: 'discount', name: '단골 쿠폰', desc: '사장님이 반값 해줌. 다음 통행료 50% 할인 (보관)', w: 2 },
  { id: 'escape', name: '비상 휴지', desc: '화장실 감금 즉시 탈출 (보관)', w: 2 },
  { id: 'bonus', name: '길바닥 복권', desc: '주운 복권이 당첨됐다! +200만', w: 2 },
  { id: 'donate', name: '새벽 충동구매', desc: '새벽 2시 쇼핑앱의 유혹... -100만', w: 1 },
  { id: 'gostart', name: '칼퇴 각', desc: '출발 칸으로 순간 귀가', w: 1 },
  { id: 'goisland', name: '급똥', desc: '갑자기 배가...! 화장실로 직행', w: 1 },
  { id: 'gotravel', name: '포탈 발견', desc: '순간이동 칸으로 슝', w: 1 },
  { id: 'festival', name: '파티 각', desc: '내 땅 하나에서 파티 개최 (통행료 2배)', w: 1 },
  { id: 'back3', name: '문워크', desc: '뒤로 3칸 스르륵~', w: 1 },
  { id: 'forcesell', name: '건물주 갑질', desc: '상대 땅 하나 강제 매각 (랜드마크 제외)', w: 1 },
  { id: 'typhoon', name: '중2병 강림', desc: '무작위 상대 건물 1단계가 흑염룡에게 먹힘', w: 1 },
  { id: 'birthday', name: '셀프 생일파티', desc: '오늘 내 생일임 (아님). 모두에게 축하금 50만씩!', w: 1 },
  { id: 'dripfail', name: '아재개그 대실패', desc: '분위기 싸해짐... 위로금 -50만', w: 1 },
  { id: 'mission', name: '미션 발령', desc: '갑자기 미니게임! 잘하면 상금, 못하면 벌금', w: 2 },
];

// 라인(변) 구성: 각 변의 구매 가능한 칸
export const LINES = [
  [1, 2, 4, 5, 6, 7],
  [9, 10, 11, 13, 14, 15],
  [17, 18, 19, 21, 22, 23],
  [25, 27, 28, 30, 31],
];

