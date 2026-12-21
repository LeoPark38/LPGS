import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectDatabaseEmulator, getDatabase } from 'firebase/database';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import { onlineConfig, type Online } from '../../src/online/firebase';

const apps: FirebaseApp[] = [];

/** 서로 다른 익명 사용자 (앱 인스턴스를 따로 만든다) */
export async function makeUser(name: string): Promise<Online & { app: FirebaseApp }> {
  const app = initializeApp(onlineConfig(), `${name}-${Math.random().toString(36).slice(2)}`);
  apps.push(app);
  const db = getDatabase(app);
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const { user } = await signInAnonymously(auth);
  return { app, db, uid: user.uid };
}

/** 관리자 권한으로 DB 전체 삭제 */
export async function clearDb(): Promise<void> {
  const url = onlineConfig().databaseURL!.replace('?', '/.json?');
  await fetch(url, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
}

export async function closeUsers(): Promise<void> {
  await Promise.all(apps.splice(0).map((a) => deleteApp(a)));
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
