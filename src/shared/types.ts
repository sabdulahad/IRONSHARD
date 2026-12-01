export type TeamId = 'cobalt' | 'ember';
export type PlatformKind = 'pc' | 'console' | 'mobile';
export type InputMode = 'keyboard-mouse' | 'gamepad' | 'touch';
export type GameMode = 'tdm' | 'destruction';
export type RegionId = 'na-west' | 'na-east' | 'eu-central' | 'ap-northeast';

export type WeaponChassisId = 'carbine' | 'rail_lmg' | 'dmr';
export type BarrelAttachmentId = 'standard' | 'suppressor' | 'heavy_rifled' | 'breacher';
export type OpticAttachmentId = 'iron' | 'holo' | 'acog' | 'thermal';
export type MagazineAttachmentId = 'standard_mag' | 'extended_mag' | 'ap_rounds';
export type UnderbarrelAttachmentId = 'none' | 'vertical_grip' | 'laser_sight';

export interface WeaponLoadout {
  chassis: WeaponChassisId;
  barrel: BarrelAttachmentId;
  optic: OpticAttachmentId;
  magazine: MagazineAttachmentId;
  underbarrel: UnderbarrelAttachmentId;
  finishColor: string;
}

export interface ComputedWeaponStats {
  name: string;
  role: string;
  damage: number;
  headshotMultiplier: number;
  rpm: number;
  fireIntervalSec: number;
  magSize: number;
  reserveAmmo: number;
  reloadTimeSec: number;
  spreadRad: number;
  adsSpreadMultiplier: number;
  recoilPerShot: number;
  recoilHorizontal: number;
  recoilScore: number; // 0-100 control rating
  handlingScore: number; // 0-100 agility/ADS/reload rating
  adsTimeSec: number;
  muzzleVelocity: number;
  maxRange: number;
  destructionMultiplier: number;
  adsFov: number;
  suppressed: boolean;
  hasLaser: boolean;
  isThermal: boolean;
  moveSpeedMultiplier: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type DropPhase = 'plane' | 'freefall' | 'parachute' | 'landed';

export type DestructibleKind =
  | 'concrete_wall'
  | 'house_wall'
  | 'watchtower'
  | 'fuel_barrel'
  | 'container'
  | 'bridge_barrier'
  | 'reactor_pylon';

export type PickupKind = 'ammo_kit' | 'health_kit';

export interface PickupKit {
  id: string;
  kind: PickupKind;
  houseId: string;
  floor: 1 | 2;
  x: number;
  y: number;
  z: number;
  available: boolean;
}

export interface HouseSpec {
  id: string;
  name: string;
  stories: 1 | 2;
  x: number;
  z: number;
  width: number;
  depth: number;
  storyHeight: number;
  wallColor: number;
  roofColor: number;
  doorAxis: 'z' | 'x';
  stairSide?: 'left' | 'right';
}

export interface TreeSpec {
  id: string;
  houseId: string;
  x: number;
  z: number;
  scale: number;
  trunkRadius: number;
  height: number;
  variant?: 'pine' | 'oak';
}

export interface CarSpawnSpec {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  color: number;
}

export interface VehicleSnapshot {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  steer: number;
  color: number;
  driverId: string | null;
  hp: number;
  maxHp: number;
}

export interface PlaneState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  progress: number; // 0..1 across map
}

export interface ModularCell {
  index: number;
  col: number;
  row: number;
  hp: number;
  maxHp: number;
  deformLevel: 0 | 1 | 2 | 3;
  breached: boolean;
  dentDepth: number;
  dentOffsetX: number;
  dentOffsetY: number;
}

export interface DestructibleStructure {
  id: string;
  kind: DestructibleKind;
  zone: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
  rotationY: number;
  cols: number;
  rows: number;
  cells: ModularCell[];
  maxHp: number;
  hp: number;
  destroyed: boolean;
  explosive: boolean;
  explosionRadius: number;
  explosionDamage: number;
}

export interface StaticObstacle {
  id: string;
  kind: 'platform' | 'ramp' | 'pillar' | 'reactor_core' | 'cliff';
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
  rampAxis?: 'x' | 'z';
  rampDir?: 1 | -1;
}

export interface PlayerSnapshot {
  id: string;
  callsign: string;
  team: TeamId;
  isBot: boolean;
  botPolicy?: 'flanker' | 'demolition' | 'overwatch';
  platform: PlatformKind;
  inputMode: InputMode;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  healthKits: number;
  maxHealthKits: number;
  healing: boolean;
  dropPhase: DropPhase;
  vehicleId: string | null;
  alive: boolean;
  crouching: boolean;
  ads: boolean;
  telegraphing: boolean;
  kills: number;
  deaths: number;
  destructionScore: number;
  damageDealt: number;
  loadout: WeaponLoadout;
  trustScore: number;
  speaking: boolean;
  muted: boolean;
  pingMs: number;
}

export interface DestructibleCellDelta {
  index: number;
  hp: number;
  deformLevel: 0 | 1 | 2 | 3;
  breached: boolean;
  dentDepth: number;
}

export interface MatchStateSnapshot {
  matchId: string;
  mode: GameMode;
  region: RegionId;
  timeRemainingSec: number;
  scoreCobalt: number;
  scoreEmber: number;
  aliveCobalt: number;
  aliveEmber: number;
  scoreLimit: number;
  phase: 'active' | 'ended';
  winner?: TeamId | 'draw';
  tick: number;
  plane: PlaneState;
  vehicles: VehicleSnapshot[];
  players: PlayerSnapshot[];
  destructibles: Array<{
    id: string;
    hp: number;
    maxHp: number;
    destroyed: boolean;
    cells: DestructibleCellDelta[];
  }>;
  pickups: Array<{
    id: string;
    kind: PickupKind;
    x: number;
    y: number;
    z: number;
    available: boolean;
  }>;
}

export interface AntiCheatViolation {
  playerId: string;
  callsign: string;
  type: 'SPEED_HACK' | 'TELEPORT' | 'RAPID_FIRE' | 'RANGE_IMPLAUSIBLE' | 'INVALID_AMMO' | 'PACKET_FLOOD';
  severity: 'warn' | 'kick';
  detail: string;
  timestamp: number;
}

export interface AntiCheatReport {
  engineVersion: string;
  tickRateHz: number;
  verifiedPlayers: number;
  totalViolationsBlocked: number;
  recentFlags: AntiCheatViolation[];
  matchIntegrityHash: string;
}

export interface MatchmakingTicket {
  playerId: string;
  callsign: string;
  mmr: number;
  region: RegionId;
  mode: GameMode;
  platform: PlatformKind;
  crossplayEnabled: boolean;
  enqueuedAt: number;
}

export interface MatchmakingLobbyUpdate {
  status: 'queued' | 'forming' | 'ready';
  queueWaitSec: number;
  estimatedWaitSec: number;
  region: RegionId;
  mode: GameMode;
  mmrBracket: string;
  playersFound: number;
  targetPlayers: number;
  crossplayActive: boolean;
  matchId?: string;
}

export interface KillFeedItem {
  id: string;
  killerCallsign: string;
  killerTeam: TeamId;
  victimCallsign: string;
  victimTeam: TeamId;
  weaponName: string;
  headshot: boolean;
  destructibleKill?: boolean;
  timestamp: number;
}
