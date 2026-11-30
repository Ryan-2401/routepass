// 앱 전체에서 함께 쓰는 데이터 모양(타입) 정의

export type ISO2 = string;

/** 좌표가 확정된 도시 */
export interface Place {
  name: string; // 화면에 보이는 이름 (한국어 우선)
  nameEn: string;
  country: ISO2;
  region?: string; // 주·지역 (여행경보 지역 판정용)
  lat: number;
  lng: number;
  airports: string[]; // 공항 IATA 코드들
  cityCode?: string; // 도시 IATA 코드 (MOW 등)
}

/** 사용자 입력 */
export interface TripRequest {
  cities: {
    name: string;
    country?: ISO2; // 화면에서 고른 나라
    days?: number;
    geo?: { nameEn: string; lat: number; lng: number; region?: string }; // 직접 입력한 도시를 브라우저에서 찾은 결과
  }[]; // 방문 순서대로
  startDate: string; // YYYY-MM-DD (인천 출발일)
  totalDays?: number; // 도시별 일수를 비웠을 때 AI가 나눌 전체 일수
  budgetKRW: number; // 1인 총예산 (항공·교통·숙박·식비 포함)
  budgetToleranceKRW: number; // 허용 범위 ±
  lodgingClass: LodgingClass; // 숙소 등급 선호
  mealBudgetKRW: number; // 1인 1끼 식비 상한 (미슐랭이면 15만 원 이상)
  interests: string[];
  travelers: number;
}

export type LodgingClass = "any" | "hostel" | "3" | "4" | "5";

export type TransportMode = "flight" | "train" | "bus" | "ferry" | "car" | "walk";

/** AI가 제안한 구간 이동 수단 (아직 검증 전) */
export interface TransportCandidate {
  id: string;
  mode: TransportMode;
  description: string; // 예: "탈린 버스터미널 → 나르바 → 도보 국경 통과 → 상트"
  operatorHint?: string; // 예: "Lux Express"
  estDurationMin?: number; // AI 추정
  estPriceKRW?: number; // AI 추정
  borderCrossing?: boolean;
  notes?: string;
  localQuery?: string; // 현지 포털에서 운행 여부를 찾을 현지어 검색어 (AI 작성, 코드가 문자 확인)
}

export interface Leg {
  index: number;
  from: Place;
  to: Place;
  date: string; // 이동일
  distanceKm: number;
  candidates: TransportCandidate[];
}

export interface DayItem {
  slot: "오전" | "점심" | "오후" | "저녁" | "밤";
  title: string;
  kind: "sight" | "food" | "move" | "rest";
  note?: string;
  placeEn?: string; // 명소의 현지·영어 이름 (지도에서 찾을 때 사용)
  time?: string; // 시작 시각 "HH:MM" (AI 제안)
  durationMin?: number; // 머무는 시간 (AI 제안)
  desc?: string; // 무엇을 보고 하는지 2~3문장
  tips?: string[]; // 예약·줄·복장 같은 실용 팁
  costKRW?: number; // 1인 입장료 추정 (AI 추정)
  menu?: string[]; // 식사: 먹어볼 대표 메뉴
  closedDays?: string[]; // 정기 휴무 요일 ("월"~"일", AI가 확실할 때만)
  moveNext?: string; // 다음 장소까지 이동 방법 (AI 제안)
  warning?: string; // 코드 검사 결과 (예: 이 날은 휴무 요일)
}

export interface DayPlan {
  date: string;
  theme: string;
  items: DayItem[];
  intro?: string; // 오늘 동선의 흐름과 이유
  area?: string; // 주로 다니는 지역
}

export interface CityStay {
  place: Place;
  arrive: string; // 도착일
  depart: string; // 출발일
  nights: number;
  summary: string;
  days: DayPlan[];
  estDailyCostKRW?: number; // AI 추정: 1인 하루 숙박·식사·입장료 (구버전 호환)
  estLodgingPerNightKRW?: number; // AI 추정: 1박 숙소비 (1인 기준)
  estOtherPerDayKRW?: number; // AI 추정: 하루 입장료·시내교통
  local?: { name: string; foodQuery?: string; sightQuery?: string }; // 현지어 도시 이름과 현지 포털 검색어
  failed?: boolean; // AI 일정 생성 실패 (화면에서 이 도시만 다시 만들기)
}

