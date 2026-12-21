// 임시 효과음: 파일 없이 WebAudio로 만든다. 디자인 교체 때 실제 소리 파일로 바꾼다.
type SfxName = 'fire' | 'boom' | 'win';
const STORAGE_KEY = 'boomcrash.muted';

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!ctx && typeof AudioContext !== 'undefined') ctx = new AudioContext();
  if (ctx?.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(ac: AudioContext, type: OscillatorType, from: number, to: number, dur: number, vol: number, at = 0): void {
  const t0 = ac.currentTime + at;
  const osc = ac.createOscillator(), gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t0);
  osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur);
}

function noise(ac: AudioContext, dur: number, vol: number): void {
  const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * dur), ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = ac.createBufferSource(), gain = ac.createGain();
  src.buffer = buf;
  gain.gain.value = vol;
  src.connect(gain).connect(ac.destination);
  src.start();
}

function loadMuted(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
}

export const sfx = {
  muted: loadMuted(),

  setMuted(v: boolean): void {
    this.muted = v;
    try { localStorage.setItem(STORAGE_KEY, v ? '1' : '0'); } catch { /* 저장 불가 환경: 이번 실행 동안만 유지 */ }
  },

  /** 사용자 입력(터치) 안에서 호출: 오디오를 미리 깨워 두어 AI 차례 소리도 나게 한다. */
  unlock(): void {
    audio();
  },

  /** 첫 사용자 입력 이후에 호출해야 소리가 난다(브라우저 자동재생 정책). */
  play(name: SfxName): void {
    if (this.muted) return;
    const ac = audio();
    if (!ac) return;
    if (name === 'fire') tone(ac, 'square', 220, 90, 0.18, 0.15);
    else if (name === 'boom') { noise(ac, 0.5, 0.4); tone(ac, 'sine', 120, 40, 0.5, 0.4); }
    else { [523, 659, 784, 1047].forEach((f, i) => tone(ac, 'triangle', f, f, 0.18, 0.2, i * 0.15)); }
  },
};
