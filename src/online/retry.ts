const TRIES = 5;

/**
 * 서버 쓰기를 될 때까지 다시 시도한다. write 가 true/false 를 돌려주면 그것이 답이고(false = 이미 다른 기록이 있음),
 * 오류일 때만 점점 간격을 늘려 다시 보낸다. needed 가 false 가 되면(대전을 떠남 등) 그만둔다.
 */
export async function retryWrite(write: () => Promise<boolean>, needed: () => boolean, baseMs = 1000): Promise<boolean> {
  for (let i = 0; i < TRIES && needed(); i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, baseMs * i));
    if (!needed()) return false;
    try { return await write(); } catch { /* 연결 오류 등: 다시 시도 */ }
  }
  return false;
}
