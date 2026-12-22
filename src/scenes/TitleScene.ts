import * as Phaser from 'phaser';
import { setupMenuView } from '../render/view';
import { addButton, toast, type MenuButton } from '../render/button';
import { BTN } from './layout';
import { sfx } from '../audio/sfx';
import { vibrate, vibration } from '../platform/haptics';
import { clearSession, loadSession } from '../online/session';
import { onlineConfigured } from '../online/firebase';
import { exitApp, type BackHandler } from '../platform/back';
import { MENU } from './layout';
import { FONT } from '../config/assets';
import { WORLD_H, UI_W } from '../config/balance';

const RESUME_RETRY_MS = 5000;

/** 타이틀 + 메인 메뉴: vs 컴퓨터 / vs 온라인 / vs 친구 */
export class TitleScene extends Phaser.Scene implements BackHandler {
  /** [대전 이어하기] 버튼이 떠 있는지 (테스트 훅용) */
  resumeShown = false;

  constructor() {
    super('Title');
  }

  /** 폰 뒤로가기: 앱 닫기 */
  onBack(): void {
    void exitApp();
  }

  create(): void {
    this.resumeShown = false;
    setupMenuView(this);
    this.add.text(UI_W / 2, 140, 'BoomCrash', {
      fontFamily: FONT, fontSize: '96px', fontStyle: 'bold', color: '#ffd93d', stroke: '#000000', strokeThickness: 10,
    }).setOrigin(0.5);

    // vs 컴퓨터 → 같은 줄에 [쉬움][보통][어려움]
    const ai = addButton(this, MENU.ai.x, MENU.ai.y, 'vs 컴퓨터', () => { ai.setVisible(false); aiSub.forEach((b) => b.setVisible(true)); });
    const aiSub = [
      addButton(this, MENU.easy.x, MENU.easy.y, '쉬움', () => this.start({ kind: 'ai', difficulty: 'easy' }), BTN.halfW),
      addButton(this, MENU.normal.x, MENU.normal.y, '보통', () => this.start({ kind: 'ai', difficulty: 'normal' }), BTN.halfW),
      addButton(this, MENU.hard.x, MENU.hard.y, '어려움', () => this.start({ kind: 'ai', difficulty: 'hard' }), BTN.halfW),
    ];

    // 서버 설정(.env.local)이 없는 빌드에서는 온라인을 막고 안내만 한다
    const openLobby = (kind: 'quick' | 'invite') => {
      if (onlineConfigured()) this.scene.start('Lobby', { kind });
      else toast(this, UI_W / 2, WORLD_H - 60, '온라인 대전은 아직 준비 중이에요');
    };
    addButton(this, MENU.online.x, MENU.online.y, 'vs 온라인', () => openLobby('quick'));

    // vs 친구 → 같은 줄에 [같은 폰으로][초대코드로]
    const friend = addButton(this, MENU.friend.x, MENU.friend.y, 'vs 친구', () => { friend.setVisible(false); friendSub.forEach((b) => b.setVisible(true)); });
    const friendSub = [
      addButton(this, MENU.localPlay.x, MENU.localPlay.y, '같은 폰으로', () => this.start({ kind: 'local' }), BTN.halfW),
      addButton(this, MENU.invite.x, MENU.invite.y, '초대코드로', () => openLobby('invite'), BTN.halfW),
    ];
    [...aiSub, ...friendSub].forEach((b: MenuButton) => b.setVisible(false));

    const soundLabel = () => (sfx.muted ? '🔇 소리 꺼짐' : '🔊 소리 켜짐');
    const sound = addButton(this, MENU.sound.x, MENU.sound.y, soundLabel(), () => {
      sfx.setMuted(!sfx.muted);
      sound.setLabel(soundLabel());
    }, 240, 64);

    const vibrationLabel = () => (vibration.off ? '📴 진동 꺼짐' : '📳 진동 켜짐');
    const vib = addButton(this, MENU.vibration.x, MENU.vibration.y, vibrationLabel(), () => {
      vibration.setOff(!vibration.off);
      vibrate('light'); // 켰을 때 바로 느껴지게
      vib.setLabel(vibrationLabel());
    }, 240, 64);

    this.input.on('pointerdown', () => sfx.unlock());
    void this.offerResume();
  }

  /** 진행 중인 온라인 대전이 있으면 [대전 이어하기]를 보여 준다 (저장된 대전이 있을 때만 서버에 묻는다) */
  private async offerResume(): Promise<void> {
    const session = loadSession();
    if (!session || !onlineConfigured()) return;
    try {
      const [{ connectOnline }, { get, ref }, { RULES_VERSION }] = await Promise.all([import('../online/firebase'), import('firebase/database'), import('../online/protocol')]);
      const o = await connectOnline();
      const meta = (await get(ref(o.db, `rooms/${session.roomId}/meta`))).val();
      const live = meta && !meta.result && meta.version === RULES_VERSION && (meta.status === 'playing' || meta.players?.[1]);
      if (!live) { clearSession(); return; }
      if (!this.scene.isActive() || this.resumeShown) return; // 화면을 떠났거나 이미 표시됨
      addButton(this, MENU.resume.x, MENU.resume.y, '▶ 대전 이어하기', () => {
        this.scene.start('Battle', { mode: { kind: 'online', ...session } });
      }, 340, 64);
      this.resumeShown = true;
    } catch {
      // 오프라인 등: 메뉴만 보여 주고, 연결되면 버튼이 나오게 잠시 뒤 다시 확인
      if (this.sys.isActive()) this.time.delayedCall(RESUME_RETRY_MS, () => void this.offerResume());
    }
  }

  private start(mode: import('./BattleScene').BattleMode): void {
    this.scene.start('Battle', { mode });
  }
}
