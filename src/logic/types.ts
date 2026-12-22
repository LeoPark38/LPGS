export type PlayerIndex = 0 | 1;
export type WeaponId = 'basic' | 'blast' | 'drill';
export type TerrainStyle = 'hills' | 'valley' | 'mountain';

export interface Vec { x: number; y: number }
export interface Carve { x: number; y: number; r: number }

/** angleDeg: 0=오른쪽, 90=위, 180=왼쪽 / power: 0~100 */
export interface ShotInput { weapon: WeaponId; angleDeg: number; power: number }

export interface TankState {
  id: PlayerIndex;
  x: number;
  y: number;
  hp: number;
  fuel: number;
  /** -1 = 무제한 */
  ammo: Record<WeaponId, number>;
  alive: boolean;
  fellOut: boolean;
}

export interface MatchSetup { seed: number; style: TerrainStyle; firstPlayer: PlayerIndex }
/** 결과 화면에 보여 줄 판 기록 */
export interface MatchStats { turns: number; shots: [number, number]; hits: [number, number] }
export type Winner = PlayerIndex | 'draw' | null;
