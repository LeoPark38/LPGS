import type { FirebaseOptions } from 'firebase/app';
import type { Database } from 'firebase/database';

export interface Online { db: Database; uid: string }

const EMULATOR_PROJECT = 'demo-boomcrash';
/** 에뮬레이터는 firebase.json 의 보안 규칙을 이 이름의 DB에만 적용한다 */
const EMULATOR_DB = `${EMULATOR_PROJECT}-default-rtdb`;

export function useEmulator(): boolean {
  return import.meta.env.VITE_USE_EMULATOR === '1';
}

/** 온라인 대전을 쓸 수 있는지: 에뮬레이터 모드이거나 .env 에 Firebase 설정이 있을 때 */
export function onlineConfigured(): boolean {
  const env = import.meta.env;
  return useEmulator() || !!(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_DATABASE_URL && env.VITE_FIREBASE_PROJECT_ID);
}

/** .env 값으로 만든 Firebase 설정. 에뮬레이터 모드면 가짜 데모 프로젝트. */
export function onlineConfig(): FirebaseOptions {
  const env = import.meta.env;
  if (useEmulator()) {
    return {
      apiKey: 'demo-key', projectId: EMULATOR_PROJECT, appId: 'demo-app',
      databaseURL: `http://127.0.0.1:9000?ns=${EMULATOR_DB}`,
    };
  }
  return {
    apiKey: env.VITE_FIREBASE_API_KEY, authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    databaseURL: env.VITE_FIREBASE_DATABASE_URL, projectId: env.VITE_FIREBASE_PROJECT_ID, appId: env.VITE_FIREBASE_APP_ID,
  };
}

let pending: Promise<Online> | null = null;

/**
 * Firebase에 연결하고 익명 로그인한다. 첫 호출 때만 firebase 모듈을 불러온다
 * (오프라인 모드에서는 firebase 코드도, 네트워크 요청도 생기지 않게).
 */
export function connectOnline(): Promise<Online> {
  if (!pending) pending = connect().catch((e) => { pending = null; throw e; });
  return pending;
}

async function connect(): Promise<Online> {
  const [{ initializeApp }, dbm, authm] = await Promise.all([
    import('firebase/app'), import('firebase/database'), import('firebase/auth'),
  ]);
  const app = initializeApp(onlineConfig(), 'boomcrash');
  const db = dbm.getDatabase(app);
  const auth = authm.getAuth(app);
  if (useEmulator()) {
    dbm.connectDatabaseEmulator(db, '127.0.0.1', 9000);
    authm.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  }
  const cred = auth.currentUser ? { user: auth.currentUser } : await authm.signInAnonymously(auth);
  return { db, uid: cred.user.uid };
}
