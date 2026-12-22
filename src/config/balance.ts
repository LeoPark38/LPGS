import type { WeaponId } from '../logic/types';

// 게임 수치는 모두 이 파일에서 조정한다.
export const WORLD_W = 2400, WORLD_H = 720; // 맵 크기. 화면보다 넓어서 좌우로 끌어 본다
export const UI_W = 1280;            // 화면 배치(layout.ts)의 기준 폭 = 화면에 보이는 최소 폭
export const GRAVITY = 400;          // px/s²
export const POWER_TO_SPEED = 10;    // power 100 → 1000 px/s
export const WIND_MAX = 10;          // 바람 세기 -10~10 (정수)
export const WIND_STEP = 2;          // 한 턴에 바뀌는 바람의 최대 크기 (지난번 결과를 보고 고쳐 쏠 수 있게 조금씩만)
export const WIND_ACCEL = 8;         // 바람 1당 수평 가속 px/s²
/** 힘을 모으는 동안 보여 주는 예상 궤적: 전체 비행의 앞쪽 이만큼만 (착탄 지점은 숨긴다) */
export const PREVIEW_PART = 0.5;
export const SIM_DT = 1 / 60;
export const SIM_MAX_STEPS = 60 * 12;
export const SIM_SUBSTEPS = 4;       // 한 스텝 사이를 나눠 충돌 검사 (빠른 포탄이 얇은 벽·탱크를 통과하지 않게)
export const TANK_RADIUS = 16;
export const MAX_HP = 100;
export const FUEL_MAX = 160;         // 턴당 이동 가능 px
export const MOVE_SPEED = 90;        // px/s
export const MAX_CLIMB_PX = 6;       // 이동 중 1px 옆으로 갈 때 오를 수 있는 최대 높이
export const MAX_STEP_DROP_PX = 20;  // 이동 중 1px 옆으로 갈 때 내려갈 수 있는 최대 높이 (넘으면 멈춤)
export const TURN_SECONDS = 30;
export const MIN_POWER = 5;
export const GAUGE_CYCLE_SEC = 3;    // [발사]를 누르고 있을 때 힘 게이지가 최소→최대까지 차는 시간 (이후 다시 줄어듦)
export const FALL_SAFE_PX = 20;
export const FALL_DMG_PER_PX = 0.25;
// 시작 위치: 각 범위(WORLD_W 비율) 안에서 두 탱크의 지면 높이가 가장 비슷한 열을 고른다.
export const SPAWN_RANGES: [[number, number], [number, number]] = [[0.14, 0.26], [0.74, 0.86]];
export const SPAWN_PREFERRED = [0.20, 0.80]; // 높이가 비슷하면 이 위치에 가까운 쪽을 고름
export const SPAWN_MAX_HEIGHT_DIFF = 40;     // 두 시작 지점 높이 차 최대 px (넘으면 지형을 보정)
export const SPAWN_FLAT_PX = 24;             // 시작 지점 좌우 평탄 구간
export const SPAWN_BLEND_PX = 24;            // 평탄 구간 바깥으로 이어 붙이는 구간

export const WEAPONS: Record<WeaponId, { name: string; desc: string; damage: number; radius: number; carve: number; ammo: number }> = {
  basic: { name: '기본탄', desc: '무제한으로 쏠 수 있는 기본 포탄', damage: 30, radius: 55, carve: 40, ammo: -1 },
  blast: { name: '폭발탄', desc: '넓게 터져서 빗맞아도 피해가 커요 (판당 2발)', damage: 40, radius: 100, carve: 58, ammo: 2 },
  drill: { name: '굴착탄', desc: '땅을 깊게 파요. 상대 발밑을 노려 떨어뜨리세요 (판당 2발)', damage: 22, radius: 42, carve: 88, ammo: 2 },
};

export const AI = {
  easy: { angleNoise: 7, powerNoise: 10 },    // 처음 하는 사람도 대체로 이기는 정도
  normal: { angleNoise: 3.2, powerNoise: 4.8 }, // 조준에 익숙한 사람과 비슷한 정도
  hard: { angleNoise: 2.2, powerNoise: 3.3 },   // 보통을 쉽게 이기는 사람용
};

export const ONLINE = {
  TURN_GRACE_SEC: 5,      // 상대 차례 시간이 끝나고 이만큼 더 기다린 뒤 내가 대신 턴을 넘김
  FORFEIT_SEC: 120,       // 상대 연결이 끊긴 지 이만큼 지나면 기권 승리
  CODE_LENGTH: 5,
  CODE_ALPHABET: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', // 0/O, 1/I/L 제외
  LOBBY_STALE_SEC: 60,    // 빠른 대전 대기 자리가 이보다 오래되면 무시하고 새로 차지
  LOBBY_REFRESH_SEC: 20,  // 대기 중인 방장이 자기 자리를 갱신하는 간격 (빼앗겼으면 다시 줄을 선다)
  ROOM_CLEANUP_SEC: 60,    // 승부가 난 뒤 방장이 방을 지우기까지 (잠깐 다른 앱을 보던 상대도 결과를 받도록)
};
