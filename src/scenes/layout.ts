// 화면 배치 (1280×720 기준 좌표, 가운데 점). E2E 테스트도 이 좌표를 클릭한다.
// 폰에서 게임 1px ≈ 실제 0.5px 이므로, 손가락으로 누르기 편하게 버튼 높이는 64px 이상으로 둔다.

/** 메뉴 버튼 크기: 기본(큰 버튼)과 두 개씩 나란한 버튼 */
export const BTN = { w: 320, h: 80, halfW: 220 };

export const MENU = {
  // 메인
  resume: { x: 640, y: 240 },
  ai: { x: 640, y: 330 },
  online: { x: 640, y: 425 },
  friend: { x: 640, y: 520 },
  sound: { x: 1140, y: 60 },
  vibration: { x: 1140, y: 136 },
  easy: { x: 400, y: 330 },
  normal: { x: 640, y: 330 },
  hard: { x: 880, y: 330 },
  localPlay: { x: 520, y: 520 },
  invite: { x: 760, y: 520 },
  // 결과
  retry: { x: 520, y: 480 },
  home: { x: 760, y: 480 },
  // 로비
  createRoom: { x: 520, y: 420 },
  enterCode: { x: 760, y: 420 },
  share: { x: 640, y: 450 },
  join: { x: 640, y: 450 },
  lobbyCancel: { x: 640, y: 610 },
  // 대전
  exit: { x: 430, y: 48 },
  help: { x: 535, y: 48 },
  tutorialOk: { x: 640, y: 600 },
  helpSound: { x: 390, y: 600 },
  helpVibration: { x: 890, y: 600 },
  leaveYes: { x: 520, y: 420 },
  leaveNo: { x: 760, y: 420 },
  endedHome: { x: 640, y: 420 },
  overlayTap: { x: 640, y: 200 },
  moveLeft: { x: 72, y: 656 },
  moveRight: { x: 180, y: 656 },
  weaponBasic: { x: 500, y: 656 },
  weaponBlast: { x: 640, y: 656 },
  weaponDrill: { x: 780, y: 656 },
  fire: { x: 1181, y: 648 },
};

/** 대전 화면 아래쪽 버튼 크기 */
export const HUD_BTN = { moveW: 96, moveH: 80, weaponW: 132, weaponH: 80, fireW: 150, fireH: 96 };
