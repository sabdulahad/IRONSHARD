import type { IncomingMessage } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { AntiCheatEngine } from '../shared/antiCheat.ts';
import { applyDamageToModularCell, getCellWorldBounds } from '../shared/destructibles.ts';
import {
  ARENA_HALF_SIZE,
  CAR_SPAWNS,
  createInitialDestructibles,
  createInitialPickups,
  groundHeightAt,
  PLANE_ALTITUDE,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_EYE_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  raycastArenaWorld,
  resolveHorizontalCollision,
  STATIC_OBSTACLES,
} from '../shared/mapData.ts';
import { Matchmaker } from '../shared/matchmaking.ts';
import type {
  DestructibleStructure,
  DropPhase,
  GameMode,
  InputMode,
  KillFeedItem,
  MatchStateSnapshot,
  PickupKit,
  PlatformKind,
  PlayerSnapshot,
  RegionId,
  TeamId,
  Vec3,
  VehicleSnapshot,
  WeaponLoadout,
} from '../shared/types.ts';
import { computeWeaponStats, DEFAULT_LOADOUT, sanitizeLoadout } from '../shared/weapons.ts';
import { WeaponService } from './WeaponService.ts';

interface ClientSession {
  id: string;
  ws: WebSocket;
  callsign: string;
  mmr: number;
  platform: PlatformKind;
  inputMode: InputMode;
  region: RegionId;
  matchId: string | null;
  loadout: WeaponLoadout;
  lastHeartbeat: number;
}

interface InternalPlayer extends PlayerSnapshot {
  spawnProtectedUntil: number;
  vehicleTransitionUntil: number;
  lastShotAt: number;
  botEjectAt: number;
  botDropTargetX: number;
  botDropTargetZ: number;
  botTargetId: string | null;
  botStrafeDir: number;
  botThinkAt: number;
  telegraphUntil: number;
  telegraphTargetPos: Vec3 | null;
}

interface PendingGrenade {
  id: string;
  ownerId: string;
  ownerCallsign: string;
  ownerTeam: TeamId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  explodeAt: number;
}

interface RoomPickup extends PickupKit {
  respawnAt: number;
}

interface RoomPlane {
  active: boolean;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  progress: number;
}

interface MatchRoom {
  id: string;
  mode: GameMode;
  region: RegionId;
  createdAt: number;
  timeRemainingSec: number;
  scoreCobalt: number;
  scoreEmber: number;
  scoreLimit: number;
  phase: 'active' | 'ended';
  endedAt?: number;
  winner?: TeamId | 'draw';
  tick: number;
  plane: RoomPlane;
  vehicles: VehicleSnapshot[];
  players: Map<string, InternalPlayer>;
  destructibles: DestructibleStructure[];
  pickups: RoomPickup[];
  grenades: PendingGrenade[];
  antiCheat: AntiCheatEngine;
  lastTickMs: number;
  voicePeers: Set<string>;
}

const BOT_CALLSIGNS_COBALT = ['KESTREL-01', 'BASTION-04', 'VALKYRIE-07', 'AEGIS-09'];
const BOT_CALLSIGNS_EMBER = ['VIPER-02', 'ANVIL-05', 'SCORCH-08', 'JACKAL-11'];

export class GameServer {
  private wss: WebSocketServer;
  private weaponService: WeaponService;
  private clients = new Map<string, ClientSession>();
  private rooms = new Map<string, MatchRoom>();
  private matchmaker = new Matchmaker();
  private tickTimer: NodeJS.Timeout;
  private clientSeq = 1;
  private killSeq = 1;

  constructor(server: import('node:http').Server, weaponService = new WeaponService()) {
    this.weaponService = weaponService;
    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.wss.on('connection', (ws: WebSocket, req: IncomingMessage) => this.handleConnection(ws, req));
    this.tickTimer = setInterval(() => this.stepServer(), 50); // 20 Hz authoritative server tick
  }

  public updatePlayerLoadout(playerId: string, raw: Partial<WeaponLoadout>): WeaponLoadout {
    const clean = sanitizeLoadout(raw);
    const session = this.clients.get(playerId);
    if (session) {
      session.loadout = { ...clean };
      if (session.matchId) {
        const room = this.rooms.get(session.matchId);
        const p = room?.players.get(playerId);
        if (p) {
          p.loadout = { ...clean };
        }
      }
    }
    return clean;
  }

  public getStats() {
    let activeHumans = 0;
    for (const c of this.clients.values()) {
      if (c.matchId) activeHumans += 1;
    }
    return {
      connectedClients: this.clients.size,
      queuedPlayers: this.matchmaker.getQueueLength(),
      activeMatches: this.rooms.size,
      activeHumans,
    };
  }

  public getLatestAntiCheatReport() {
    const firstRoom = this.rooms.values().next().value as MatchRoom | undefined;
    if (!firstRoom) {
      return {
        engineVersion: 'VANGUARD-AC v4.2',
        tickRateHz: 20,
        verifiedPlayers: 0,
        totalViolationsBlocked: 0,
        recentFlags: [],
        matchIntegrityHash: 'VG-STANDBY-CLEAN',
      };
    }
    return firstRoom.antiCheat.getReport(firstRoom.id, 20);
  }

  public dispose(): void {
    clearInterval(this.tickTimer);
    this.wss.close();
  }

  private handleConnection(ws: WebSocket, _req: IncomingMessage): void {
    const clientId = `p-${this.clientSeq++}-${Math.random().toString(36).slice(2, 6)}`;
    const session: ClientSession = {
      id: clientId,
      ws,
      callsign: `RAIDER-${100 + this.clientSeq}`,
      mmr: 1400,
      platform: 'pc',
      inputMode: 'keyboard-mouse',
      region: 'na-west',
      matchId: null,
      loadout: { ...DEFAULT_LOADOUT },
      lastHeartbeat: Date.now(),
    };
    this.clients.set(clientId, session);

    this.send(ws, {
      type: 'session:welcome',
      playerId: clientId,
      callsign: session.callsign,
      serverTime: Date.now(),
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        this.handleMessage(session, msg);
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      this.matchmaker.dequeue(clientId);
      this.leaveCurrentRoom(session);
      this.clients.delete(clientId);
    });
  }

  private leaveCurrentRoom(session: ClientSession): void {
    if (!session.matchId) return;
    const room = this.rooms.get(session.matchId);
    if (room) {
      this.releasePlayerVehicle(room, session.id);
      room.players.delete(session.id);
      room.antiCheat.unregisterPlayer(session.id);
      room.voicePeers.delete(session.id);
      this.broadcastRoom(room, { type: 'voice:peer_left', playerId: session.id });
      this.cleanupEmptyRoom(room);
    }
    session.matchId = null;
  }

  private releasePlayerVehicle(room: MatchRoom, playerId: string): void {
    const p = room.players.get(playerId);
    if (p?.vehicleId) {
      const v = room.vehicles.find((veh) => veh.id === p.vehicleId);
      if (v && v.driverId === playerId) {
        v.driverId = null;
        v.speed = 0;
      }
      p.vehicleId = null;
    }
  }