export interface GatewayInfo {
  city: string;
  hasDirect: boolean; // 인천 직항(운항 중)이 있는지
  suspendedDirect: boolean; // 노선표에 있지만 운휴인지
  nearest: { city: string; iata: string; country: ISO2; distanceKm: number; hub?: boolean }[];
}

export interface Plan {
  mode: "live" | "demo";
  request: TripRequest;
  origin: Place; // 서울(인천)
  stays: CityStay[];
  legs: Leg[]; // 인천→첫 도시, …, 마지막 도시→인천
  gateways: GatewayInfo[];
  tips: string[];
  generatedBy: string; // 모델 이름 또는 "demo"
  validation: string[]; // AI 결과를 코드가 고친/거부한 기록
}

/* ---------- 교통편 검증 ---------- */

export type VerifyStatus = "operating" | "conditional" | "changed" | "suspended" | "unknown";

export interface SourceRef {
  title: string;
  url: string;
  date?: string;
}

export interface VerifyResult {
  legIndex: number;
  candidateId: string;
  status: VerifyStatus;
  summary: string;
  sources: SourceRef[];
  method: "knowledge-base" | "search+ai" | "none";
  checkedAt: string;
  rejectedUrls?: string[]; // AI가 검색 결과에 없는 URL을 댄 경우 (환각 차단 기록)
  searchedWith?: string[]; // 예: ["영어 웹 검색", "Yandex · 러시아어"]
}

/* ---------- 항공 ---------- */

export interface FlightSegment {
  from: string;
  to: string;
  departAt?: string;
  arriveAt?: string;
  airline?: string;
  flightNumber?: string;
}

export interface FlightOption {
  id: string;
  source: "serpapi" | "travelpayouts" | "sample";
  priceKRW: number;
  durationMin?: number;
  stops: number;
  via: string[]; // 환승 공항
  segments: FlightSegment[];
  airlines: string[];
  departAt?: string;
  bookingLink?: string;
  cached: boolean; // 캐시 가격이면 true (실시간 아님)
  fetchedAt: string;
}

export interface FlightSearchResult {
  from: string[];
  to: string[];
  date: string;
  options: FlightOption[];
  sourcesTried: { source: string; ok: boolean; message?: string }[];
  searchUrl: string; // 사용자가 직접 확인할 수 있는 Google Flights 링크
}

/* ---------- 출입국 ---------- */

export type CheckLevel = "block" | "warn" | "info" | "ok";

export interface EntryCheck {
  level: CheckLevel;
  country?: ISO2;
  title: string;
  detail: string;
  sources?: SourceRef[];
}

/* ---------- 식당 ---------- */

export interface Restaurant {
  osmId: string;
  name: string;
  cuisine?: string;
  lat: number;
  lng: number;
  openingHours?: string;
  website?: string;
  osmUrl: string;
  reason?: string;
}

/* ---------- 장소 고르기 (숙소·식당·명소) ---------- */

export type PlaceKind = "hotel" | "restaurant" | "sight";

export interface PlaceOption {
  id: string;
  kind: PlaceKind;
  name: string;
  lat: number;
  lng: number;
  category?: string; // 식당: 현지 전통 / 가성비 / 카페·디저트 / 분위기 좋은 저녁 / 파인다이닝 / 미슐랭 가이드
  priceKRW?: number; // 호텔: 1박 실제 가격 (검색 시점)
  priceNote?: string; // 식당: 가격대 설명 (AI 추정이면 그렇게 표시)
  stars?: number; // 호텔 등급
  rating?: number;
  reviews?: number;
  openingHours?: string; // OpenStreetMap opening_hours 형식
  hoursText?: string; // 사람이 읽는 영업시간 (검색 결과)
  link?: string;
  mapUrl: string;
  source: "google-hotels" | "osm" | "search+ai" | "ai-plan";
  reason?: string;
  special?: { by: string; title: string; url: string }; // 스페셜 픽 출처
}

export interface RouteStop {
  id: string;
  time: string; // HH:MM
  note?: string;
  durationMin?: number; // 머무는 시간 (AI 제안)
  tip?: string; // 실용 팁 (AI 제안)
  move?: string; // 이전 장소(또는 숙소)에서 오는 방법 — 코드가 거리로 계산
  warning?: string; // 영업시간 충돌 등 코드가 찾은 문제
}

export interface DayRoute {
  date: string;
  stops: RouteStop[];
  walkKm: number;
}
