import type { AntiCheatReport, AntiCheatViolation, ComputedWeaponStats, Vec3 } from './types.ts';

interface PlayerAuditState {
  lastPos: Vec3;
  lastMoveTs: number;
  lastFireTs: number;
  packetWindowStart: number;
  packetCount: number;
  trustScore: number;
  flaggedCount: number;
}

export class AntiCheatEngine {
  private states = new Map<string, PlayerAuditState>();
  private recentFlags: AntiCheatViolation[] = [];
  private totalViolationsBlocked = 0;

  static readonly MAX_BASE_SPEED_MPS = 12.2; // Sprint + slight slope tolerance
  static readonly MAX_TELEPORT_DIST = 24.0;
  static readonly MAX_PACKETS_PER_SEC = 110;

  registerPlayer(playerId: string, pos: Vec3, nowMs: number): void {
    this.states.set(playerId, {
      lastPos: { ...pos },
      lastMoveTs: nowMs,
      lastFireTs: 0,
      packetWindowStart: nowMs,
      packetCount: 0,
      trustScore: 100,
      flaggedCount: 0,
    });
  }

  unregisterPlayer(playerId: string): void {
    this.states.delete(playerId);
  }

  resetPosition(playerId: string, pos: Vec3, nowMs: number): void {
    const st = this.states.get(playerId);
    if (!st) return;
    st.lastPos = { ...pos };
    st.lastMoveTs = nowMs;
  }

  validatePacketRate(playerId: string, callsign: string, nowMs: number): boolean {
    const st = this.states.get(playerId);
    if (!st) return true;
    if (nowMs - st.packetWindowStart >= 1000) {
      st.packetWindowStart = nowMs;
      st.packetCount = 1;
      return true;
    }
    st.packetCount += 1;
    if (st.packetCount > AntiCheatEngine.MAX_PACKETS_PER_SEC) {
      this.recordViolation(st, {
        playerId,
        callsign,
        type: 'PACKET_FLOOD',
        severity: 'warn',
        detail: `Packet flood ${st.packetCount}/s`,
        timestamp: nowMs,
      });
      return false;
    }
    return true;
  }

  validateMovement(
    playerId: string,
    callsign: string,
    nextPos: Vec3,
    nowMs: number,
    moveSpeedMultiplier = 1.0,
    maxSpeedOverride?: number
  ): { accepted: boolean; correctedPos: Vec3; violation?: AntiCheatViolation } {
    const st = this.states.get(playerId);
    if (!st) {
      this.registerPlayer(playerId, nextPos, nowMs);
      return { accepted: true, correctedPos: nextPos };
    }

    // Jitter-tolerant time window (prevents bunched WS packets from triggering false SPEED_HACK rubberbands)
    const rawDtSec = (nowMs - st.lastMoveTs) / 1000;
    const dtSec = Math.max(0.085, rawDtSec);
    const dx = nextPos.x - st.lastPos.x;
    const dz = nextPos.z - st.lastPos.z;
    const horizDist = Math.hypot(dx, dz);
    const horizSpeed = horizDist / dtSec;
    const baseCap = maxSpeedOverride ?? AntiCheatEngine.MAX_BASE_SPEED_MPS * Math.max(1.0, moveSpeedMultiplier);
    const allowedSpeed = baseCap * 1.45;

    if (horizDist > AntiCheatEngine.MAX_TELEPORT_DIST && rawDtSec < 0.6) {
      const violation: AntiCheatViolation = {
        playerId,
        callsign,
        type: 'TELEPORT',
        severity: 'kick',
        detail: `Impossible displacement ${horizDist.toFixed(1)}m in ${(rawDtSec * 1000).toFixed(0)}ms`,
        timestamp: nowMs,
      };
      this.recordViolation(st, violation);
      return { accepted: false, correctedPos: { ...st.lastPos }, violation };
    }

    if (horizSpeed > allowedSpeed) {
      const violation: AntiCheatViolation = {
        playerId,
        callsign,
        type: 'SPEED_HACK',
        severity: 'warn',
        detail: `Speed ${horizSpeed.toFixed(1)}m/s > limit ${allowedSpeed.toFixed(1)}m/s`,
        timestamp: nowMs,
      };
      this.recordViolation(st, violation);
      const maxLegalDist = allowedSpeed * dtSec;
      const scale = maxLegalDist / horizDist;
      const clamped: Vec3 = {
        x: st.lastPos.x + dx * scale,
        y: nextPos.y,
        z: st.lastPos.z + dz * scale,
      };
      st.lastPos = { ...clamped };
      st.lastMoveTs = nowMs;
      return { accepted: false, correctedPos: clamped, violation };
    }

    st.lastPos = { ...nextPos };
    st.lastMoveTs = nowMs;
    st.trustScore = Math.min(100, st.trustScore + 0.05);
    return { accepted: true, correctedPos: nextPos };
  }

  validateFire(
    playerId: string,
    callsign: string,
    stats: ComputedWeaponStats,
    reportedRange: number,
    nowMs: number
  ): { accepted: boolean; violation?: AntiCheatViolation } {
    const st = this.states.get(playerId);
    if (!st) return { accepted: true };

    const elapsedSec = (nowMs - st.lastFireTs) / 1000;
    const minIntervalSec = stats.fireIntervalSec * 0.78; // 22% network jitter allowance
    if (st.lastFireTs > 0 && elapsedSec < minIntervalSec) {
      const violation: AntiCheatViolation = {
        playerId,
        callsign,
        type: 'RAPID_FIRE',
        severity: 'warn',
        detail: `Fire interval ${(elapsedSec * 1000).toFixed(0)}ms < ${(minIntervalSec * 1000).toFixed(0)}ms`,
        timestamp: nowMs,
      };
      this.recordViolation(st, violation);
      return { accepted: false, violation };
    }

    if (reportedRange > stats.maxRange * 1.15) {
      const violation: AntiCheatViolation = {
        playerId,
        callsign,
        type: 'RANGE_IMPLAUSIBLE',
        severity: 'warn',
        detail: `Hit range ${reportedRange.toFixed(1)}m > max ${stats.maxRange}m`,
        timestamp: nowMs,
      };
      this.recordViolation(st, violation);
      return { accepted: false, violation };
    }

    st.lastFireTs = nowMs;
    return { accepted: true };
  }

  getTrustScore(playerId: string): number {
    return Math.round(this.states.get(playerId)?.trustScore ?? 100);
  }

  getReport(matchId: string, tickRateHz: number): AntiCheatReport {
    let verifiedPlayers = 0;
    for (const st of this.states.values()) {
      if (st.trustScore >= 75) verifiedPlayers += 1;
    }
    return {
      engineVersion: 'VANGUARD-AC v4.2',
      tickRateHz,
      verifiedPlayers,
      totalViolationsBlocked: this.totalViolationsBlocked,
      recentFlags: this.recentFlags.slice(0, 8),
      matchIntegrityHash: `VG-${matchId.slice(0, 8).toUpperCase()}-${this.totalViolationsBlocked === 0 ? 'CLEAN' : 'FILTERED'}`,
    };
  }

  private recordViolation(st: PlayerAuditState, violation: AntiCheatViolation): void {
    this.totalViolationsBlocked += 1;
    st.flaggedCount += 1;
    st.trustScore = Math.max(0, st.trustScore - (violation.severity === 'kick' ? 35 : 12));
    this.recentFlags.unshift(violation);
    if (this.recentFlags.length > 24) this.recentFlags.pop();
  }
}
