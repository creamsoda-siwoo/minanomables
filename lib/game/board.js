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

// rarity: common(일반) / rare(레어) / legend(전설) — 전설일수록 잘 안 나옴
export const CARDS = [
  { id: 'angel', name: '엄마 카드', desc: '"이번 한 번만이다" 엄마가 다음 통행료를 대신 내줌 (보관)', w: 2, rarity: 'rare' },
  { id: 'discount', name: '단골 쿠폰', desc: '사장님: "또 왔네?" 다음 통행료 반값 (보관)', w: 2, rarity: 'common' },
  { id: 'escape', name: '비상 휴지', desc: '딱 한 칸 남은 소중한 휴지. 화장실 감금 즉시 탈출 (보관)', w: 2, rarity: 'common' },
  { id: 'bonus', name: '길바닥 복권', desc: '발에 걸린 복권을 주웠는데... 당첨?! +200만', w: 2, rarity: 'rare' },
  { id: 'donate', name: '새벽 충동구매', desc: '새벽 2시, 정신 차려보니 결제 완료... -100만 (잭팟행)', w: 1, rarity: 'common' },
  { id: 'gostart', name: '칼퇴 각', desc: '"먼저 들어가보겠습니다~" 출발 칸으로 순간 귀가', w: 1, rarity: 'common' },
  { id: 'goisland', name: '급똥', desc: '배에서 천둥소리가 난다... 화장실로 전력질주', w: 1, rarity: 'common' },
  { id: 'gotravel', name: '포탈 발견', desc: '방 구석 먼지 사이에서 포탈 발견. 순간이동 칸으로 슝', w: 1, rarity: 'common' },
  { id: 'festival', name: '파티 각', desc: '"오늘 내가 쏜다 (말로만)" 내 땅 하나 통행료 2배', w: 1, rarity: 'rare' },
  { id: 'back3', name: '문워크', desc: '자신감 넘치는 문워크로 뒤로 3칸 스르륵~', w: 1, rarity: 'common' },
  { id: 'forcesell', name: '건물주 갑질', desc: '"계약 만료입니다^^" 상대 땅 하나 강제 매각 (랜드마크 제외)', w: 1, rarity: 'rare' },
  { id: 'typhoon', name: '중2병 강림', desc: '봉인된 흑염룡이 깨어나 상대 건물 한 층을 먹어버림', w: 1, rarity: 'common' },
  { id: 'birthday', name: '셀프 생일파티', desc: '오늘 내 생일임 (아님). 모두에게 축하금 50만씩 걷기', w: 1, rarity: 'rare' },
  { id: 'dripfail', name: '아재개그 대실패', desc: '"세상에서 제일 뜨거운 과일은?" ...정적. 위로금 -50만', w: 1, rarity: 'common' },
  { id: 'mission', name: '미션 발령', desc: '갑자기 미니게임! 잘하면 상금, 못하면 벌금', w: 2, rarity: 'common' },
  // ---- 신규 병맛 카드 ----
  { id: 'swap', name: '인생 체인지', desc: '눈 떠보니 다른 사람 자리에 서 있다. 무작위 상대와 위치 교환', w: 1, rarity: 'rare' },
  { id: 'cashswap', name: '통장 바꿔치기', desc: '은행 전산 오류?! 무작위 상대와 현금을 통째로 교환', w: 0.4, rarity: 'legend' },
  { id: 'pigeon', name: '비둘기 똥 맞음', desc: '머리에 철퍽. 세탁비 -30만... 근데 길조라서 한 번 더 굴림', w: 1, rarity: 'common' },
  { id: 'sleep', name: '알람 5개 무시', desc: '늦잠 확정. 다음 턴을 통째로 날림 😴', w: 1, rarity: 'common' },
  { id: 'wifi', name: '와이파이 끊김', desc: '로딩 중... 정신 차려보니 아무 칸에 랜덤 순간이동', w: 1, rarity: 'common' },
  { id: 'refund', name: '연말정산 대박', desc: '13월의 월급! 잭팟의 절반을 가져감', w: 0.8, rarity: 'rare' },
  { id: 'robin', name: '로빈후드 빙의', desc: '현금 제일 많은 사람에게서 100만 슬쩍 (정의 구현)', w: 1, rarity: 'rare' },
  { id: 'title', name: '개명 신청', desc: '구청에서 이상한 칭호를 붙여줌. 게임 끝날 때까지 유지', w: 1, rarity: 'common' },
  { id: 'mirror', name: '반사 거울', desc: '"반사!" 다음 통행료를 오히려 땅 주인이 나한테 냄 (보관)', w: 0.6, rarity: 'legend' },
  { id: 'noise', name: '층간소음 민원', desc: '아랫집 민원 폭탄. 내 건물 한 층 자진 철거 ㅠㅠ', w: 1, rarity: 'common' },
];
export const TITLES = ['흑염룡', '킹갓제너럴', '텅장러', '주사위의 신(자칭)', '월요병 환자', '마라탕 중독', '알람 무시왕', '인간 계산기', '화장실 VIP', '부동산 꿈나무', '아재개그 장인', '우주 대스타'];

// 라인(변) 구성: 각 변의 구매 가능한 칸
export const LINES = [
  [1, 2, 4, 5, 6, 7],
  [9, 10, 11, 13, 14, 15],
  [17, 18, 19, 21, 22, 23],
  [25, 27, 28, 30, 31],
];