  private handleMessage(session: ClientSession, msg: Record<string, unknown>): void {
    const now = Date.now();
    session.lastHeartbeat = now;

    switch (msg.type) {
      case 'profile:update': {
        if (typeof msg.callsign === 'string' && msg.callsign.trim().length > 0) {
          session.callsign = msg.callsign.trim().slice(0, 16).toUpperCase();
        }
        if (msg.platform === 'pc' || msg.platform === 'console' || msg.platform === 'mobile') {
          session.platform = msg.platform;
        }
        if (msg.inputMode === 'keyboard-mouse' || msg.inputMode === 'gamepad' || msg.inputMode === 'touch') {
          session.inputMode = msg.inputMode;
        }
        if (
          msg.region === 'na-west' ||
          msg.region === 'na-east' ||
          msg.region === 'eu-central' ||
          msg.region === 'ap-northeast'
        ) {
          session.region = msg.region;
        }
        if (msg.loadout && typeof msg.loadout === 'object') {
          const saved = this.weaponService.savePlayerLoadout(
            session.id,
            msg.loadout as Partial<WeaponLoadout>
          );
          session.loadout = { ...saved.loadout };
          if (session.matchId) {
            const room = this.rooms.get(session.matchId);
            const p = room?.players.get(session.id);
            if (p) {
              p.loadout = { ...session.loadout };
              p.platform = session.platform;
              p.inputMode = session.inputMode;
            }
          }
        }
        break;
      }

      case 'queue:join': {
        const mode: GameMode = msg.mode === 'destruction' ? 'destruction' : 'tdm';
        const region: RegionId =
          msg.region === 'na-east' || msg.region === 'eu-central' || msg.region === 'ap-northeast'
            ? msg.region
            : 'na-west';
        const crossplayEnabled = msg.crossplayEnabled !== false;
        session.region = region;

        this.matchmaker.enqueue({
          playerId: session.id,
          callsign: session.callsign,
          mmr: session.mmr,
          region,
          mode,
          platform: session.platform,
          crossplayEnabled,
          enqueuedAt: now,
        });
        const status = this.matchmaker.getTicketStatus(session.id, now);
        if (status) {
          this.send(session.ws, { type: 'queue:status', ...status });
        }
        break;
      }

      case 'queue:leave': {
        this.matchmaker.dequeue(session.id);
        this.send(session.ws, { type: 'queue:cancelled' });
        break;
      }

      case 'match:quick_deploy': {
        const mode: GameMode = msg.mode === 'destruction' ? 'destruction' : 'tdm';
        const region: RegionId =
          msg.region === 'na-east' || msg.region === 'eu-central' || msg.region === 'ap-northeast'
            ? msg.region
            : session.region;
        this.matchmaker.dequeue(session.id);
        this.leaveCurrentRoom(session);
        this.assignClientToActiveOrNewRoom(session, mode, region);
        break;
      }

      case 'match:leave': {
        this.leaveCurrentRoom(session);
        break;
      }

      case 'player:eject': {
        if (!session.matchId) return;
        const room = this.rooms.get(session.matchId);
        if (!room || room.phase !== 'active') return;
        const player = room.players.get(session.id);
        if (!player || !player.alive || player.dropPhase !== 'plane') return;

        player.dropPhase = 'freefall';
        player.x = room.plane.x + Math.sin(room.plane.yaw) * 10.5;
        player.y = room.plane.y - 4.5;
        player.z = room.plane.z + Math.cos(room.plane.yaw) * 10.5;
        player.spawnProtectedUntil = now + 8000;
        room.antiCheat.resetPosition(player.id, { x: player.x, y: player.y, z: player.z }, now);
        this.send(session.ws, {
          type: 'player:drop_phase',
          dropPhase: 'freefall',
          x: player.x,
          y: player.y,
          z: player.z,
        });
        break;
      }

      case 'player:deploy_parachute': {
        if (!session.matchId) return;
        const room = this.rooms.get(session.matchId);
        if (!room || room.phase !== 'active') return;
        const player = room.players.get(session.id);
        if (!player || !player.alive || player.dropPhase !== 'freefall') return;

        player.dropPhase = 'parachute';
        this.send(session.ws, { type: 'player:drop_phase', dropPhase: 'parachute' });
        break;
      }

      case 'vehicle:enter': {
        if (!session.matchId) return;
        const room = this.rooms.get(session.matchId);
        if (!room || room.phase !== 'active') return;
        const player = room.players.get(session.id);
        if (!player || !player.alive || player.dropPhase !== 'landed' || player.vehicleId) return;

        let nearest: VehicleSnapshot | null = null;
        let bestDist = 4.8;
        for (const v of room.vehicles) {
          if (v.driverId !== null || v.hp <= 0) continue;
          const d = Math.hypot(v.x - player.x, v.z - player.z);
          if (d < bestDist) {
            bestDist = d;
            nearest = v;
          }
        }
        if (!nearest) return;

        nearest.driverId = player.id;
        player.vehicleId = nearest.id;
        player.vehicleTransitionUntil = now + 450;
        player.healing = false;
        player.crouching = false;
        player.ads = false;
        player.x = nearest.x;
        player.y = nearest.y;
        player.z = nearest.z;
        room.antiCheat.resetPosition(player.id, { x: nearest.x, y: nearest.y, z: nearest.z }, now);
        this.send(session.ws, {
          type: 'vehicle:entered',
          vehicleId: nearest.id,
          x: nearest.x,
          y: nearest.y,
          z: nearest.z,
          yaw: nearest.yaw,
        });
        break;
      }

      case 'vehicle:exit': {
        if (!session.matchId) return;
        const room = this.rooms.get(session.matchId);
        if (!room || room.phase !== 'active') return;
        const player = room.players.get(session.id);
        if (!player || !player.vehicleId) return;

        const v = room.vehicles.find((veh) => veh.id === player.vehicleId);
        if (v) {
          v.driverId = null;
          v.speed *= 0.2;
          const sideX = Math.cos(v.yaw) * 2.2;
          const sideZ = -Math.sin(v.yaw) * 2.2;
          const exitPos = resolveHorizontalCollision(
            v.x - sideX,
            0,
            v.z - sideZ,
            PLAYER_RADIUS,
            room.destructibles
          );
          player.x = exitPos.x;
          player.y = groundHeightAt(exitPos.x, exitPos.z, STATIC_OBSTACLES, 0.5);
          player.z = exitPos.z;
        }
        player.vehicleId = null;
        player.vehicleTransitionUntil = now + 450;
        room.antiCheat.resetPosition(player.id, { x: player.x, y: player.y, z: player.z }, now);
        this.send(session.ws, {
          type: 'vehicle:exited',
          x: player.x,
          y: player.y,
          z: player.z,
        });
        break;
      }

      case 'player:state': {
        if (!session.matchId) return;
        const room = this.rooms.get(session.matchId);
        if (!room || room.phase !== 'active') return;
        const player = room.players.get(session.id);
        if (!player || !player.alive) return;

        // Discard stale in-flight movement packets sent before client processed vehicle enter/exit
        const clientVehId = typeof msg.vehicleId === 'string' ? msg.vehicleId : null;
        if (clientVehId !== (player.vehicleId ?? null)) {
          return;
        }

        if (!room.antiCheat.validatePacketRate(player.id, player.callsign, now)) {
          return;
        }

        const yaw = Number(msg.yaw);
        const pitch = Number(msg.pitch);
        if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) return;
        player.yaw = yaw;
        player.pitch = Math.max(-1.45, Math.min(1.45, pitch));
        if (typeof msg.pingMs === 'number' && Number.isFinite(msg.pingMs)) {
          player.pingMs = Math.max(8, Math.min(250, Math.round(msg.pingMs)));
        }

        // Players still inside the cargo plane travel locked to plane coordinates
        if (player.dropPhase === 'plane') {
          player.x = room.plane.x;
          player.y = room.plane.y;
          player.z = room.plane.z;
          room.antiCheat.resetPosition(player.id, { x: player.x, y: player.y, z: player.z }, now);
          return;
        }

        const rawX = Number(msg.x);
        const rawY = Number(msg.y);
        const rawZ = Number(msg.z);
        if (![rawX, rawY, rawZ].every(Number.isFinite)) return;

        // Forward-only drop phase synchronization
        if (msg.dropPhase === 'parachute' && player.dropPhase === 'freefall') {
          player.dropPhase = 'parachute';
        } else if (
          msg.dropPhase === 'landed' &&
          (player.dropPhase === 'freefall' || player.dropPhase === 'parachute')
        ) {
          player.dropPhase = 'landed';
          player.spawnProtectedUntil = Math.min(player.spawnProtectedUntil, now + 2200);
        }

        const prevX = player.x;
        const prevY = player.y;
        const prevZ = player.z;

        const stats = computeWeaponStats(player.loadout);
        const maxSpeedOverride = player.vehicleId
          ? 28
          : player.dropPhase !== 'landed'
          ? 22
          : undefined;

        const acResult = room.antiCheat.validateMovement(
          player.id,
          player.callsign,
          { x: rawX, y: rawY, z: rawZ },
          now,
          stats.moveSpeedMultiplier,
          maxSpeedOverride
        );

        const maxAllowedY = player.dropPhase === 'landed' ? 16 : PLANE_ALTITUDE + 4;
        const clampedInputY = Math.max(0, Math.min(maxAllowedY, acResult.correctedPos.y));
        const collRadius = player.vehicleId ? 1.35 : PLAYER_RADIUS;

        const resolved =
          player.dropPhase !== 'landed'
            ? {
                x: Math.max(-ARENA_HALF_SIZE + 1, Math.min(ARENA_HALF_SIZE - 1, acResult.correctedPos.x)),
                z: Math.max(-ARENA_HALF_SIZE + 1, Math.min(ARENA_HALF_SIZE - 1, acResult.correctedPos.z)),
              }
            : resolveHorizontalCollision(
                acResult.correctedPos.x,
                clampedInputY,
                acResult.correctedPos.z,
                collRadius,
                room.destructibles
              );

        const minGround = groundHeightAt(resolved.x, resolved.z, STATIC_OBSTACLES, clampedInputY);
        const clampedY = Math.max(minGround, clampedInputY);

        if (player.dropPhase !== 'landed' && clampedY <= minGround + 0.12) {
          player.dropPhase = 'landed';
          player.spawnProtectedUntil = Math.min(player.spawnProtectedUntil, now + 2200);
        }

        const movedDist = Math.hypot(resolved.x - prevX, resolved.z - prevZ);
        const movedVert = Math.abs(clampedY - prevY);
        if (player.healing && (movedDist > 0.05 || movedVert > 0.1)) {
          player.healing = false;
          this.send(session.ws, { type: 'player:heal_stopped', reason: 'moved' });
        }

        player.x = resolved.x;
        player.y = clampedY;
        player.z = resolved.z;
        player.crouching = Boolean(msg.crouching) && !player.vehicleId;
        player.ads = Boolean(msg.ads) && !player.vehicleId;
        player.trustScore = room.antiCheat.getTrustScore(player.id);

        // Sync driven vehicle state + roadkill check
        if (player.vehicleId) {
          const v = room.vehicles.find((veh) => veh.id === player.vehicleId);
          if (v && v.driverId === player.id) {
            v.x = resolved.x;
            v.y = 0;
            v.z = resolved.z;
            if (typeof msg.carYaw === 'number' && Number.isFinite(msg.carYaw)) {
              v.yaw = msg.carYaw;
            } else {
              v.yaw = yaw;
            }
            if (typeof msg.carSpeed === 'number' && Number.isFinite(msg.carSpeed)) {
              v.speed = Math.max(-18, Math.min(27, msg.carSpeed));
            }
            if (typeof msg.carSteer === 'number' && Number.isFinite(msg.carSteer)) {
              v.steer = Math.max(-0.6, Math.min(0.6, msg.carSteer));
            }
            if (Math.abs(v.speed) > 10.5) {
              for (const other of room.players.values()) {
                if (
                  !other.alive ||
                  other.team === player.team ||
                  other.dropPhase !== 'landed' ||
                  other.vehicleId
                ) {
                  continue;
                }
                const hitDist = Math.hypot(other.x - v.x, other.z - v.z);
                if (hitDist < 2.05 && now >= other.spawnProtectedUntil) {
                  this.applyDamageToPlayer(
                    room,
                    other,
                    player,
                    Math.round(Math.min(100, Math.abs(v.speed) * 4.5)),
                    v.name,
                    false,
                    now
                  );
                }
              }
            }
          }
        }

        // Check house floor pickup collection when landed on foot
        if (player.dropPhase === 'landed' && !player.vehicleId) {
          for (const kit of room.pickups) {
            if (!kit.available) continue;
            const horizD = Math.hypot(player.x - kit.x, player.z - kit.z);
            const vertD = Math.abs(player.y - kit.y);
            if (horizD <= 1.85 && vertD <= 1.5) {
              if (kit.kind === 'ammo_kit') {
                kit.available = false;
                kit.respawnAt = now + 15000;
                this.send(session.ws, { type: 'player:ammo_refilled', magsAdded: 2 });
                this.broadcastRoom(room, { type: 'world:pickup_state', id: kit.id, available: false });
              } else if (kit.kind === 'health_kit' && player.healthKits < player.maxHealthKits) {
                player.healthKits += 1;
                kit.available = false;
                kit.respawnAt = now + 15000;
                this.send(session.ws, {
                  type: 'player:kit_picked',
                  kind: 'health_kit',
                  healthKits: player.healthKits,
                });
                this.broadcastRoom(room, { type: 'world:pickup_state', id: kit.id, available: false });
              }
            }
          }
        }

        // Only force position correction if server-resolved position diverged substantially (> 3.5m)
        const divergeDist = Math.hypot(player.x - rawX, player.z - rawZ);
        if (!acResult.accepted && divergeDist > 3.5 && now >= player.vehicleTransitionUntil) {
          room.antiCheat.resetPosition(player.id, { x: player.x, y: player.y, z: player.z }, now);
          this.send(session.ws, {
            type: 'anticheat:correction',
            x: player.x,
            y: player.y,
            z: player.z,
            violation: acResult.violation,
          });
        }
        break;
      }

      case 'player:use_medkit': {
        if (!session.matchId) return;
        const room = this.rooms.get(session.matchId);
        if (!room || room.phase !== 'active') return;
        const player = room.players.get(session.id);
        if (!player || !player.alive || player.dropPhase !== 'landed' || player.vehicleId) return;
        if (player.healing || player.healthKits <= 0 || player.hp >= player.maxHp) return;

        player.healthKits -= 1;
        player.healing = true;
        this.send(session.ws, {
          type: 'player:heal_started',
          healthKits: player.healthKits,
        });
        break;
      }

      case 'weapon:fire': {
        if (!session.matchId) return;
        const room = this.rooms.get(session.matchId);
        if (!room || room.phase !== 'active') return;
        const shooter = room.players.get(session.id);
        if (!shooter || !shooter.alive || shooter.dropPhase !== 'landed' || shooter.vehicleId) return;

        const dir = msg.dir as Vec3 | undefined;
        const origin = msg.origin as Vec3 | undefined;
        if (!dir || !origin) return;
        if (![dir.x, dir.y, dir.z, origin.x, origin.y, origin.z].every(Number.isFinite)) return;

        const len = Math.hypot(dir.x, dir.y, dir.z);
        if (len < 1e-4) return;
        const ndir: Vec3 = { x: dir.x / len, y: dir.y / len, z: dir.z / len };

        const eyeY = shooter.y + (shooter.crouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT);
        const originDrift = Math.hypot(origin.x - shooter.x, origin.y - eyeY, origin.z - shooter.z);
        const safeOrigin: Vec3 =
          originDrift < 2.2 ? origin : { x: shooter.x, y: eyeY, z: shooter.z };

        const stats = computeWeaponStats(shooter.loadout);
        const reportedRange = Number(msg.reportedRange ?? 0);
        const fireCheck = room.antiCheat.validateFire(
          shooter.id,
          shooter.callsign,
          stats,
          Number.isFinite(reportedRange) ? reportedRange : 0,
          now
        );

        shooter.trustScore = room.antiCheat.getTrustScore(shooter.id);
        if (!fireCheck.accepted) {
          this.send(session.ws, {
            type: 'anticheat:flag',
            violation: fireCheck.violation,
          });
          return;
        }

        // Firing forfeits spawn protection early
        shooter.spawnProtectedUntil = Math.min(shooter.spawnProtectedUntil, now);
        this.resolveServerShot(room, shooter, safeOrigin, ndir, now);
        break;
      }

      case 'weapon:grenade': {
        if (!session.matchId) return;
        const room = this.rooms.get(session.matchId);
        if (!room || room.phase !== 'active') return;
        const thrower = room.players.get(session.id);
        if (!thrower || !thrower.alive || thrower.dropPhase !== 'landed' || thrower.vehicleId) return;

        const dir = msg.dir as Vec3 | undefined;
        if (!dir || ![dir.x, dir.y, dir.z].every(Number.isFinite)) return;
        const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
        const speed = 22;
        const eyeY = thrower.y + PLAYER_EYE_HEIGHT;

        room.grenades.push({
          id: `gren-${now}-${Math.random().toString(36).slice(2, 5)}`,
          ownerId: thrower.id,
          ownerCallsign: thrower.callsign,
          ownerTeam: thrower.team,
          x: thrower.x + (dir.x / len) * 0.8,
          y: eyeY,
          z: thrower.z + (dir.z / len) * 0.8,
          vx: (dir.x / len) * speed,
          vy: (dir.y / len) * speed + 5.2,
          vz: (dir.z / len) * speed,
          explodeAt: now + 1450,
        });
        break;
      }

      case 'voice:join': {
        if (!session.matchId) return;
        const room = this.rooms.get(session.matchId);
        if (!room) return;
        room.voicePeers.add(session.id);
        this.send(session.ws, {
          type: 'voice:peers',
          peers: Array.from(room.voicePeers).filter((id) => id !== session.id),
        });
        this.broadcastRoom(
          room,
          { type: 'voice:peer_joined', playerId: session.id, callsign: session.callsign },
          session.id
        );
        break;
      }

      case 'voice:speaking': {
        if (!session.matchId) return;
        const room = this.rooms.get(session.matchId);
        const player = room?.players.get(session.id);
        if (player) {
          player.speaking = Boolean(msg.speaking);
          player.muted = Boolean(msg.muted);
        }
        break;
      }

      case 'voice:offer':
      case 'voice:answer':
      case 'voice:ice': {
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const targetClient = this.clients.get(targetId);
        if (targetClient && targetClient.matchId === session.matchId) {
          this.send(targetClient.ws, {
            ...msg,
            fromId: session.id,
          });
        }
        break;
      }

      case 'ping': {
        this.send(session.ws, { type: 'pong', clientTs: msg.clientTs, serverTs: now });
        break;
      }
    }
  }

  private stepServer(): void {
    const now = Date.now();

    for (const c of this.clients.values()) {
      const ticketStatus = this.matchmaker.getTicketStatus(c.id, now);
      if (ticketStatus) {
        this.send(c.ws, { type: 'queue:status', ...ticketStatus });
      }
    }

    const formed = this.matchmaker.popBalancedMatch(now, 4, 1.4);
    if (formed) {
      const room = this.createRoom(formed.matchId, formed.mode, formed.region);
      for (const t of formed.cobalt) {
        const c = this.clients.get(t.playerId);
        if (c) {
          this.leaveCurrentRoom(c);
          this.addHumanToRoom(room, c, 'cobalt');
        }
      }
      for (const t of formed.ember) {
        const c = this.clients.get(t.playerId);
        if (c) {
          this.leaveCurrentRoom(c);
          this.addHumanToRoom(room, c, 'ember');
        }
      }
      this.fillBotsToSquadSize(room, 4);
      this.notifyRoomMatchReady(room);
    }

    for (const room of this.rooms.values()) {
      if (room.phase === 'ended') {
        if (room.endedAt && now - room.endedAt > 30000) {
          this.rooms.delete(room.id);
        }
        continue;
      }

      const dt = Math.min(0.1, (now - room.lastTickMs) / 1000);
      room.lastTickMs = now;
      room.tick += 1;

      if (room.phase === 'active') {
        room.timeRemainingSec = Math.max(0, room.timeRemainingSec - dt);

        // Advance overhead cargo drop plane flight across the map
        if (room.plane.active) {
          room.plane.progress = Math.min(1, room.plane.progress + dt * 0.052);
          room.plane.x =
            room.plane.startX + (room.plane.endX - room.plane.startX) * room.plane.progress;
          room.plane.z =
            room.plane.startZ + (room.plane.endZ - room.plane.startZ) * room.plane.progress;

          for (const p of room.players.values()) {
            if (p.alive && p.dropPhase === 'plane') {
              p.x = room.plane.x;
              p.y = room.plane.y;
              p.z = room.plane.z;
            }
          }

          if (room.plane.progress >= 1) {
            room.plane.active = false;
            for (const p of room.players.values()) {
              if (p.alive && p.dropPhase === 'plane') {
                p.dropPhase = 'freefall';
                p.y = room.plane.y - 2.0;
                p.spawnProtectedUntil = now + 8000;
                if (!p.isBot) {
                  room.antiCheat.resetPosition(p.id, { x: p.x, y: p.y, z: p.z }, now);
                  const c = this.clients.get(p.id);
                  if (c) {
                    this.send(c.ws, {
                      type: 'player:drop_phase',
                      dropPhase: 'freefall',
                      x: p.x,
                      y: p.y,
                      z: p.z,
                    });
                  }
                }
              }
            }
          }
        }

        // Respawn collected ammo & health kits every 15s
        for (const kit of room.pickups) {
          if (!kit.available && now >= kit.respawnAt) {
            kit.available = true;
            kit.respawnAt = 0;
            this.broadcastRoom(room, { type: 'world:pickup_state', id: kit.id, available: true });
          }
        }

        // Health Recover Kit regeneration (+25 HP/sec while stationary)
        for (const p of room.players.values()) {
          if (p.alive && p.healing) {
            p.hp = Math.min(p.maxHp, p.hp + 25 * dt);
            if (p.hp >= p.maxHp) {
              p.hp = p.maxHp;
              p.healing = false;
              if (!p.isBot) {
                const c = this.clients.get(p.id);
                if (c) {
                  this.send(c.ws, { type: 'player:heal_completed', hp: p.maxHp });
                }
              }
            }
          }
        }

        this.stepGrenades(room, dt, now);
        this.stepBots(room, dt, now);
      }

      let aliveCobalt = 0;
      let aliveEmber = 0;
      for (const p of room.players.values()) {
        if (p.alive) {
          if (p.team === 'cobalt') aliveCobalt += 1;
          else aliveEmber += 1;
        }
      }

      // Permadeath Elimination Victory Check (no respawns!)
      let justEnded = false;
      if (room.phase === 'active') {
        if (room.timeRemainingSec <= 0 || aliveCobalt === 0 || aliveEmber === 0) {
          room.phase = 'ended';
          room.endedAt = now;
          justEnded = true;
          if (aliveCobalt > aliveEmber) room.winner = 'cobalt';
          else if (aliveEmber > aliveCobalt) room.winner = 'ember';
          else if (room.scoreCobalt > room.scoreEmber) room.winner = 'cobalt';
          else if (room.scoreEmber > room.scoreCobalt) room.winner = 'ember';
          else room.winner = 'draw';
        }
      }

      const snapshot: MatchStateSnapshot = {
        matchId: room.id,
        mode: room.mode,
        region: room.region,
        timeRemainingSec: Math.round(room.timeRemainingSec),
        scoreCobalt: room.scoreCobalt,
        scoreEmber: room.scoreEmber,
        aliveCobalt,
        aliveEmber,
        scoreLimit: room.scoreLimit,
        phase: room.phase,
        winner: room.winner,
        tick: room.tick,
        plane: {
          active: room.plane.active,
          x: Number(room.plane.x.toFixed(2)),
          y: Number(room.plane.y.toFixed(2)),
          z: Number(room.plane.z.toFixed(2)),
          yaw: Number(room.plane.yaw.toFixed(3)),
          progress: Number(room.plane.progress.toFixed(3)),
        },
        vehicles: room.vehicles.map((v) => ({
          ...v,
          x: Number(v.x.toFixed(2)),
          y: Number(v.y.toFixed(2)),
          z: Number(v.z.toFixed(2)),
          yaw: Number(v.yaw.toFixed(3)),
          speed: Number(v.speed.toFixed(2)),
          steer: Number(v.steer.toFixed(2)),
        })),
        players: Array.from(room.players.values()).map((p) => ({
          id: p.id,
          callsign: p.callsign,
          team: p.team,
          isBot: p.isBot,
          botPolicy: p.botPolicy,
          platform: p.platform,
          inputMode: p.inputMode,
          x: Number(p.x.toFixed(2)),
          y: Number(p.y.toFixed(2)),
          z: Number(p.z.toFixed(2)),
          vx: Number(p.vx.toFixed(2)),
          vy: Number(p.vy.toFixed(2)),
          vz: Number(p.vz.toFixed(2)),
          yaw: Number(p.yaw.toFixed(3)),
          pitch: Number(p.pitch.toFixed(3)),
          hp: Math.round(p.hp),
          maxHp: p.maxHp,
          armor: Math.round(p.armor),
          maxArmor: p.maxArmor,
          healthKits: p.healthKits,
          maxHealthKits: p.maxHealthKits,
          healing: p.healing,
          dropPhase: p.dropPhase,
          vehicleId: p.vehicleId,
          alive: p.alive,
          crouching: p.crouching,
          ads: p.ads,
          telegraphing: p.telegraphing,
          kills: p.kills,
          deaths: p.deaths,
          destructionScore: p.destructionScore,
          damageDealt: Math.round(p.damageDealt),
          loadout: p.loadout,
          trustScore: Math.round(p.trustScore),
          speaking: p.speaking,
          muted: p.muted,
          pingMs: p.pingMs,
        })),
        destructibles: room.destructibles.map((d) => ({
          id: d.id,
          hp: Math.round(d.hp),
          maxHp: d.maxHp,
          destroyed: d.destroyed,
          cells: d.cells.map((c) => ({
            index: c.index,
            hp: Math.round(c.hp),
            deformLevel: c.deformLevel,
            breached: c.breached,
            dentDepth: Number(c.dentDepth.toFixed(2)),
          })),
        })),
        pickups: room.pickups.map((k) => ({
          id: k.id,
          kind: k.kind,
          x: k.x,
          y: k.y,
          z: k.z,
          available: k.available,
        })),
      };

      this.broadcastRoom(room, { type: 'match:state', snapshot });
      if (justEnded) {
        this.broadcastRoom(room, {
          type: 'match:ended',
          winner: room.winner,
          scoreCobalt: room.scoreCobalt,
          scoreEmber: room.scoreEmber,
          antiCheatReport: room.antiCheat.getReport(room.id, 20),
        });
      }
    }
  }

  private assignClientToActiveOrNewRoom(session: ClientSession, mode: GameMode, region: RegionId): void {
    this.leaveCurrentRoom(session);
    for (const room of this.rooms.values()) {
      if (room.phase === 'active' && room.mode === mode && room.plane.progress < 0.75) {
        const humans = Array.from(room.players.values()).filter((p) => !p.isBot);
        if (humans.length < 8) {
          const cobaltHumans = humans.filter((p) => p.team === 'cobalt').length;
          const emberHumans = humans.filter((p) => p.team === 'ember').length;
          const team: TeamId = cobaltHumans <= emberHumans ? 'cobalt' : 'ember';
          const botToReplace = Array.from(room.players.values()).find((p) => p.isBot && p.team === team);
          if (botToReplace) room.players.delete(botToReplace.id);

          this.addHumanToRoom(room, session, team);
          this.send(session.ws, {
            type: 'match:ready',
            matchId: room.id,
            team,
            mode: room.mode,
            region: room.region,
            playerId: session.id,
            plane: {
              active: room.plane.active,
              x: room.plane.x,
              y: room.plane.y,
              z: room.plane.z,
              yaw: room.plane.yaw,
              progress: room.plane.progress,
            },
          });
          return;
        }
      }
    }

    const room = this.createRoom(`arena-${Date.now().toString(36).slice(-5)}`, mode, region);
    this.addHumanToRoom(room, session, 'cobalt');
    this.fillBotsToSquadSize(room, 4);
    this.notifyRoomMatchReady(room);
  }

  private createRoom(id: string, mode: GameMode, region: RegionId): MatchRoom {
    const startX = -124;
    const startZ = -102;
    const endX = 124;
    const endZ = 102;
    const planeYaw = Math.atan2(-(endX - startX), -(endZ - startZ));

    const room: MatchRoom = {
      id,
      mode,
      region,
      createdAt: Date.now(),
      timeRemainingSec: 420,
      scoreCobalt: 0,
      scoreEmber: 0,
      scoreLimit: 4,
      phase: 'active',
      tick: 0,
      plane: {
        active: true,
        startX,
        startZ,
        endX,
        endZ,
        x: startX,
        y: PLANE_ALTITUDE,
        z: startZ,
        yaw: planeYaw,
        progress: 0.04,
      },
      vehicles: CAR_SPAWNS.map((c) => ({
        id: c.id,
        name: c.name,
        x: c.x,
        y: 0,
        z: c.z,
        yaw: c.yaw,
        speed: 0,
        steer: 0,
        color: c.color,
        driverId: null,
        hp: 300,
        maxHp: 300,
      })),
      players: new Map(),
      destructibles: createInitialDestructibles(),
      pickups: createInitialPickups().map((p) => ({ ...p, respawnAt: 0 })),
      grenades: [],
      antiCheat: new AntiCheatEngine(),
      lastTickMs: Date.now(),
      voicePeers: new Set(),
    };
    this.rooms.set(id, room);
    return room;
  }

  private addHumanToRoom(room: MatchRoom, session: ClientSession, team: TeamId): void {
    const now = Date.now();
    session.matchId = room.id;

    const player: InternalPlayer = {
      id: session.id,
      callsign: session.callsign,
      team,
      isBot: false,
      platform: session.platform,
      inputMode: session.inputMode,
      x: room.plane.x,
      y: room.plane.y,
      z: room.plane.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: room.plane.yaw,
      pitch: -0.35,
      hp: 100,
      maxHp: 100,
      armor: 50,
      maxArmor: 50,
      healthKits: 1,
      maxHealthKits: 3,
      healing: false,
      dropPhase: 'plane',
      vehicleId: null,
      alive: true,
      crouching: false,
      ads: false,
      telegraphing: false,
      kills: 0,
      deaths: 0,
      destructionScore: 0,
      damageDealt: 0,
      loadout: { ...session.loadout },
      trustScore: 100,
      speaking: false,
      muted: false,
      pingMs: 18,
      spawnProtectedUntil: now + 18000,
      vehicleTransitionUntil: 0,
      lastShotAt: 0,
      botEjectAt: 0,
      botDropTargetX: 0,
      botDropTargetZ: 0,
      botTargetId: null,
      botStrafeDir: 1,
      botThinkAt: 0,
      telegraphUntil: 0,
      telegraphTargetPos: null,
    };
    room.players.set(player.id, player);
    room.antiCheat.registerPlayer(player.id, { x: player.x, y: player.y, z: player.z }, now);
  }

  private fillBotsToSquadSize(room: MatchRoom, squadSize: number): void {
    const policies: Array<'flanker' | 'demolition' | 'overwatch'> = [
      'flanker',
      'demolition',
      'overwatch',
      'flanker',
    ];
    const platforms: PlatformKind[] = ['pc', 'console', 'pc', 'mobile'];
    const chassisPool: Array<WeaponLoadout['chassis']> = ['carbine', 'rail_lmg', 'dmr', 'carbine'];

    for (const team of ['cobalt', 'ember'] as TeamId[]) {
      let current = Array.from(room.players.values()).filter((p) => p.team === team).length;
      let idx = 0;
      while (current < squadSize) {
        const botId = `bot-${team}-${current}-${Math.random().toString(36).slice(2, 5)}`;
        const callsigns = team === 'cobalt' ? BOT_CALLSIGNS_COBALT : BOT_CALLSIGNS_EMBER;
        const policy = policies[idx % policies.length];
        const now = Date.now();
        const dropDelayMs = team === 'cobalt' ? 1800 + idx * 1400 : 3200 + idx * 1600;
        const targetOffsetSign = team === 'cobalt' ? -1 : 1;

        room.players.set(botId, {
          id: botId,
          callsign: callsigns[current % callsigns.length],
          team,
          isBot: true,
          botPolicy: policy,
          platform: platforms[idx % platforms.length],
          inputMode: platforms[idx % platforms.length] === 'mobile' ? 'touch' : 'gamepad',
          x: room.plane.x,
          y: room.plane.y,
          z: room.plane.z,
          vx: 0,
          vy: 0,
          vz: 0,
          yaw: room.plane.yaw,
          pitch: 0,
          hp: 100,
          maxHp: 100,
          armor: 35,
          maxArmor: 50,
          healthKits: 1,
          maxHealthKits: 3,
          healing: false,
          dropPhase: 'plane',
          vehicleId: null,
          alive: true,
          crouching: false,
          ads: false,
          telegraphing: false,
          kills: 0,
          deaths: 0,
          destructionScore: 0,
          damageDealt: 0,
          loadout: {
            chassis: chassisPool[idx % chassisPool.length],
            barrel: policy === 'demolition' ? 'breacher' : 'heavy_rifled',
            optic: policy === 'overwatch' ? 'acog' : 'holo',
            magazine: 'standard_mag',
            underbarrel: 'vertical_grip',
            finishColor: team === 'cobalt' ? '#2d6cdf' : '#d9532f',
          },
          trustScore: 100,
          speaking: false,
          muted: false,
          pingMs: 12,
          spawnProtectedUntil: now + 18000,
          vehicleTransitionUntil: 0,
          lastShotAt: now + 6000 + idx * 800,
          botEjectAt: now + dropDelayMs,
          botDropTargetX: targetOffsetSign * (24 + idx * 16),
          botDropTargetZ: targetOffsetSign * (20 + (idx % 2) * 28),
          botTargetId: null,
          botStrafeDir: idx % 2 === 0 ? 1 : -1,
          botThinkAt: now + 1000 + idx * 350,
          telegraphUntil: 0,
          telegraphTargetPos: null,
        });
        current += 1;
        idx += 1;
      }
    }
  }

  private notifyRoomMatchReady(room: MatchRoom): void {
    for (const p of room.players.values()) {
      if (p.isBot) continue;
      const client = this.clients.get(p.id);
      if (client) {
        this.send(client.ws, {
          type: 'match:ready',
          matchId: room.id,
          team: p.team,
          mode: room.mode,
          region: room.region,
          playerId: p.id,
          plane: {
            active: room.plane.active,
            x: room.plane.x,
            y: room.plane.y,
            z: room.plane.z,
            yaw: room.plane.yaw,
            progress: room.plane.progress,
          },
        });
      }
    }
  }

  private resolveServerShot(
    room: MatchRoom,
    shooter: InternalPlayer,
    origin: Vec3,
    dir: Vec3,
    now: number
  ): void {
    const stats = computeWeaponStats(shooter.loadout);
    const worldHit = raycastArenaWorld(origin, dir, stats.maxRange, room.destructibles);
    let maxDist = worldHit ? worldHit.distance : stats.maxRange;

    let hitPlayer: InternalPlayer | null = null;
    let hitHead = false;
    let hitDist = maxDist;

    for (const target of room.players.values()) {
      if (
        target.id === shooter.id ||
        target.team === shooter.team ||
        !target.alive ||
        target.dropPhase === 'plane'
      ) {
        continue;
      }
      if (now < target.spawnProtectedUntil) continue;

      const bodyHeight = target.crouching ? 0.8 : PLAYER_HEIGHT;
      const toTargetX = target.x - origin.x;
      const toTargetY = target.y + bodyHeight * 0.55 - origin.y;
      const toTargetZ = target.z - origin.z;

      const proj = toTargetX * dir.x + toTargetY * dir.y + toTargetZ * dir.z;
      if (proj < 0.2 || proj > hitDist) continue;

      const closestX = origin.x + dir.x * proj;
      const closestY = origin.y + dir.y * proj;
      const closestZ = origin.z + dir.z * proj;

      const horizErr = Math.hypot(closestX - target.x, closestZ - target.z);
      const vertErr = closestY - target.y;
      if (horizErr <= 0.46 && vertErr >= 0 && vertErr <= bodyHeight + 0.12) {
        hitDist = proj;
        hitPlayer = target;
        hitHead = vertErr >= bodyHeight - 0.25;
      }
    }

    if (hitPlayer) {
      const dmg = Math.round(stats.damage * (hitHead ? stats.headshotMultiplier : 1));
      this.applyDamageToPlayer(room, hitPlayer, shooter, dmg, stats.name, hitHead, now);
      this.broadcastRoom(room, {
        type: 'combat:tracer',
        shooterId: shooter.id,
        team: shooter.team,
        from: origin,
        to: {
          x: origin.x + dir.x * hitDist,
          y: origin.y + dir.y * hitDist,
          z: origin.z + dir.z * hitDist,
        },
        hitKind: 'player',
        headshot: hitHead,
      });
      return;
    }

    if (worldHit) {
      const impactPos: Vec3 = {
        x: origin.x + dir.x * worldHit.distance,
        y: origin.y + dir.y * worldHit.distance,
        z: origin.z + dir.z * worldHit.distance,
      };
      if (worldHit.hitType === 'destructible' && worldHit.destructibleId) {
        const structDmg = Math.round(stats.damage * stats.destructionMultiplier);
        this.damageDestructible(
          room,
          worldHit.destructibleId,
          worldHit.cellIndex ?? 0,
          structDmg,
          shooter,
          now,
          impactPos
        );
      }
      this.broadcastRoom(room, {
        type: 'combat:tracer',
        shooterId: shooter.id,
        team: shooter.team,
        from: origin,
        to: impactPos,
        hitKind: worldHit.hitType,
      });
    }
  }

  private damageDestructible(
    room: MatchRoom,
    destructibleId: string,
    cellIndex: number,
    damage: number,
    attacker: InternalPlayer,
    now: number,
    impactPoint?: Vec3
  ): void {
    const item = room.destructibles.find((d) => d.id === destructibleId);
    if (!item || item.destroyed) return;

    const result = applyDamageToModularCell(item, cellIndex, damage, impactPoint);
    if (!result) return;

    this.broadcastRoom(room, {
      type: 'world:module_deformed',
      id: item.id,
      cellIndex: result.cell.index,
      hp: Math.round(result.cell.hp),
      maxHp: result.cell.maxHp,
      deformLevel: result.cell.deformLevel,
      breached: result.cell.breached,
      dentDepth: Number(result.cell.dentDepth.toFixed(2)),
      structureHp: Math.round(item.hp),
      structureMaxHp: item.maxHp,
      structureDestroyed: result.structureDestroyed,
      impactPoint,
      attackerId: attacker.id,
    });

    if (result.newlyBreached && !result.structureDestroyed) {
      attacker.destructionScore += 25;
    }

    if (result.structureDestroyed) {
      attacker.destructionScore += item.explosive ? 150 : 100;
      this.broadcastRoom(room, {
        type: 'world:destructible_destroyed',
        id: item.id,
        kind: item.kind,
        x: item.x,
        y: item.y,
        z: item.z,
        explosive: item.explosive,
        attackerId: attacker.id,
      });

      if (item.explosive) {
        this.triggerExplosion(
          room,
          { x: item.x, y: item.y + 0.8, z: item.z },
          item.explosionRadius,
          item.explosionDamage,
          attacker,
          'Fuel Drum Blast',
          now
        );
      }
    }
  }

  private triggerExplosion(
    room: MatchRoom,
    center: Vec3,
    radius: number,
    maxDamage: number,
    attacker: InternalPlayer,
    weaponName: string,
    now: number
  ): void {
    this.broadcastRoom(room, {
      type: 'world:explosion',
      x: center.x,
      y: center.y,
      z: center.z,
      radius,
    });

    for (const p of room.players.values()) {
      if (!p.alive || p.dropPhase !== 'landed' || now < p.spawnProtectedUntil) continue;
      const d = Math.hypot(p.x - center.x, p.y + 0.8 - center.y, p.z - center.z);
      if (d <= radius) {
        const falloff = 1 - d / radius;
        const dmg = Math.round(maxDamage * falloff);
        if (dmg > 4 && (p.team !== attacker.team || p.id === attacker.id)) {
          this.applyDamageToPlayer(room, p, attacker, dmg, weaponName, false, now, true);
        }
      }
    }

    for (const struct of room.destructibles) {
      if (struct.destroyed) continue;
      for (const cell of struct.cells) {
        if (struct.destroyed) break;
        if (cell.breached) continue;
        const b = getCellWorldBounds(struct, cell);
        const cx = (b.minX + b.maxX) * 0.5;
        const cy = (b.minY + b.maxY) * 0.5;
        const cz = (b.minZ + b.maxZ) * 0.5;
        const d = Math.hypot(cx - center.x, cy - center.y, cz - center.z);
        if (d <= radius) {
          const cellDmg = Math.round(maxDamage * 2.1 * (1 - d / radius));
          if (cellDmg > 0) {
            this.damageDestructible(room, struct.id, cell.index, cellDmg, attacker, now, {
              x: cx,
              y: cy,
              z: cz,
            });
          }
        }
      }
    }
  }

  private applyDamageToPlayer(
    room: MatchRoom,
    victim: InternalPlayer,
    attacker: InternalPlayer,
    damage: number,
    weaponName: string,
    headshot: boolean,
    now: number,
    fromExplosion = false
  ): void {
    if (!victim.alive) return;
    let remaining = damage;
    if (victim.armor > 0) {
      const absorbed = Math.min(victim.armor, Math.round(remaining * 0.55));
      victim.armor -= absorbed;
      remaining -= absorbed;
    }
    victim.hp = Math.max(0, victim.hp - remaining);
    if (attacker.id !== victim.id) {
      attacker.damageDealt += damage;
    }

    if (!victim.isBot) {
      const vc = this.clients.get(victim.id);
      if (vc) {
        this.send(vc.ws, {
          type: 'combat:damaged',
          amount: damage,
          fromX: attacker.x,
          fromZ: attacker.z,
          hp: victim.hp,
          armor: victim.armor,
        });
      }
    }

    if (!attacker.isBot && attacker.id !== victim.id) {
      const ac = this.clients.get(attacker.id);
      if (ac) {
        this.send(ac.ws, {
          type: 'combat:hit_confirm',
          victimId: victim.id,
          damage,
          headshot,
          killed: victim.hp <= 0,
        });
      }
    }

    // Permadeath elimination — no respawn!
    if (victim.hp <= 0) {
      victim.alive = false;
      victim.healing = false;
      victim.deaths += 1;
      victim.telegraphing = false;
      this.releasePlayerVehicle(room, victim.id);

      if (attacker.id !== victim.id) {
        attacker.kills += 1;
        if (attacker.team === 'cobalt') room.scoreCobalt += 1;
        else room.scoreEmber += 1;
      }

      const feed: KillFeedItem = {
        id: `kill-${this.killSeq++}`,
        killerCallsign: attacker.callsign,
        killerTeam: attacker.team,
        victimCallsign: victim.callsign,
        victimTeam: victim.team,
        weaponName,
        headshot,
        destructibleKill: fromExplosion,
        timestamp: now,
      };
      this.broadcastRoom(room, { type: 'combat:kill', feed });
    }
  }

  private stepGrenades(room: MatchRoom, dt: number, now: number): void {
    const remaining: PendingGrenade[] = [];
    for (const g of room.grenades) {
      g.vy -= 16.5 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.z += g.vz * dt;
      const floor = groundHeightAt(g.x, g.z, STATIC_OBSTACLES, g.y);
      if (g.y < floor + 0.16) {
        g.y = floor + 0.16;
        g.vy = Math.abs(g.vy) * 0.42;
        g.vx *= 0.65;
        g.vz *= 0.65;
      }

      if (now >= g.explodeAt) {
        const owner = room.players.get(g.ownerId);
        if (owner) {
          this.triggerExplosion(
            room,
            { x: g.x, y: g.y, z: g.z },
            8.5,
            115,
            owner,
            'M67 Breacher Frag',
            now
          );
        }
      } else {
        remaining.push(g);
      }
    }
    room.grenades = remaining;
  }

  private stepBots(room: MatchRoom, dt: number, now: number): void {
    let activeAttackers = 0;

    for (const bot of room.players.values()) {
      if (!bot.isBot || !bot.alive) continue;

      // 1. Bot still riding drop plane -> eject at staggered timing
      if (bot.dropPhase === 'plane') {
        if (now >= bot.botEjectAt) {
          bot.dropPhase = 'freefall';
          bot.y = room.plane.y - 2.0;
        }
        continue;
      }

      // 2. Bot skydiving / parachuting to landing zone
      if (bot.dropPhase === 'freefall' || bot.dropPhase === 'parachute') {
        if (bot.dropPhase === 'freefall' && bot.y <= 28) {
          bot.dropPhase = 'parachute';
        }
        const fallSpeed = bot.dropPhase === 'freefall' ? 21.0 : 9.0;
        const glideSpeed = bot.dropPhase === 'freefall' ? 9.5 : 11.5;
        const dx = bot.botDropTargetX - bot.x;
        const dz = bot.botDropTargetZ - bot.z;
        const d = Math.hypot(dx, dz) || 1;
        if (d > 2) {
          bot.x += (dx / d) * glideSpeed * dt;
          bot.z += (dz / d) * glideSpeed * dt;
          bot.yaw = Math.atan2(-dx, -dz);
        }
        bot.y -= fallSpeed * dt;
        const groundH = groundHeightAt(bot.x, bot.z, STATIC_OBSTACLES, bot.y);
        if (bot.y <= groundH) {
          bot.y = groundH;
          bot.dropPhase = 'landed';
          bot.spawnProtectedUntil = now + 2000;
        }
        continue;
      }

      // 3. Landed combat navigation & firing
      let nearestEnemy: InternalPlayer | null = null;
      let nearestDist = Infinity;
      for (const other of room.players.values()) {
        if (other.team === bot.team || !other.alive || other.dropPhase !== 'landed') continue;
        const d = Math.hypot(other.x - bot.x, other.z - bot.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearestEnemy = other;
        }
      }
      if (!nearestEnemy) continue;

      if (now >= bot.botThinkAt) {
        bot.botThinkAt = now + 900 + Math.random() * 600;
        if (Math.random() < 0.35) bot.botStrafeDir *= -1;
      }

      let goalX = nearestEnemy.x;
      let goalZ = nearestEnemy.z;
      let moveSpeed = 5.1;

      if (bot.botPolicy === 'flanker') {
        const angle =
          Math.atan2(nearestEnemy.z - bot.z, nearestEnemy.x - bot.x) + bot.botStrafeDir * 0.72;
        goalX = bot.x + Math.cos(angle) * 14;
        goalZ = bot.z + Math.sin(angle) * 14;
        moveSpeed = 5.9;
      } else if (bot.botPolicy === 'demolition') {
        const nearbyCover = room.destructibles.find(
          (d) => !d.destroyed && Math.hypot(d.x - bot.x, d.z - bot.z) < 28
        );
        if (nearbyCover && nearestDist > 16) {
          goalX = nearbyCover.x;
          goalZ = nearbyCover.z;
        }
        moveSpeed = 4.8;
      } else if (bot.botPolicy === 'overwatch') {
        const desiredDist = 28;
        if (nearestDist < desiredDist - 4) {
          goalX = bot.x - (nearestEnemy.x - bot.x);
          goalZ = bot.z - (nearestEnemy.z - bot.z);
        }
        moveSpeed = 4.4;
      }

      const dx = goalX - bot.x;
      const dz = goalZ - bot.z;
      const gDist = Math.hypot(dx, dz) || 1;
      if (nearestDist > 11 || bot.botPolicy === 'flanker') {
        const nextX = bot.x + (dx / gDist) * moveSpeed * dt;
        const nextZ = bot.z + (dz / gDist) * moveSpeed * dt;
        const resolved = resolveHorizontalCollision(
          nextX,
          bot.y,
          nextZ,
          PLAYER_RADIUS,
          room.destructibles
        );
        bot.vx = (resolved.x - bot.x) / dt;
        bot.vz = (resolved.z - bot.z) / dt;
        bot.x = resolved.x;
        bot.z = resolved.z;
        bot.y = groundHeightAt(bot.x, bot.z, STATIC_OBSTACLES, bot.y);
      } else {
        bot.vx = 0;
        bot.vz = 0;
      }

      const lookDx = nearestEnemy.x - bot.x;
      const lookDz = nearestEnemy.z - bot.z;
      bot.yaw = Math.atan2(-lookDx, -lookDz);

      const eyeOrigin: Vec3 = { x: bot.x, y: bot.y + PLAYER_EYE_HEIGHT, z: bot.z };
      const targetPos: Vec3 = {
        x: nearestEnemy.x,
        y: nearestEnemy.y + PLAYER_HEIGHT * 0.72,
        z: nearestEnemy.z,
      };
      const aimX = targetPos.x - eyeOrigin.x;
      const aimY = targetPos.y - eyeOrigin.y;
      const aimZ = targetPos.z - eyeOrigin.z;
      const aimLen = Math.hypot(aimX, aimY, aimZ) || 1;
      const aimDir: Vec3 = { x: aimX / aimLen, y: aimY / aimLen, z: aimZ / aimLen };

      const worldHit = raycastArenaWorld(eyeOrigin, aimDir, aimLen, room.destructibles);
      const hasLos = !worldHit || worldHit.distance >= aimLen - 0.8;

      if (bot.botPolicy === 'demolition' && worldHit?.hitType === 'destructible' && now - bot.lastShotAt > 560) {
        bot.lastShotAt = now;
        this.resolveServerShot(room, bot, eyeOrigin, aimDir, now);
        continue;
      }

      if (hasLos && nearestDist < 76 && activeAttackers < 3) {
        activeAttackers += 1;
        if (bot.botPolicy === 'overwatch') {
          if (!bot.telegraphing && now - bot.lastShotAt > 2000) {
            bot.telegraphing = true;
            bot.telegraphUntil = now + 550;
            bot.telegraphTargetPos = targetPos;
          } else if (bot.telegraphing && now >= bot.telegraphUntil) {
            bot.telegraphing = false;
            bot.lastShotAt = now;
            const jitter = 0.038;
            const shotDir = {
              x: aimDir.x + (Math.random() - 0.5) * jitter,
              y: aimDir.y + (Math.random() - 0.5) * jitter,
              z: aimDir.z + (Math.random() - 0.5) * jitter,
            };
            this.resolveServerShot(room, bot, eyeOrigin, shotDir, now);
          }
        } else {
          const interval = bot.botPolicy === 'flanker' ? 580 : 680;
          if (now - bot.lastShotAt > interval) {
            bot.lastShotAt = now;
            const jitter = 0.068;
            const shotDir = {
              x: aimDir.x + (Math.random() - 0.5) * jitter,
              y: aimDir.y + (Math.random() - 0.5) * jitter,
              z: aimDir.z + (Math.random() - 0.5) * jitter,
            };
            this.resolveServerShot(room, bot, eyeOrigin, shotDir, now);
          }
        }
      } else {
        bot.telegraphing = false;
      }
    }
  }

  private cleanupEmptyRoom(room: MatchRoom): void {
    const hasHumans = Array.from(room.players.values()).some((p) => !p.isBot);
    if (!hasHumans) {
      this.rooms.delete(room.id);
    }
  }

  private broadcastRoom(room: MatchRoom, payload: Record<string, unknown>, excludeId?: string): void {
    const raw = JSON.stringify(payload);
    for (const p of room.players.values()) {
      if (p.isBot || p.id === excludeId) continue;
      const client = this.clients.get(p.id);
      if (client && client.matchId === room.id && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(raw);
      }
    }
  }

  private send(ws: WebSocket, payload: Record<string, unknown>): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }
}
