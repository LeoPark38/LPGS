const MAX_STEP = 5;

/**
 * 서버 작업을 될 때까지 다시 시도한다. run 이 값을 돌려주면 그것이 답이고(턴 기록의 false = 이미 다른 기록이 있음),
 * 오류일 때만 점점 간격을 늘려(최대 5초) 다시 한다. needed 가 false 가 되면(대전을 떠남 등) 그만두고 null.
 */
export async function retry<T>(run: () => Promise<T>, needed: () => boolean, baseMs = 1000): Promise<T | null> {
  for (let i = 1; needed(); i++) {
    try { return await run(); } catch { /* 연결 오류 등: 다시 시도 */ }
    await new Promise((r) => setTimeout(r, baseMs * Math.min(i, MAX_STEP)));
  }
  return null;
}
