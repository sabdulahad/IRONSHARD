import type { GameMode, MatchmakingLobbyUpdate, MatchmakingTicket, RegionId, TeamId } from './types.ts';

export interface BalancedMatchAssignment {
  matchId: string;
  region: RegionId;
  mode: GameMode;
  cobalt: MatchmakingTicket[];
  ember: MatchmakingTicket[];
  avgMmrCobalt: number;
  avgMmrEmber: number;
}

export class Matchmaker {
  private queue: MatchmakingTicket[] = [];
  private matchCounter = 1;

  enqueue(ticket: MatchmakingTicket): void {
    this.dequeue(ticket.playerId);
    this.queue.push(ticket);
  }

  dequeue(playerId: string): void {
    this.queue = this.queue.filter((t) => t.playerId !== playerId);
  }

  getQueueLength(): number {
    return this.queue.length;
  }

  getTicketStatus(playerId: string, nowMs: number): MatchmakingLobbyUpdate | null {
    const ticket = this.queue.find((t) => t.playerId === playerId);
    if (!ticket) return null;
    const waitSec = Math.max(0, (nowMs - ticket.enqueuedAt) / 1000);
    const tolerance = 120 + Math.floor(waitSec * 35);
    const compatible = this.findCompatibleTickets(ticket, nowMs, tolerance);
    return {
      status: compatible.length >= 2 ? 'forming' : 'queued',
      queueWaitSec: Number(waitSec.toFixed(1)),
      estimatedWaitSec: Math.max(1, Math.round(3 - waitSec)),
      region: ticket.region,
      mode: ticket.mode,
      mmrBracket: `${Math.max(400, ticket.mmr - tolerance)}-${ticket.mmr + tolerance}`,
      playersFound: compatible.length,
      targetPlayers: 8,
      crossplayActive: ticket.crossplayEnabled,
    };
  }

  findCompatibleTickets(anchor: MatchmakingTicket, nowMs: number, toleranceOverride?: number): MatchmakingTicket[] {
    const waitSec = Math.max(0, (nowMs - anchor.enqueuedAt) / 1000);
    const mmrTolerance = toleranceOverride ?? 120 + waitSec * 35;

    return this.queue.filter((candidate) => {
      if (candidate.mode !== anchor.mode) return false;
      // Same region preferred, expand globally after 6s
      if (waitSec < 6 && candidate.region !== anchor.region) return false;
      // Respect crossplay preference
      if (!anchor.crossplayEnabled && candidate.platform !== anchor.platform) return false;
      if (!candidate.crossplayEnabled && candidate.platform !== anchor.platform) return false;
      return Math.abs(candidate.mmr - anchor.mmr) <= mmrTolerance;
    });
  }

  popBalancedMatch(nowMs: number, maxSquadSize = 4, instantThresholdWaitSec = 1.2): BalancedMatchAssignment | null {
    if (this.queue.length === 0) return null;

    const anchor = this.queue[0];
    const waitSec = (nowMs - anchor.enqueuedAt) / 1000;
    const compatible = this.findCompatibleTickets(anchor, nowMs);

    const maxPlayers = maxSquadSize * 2;
    const canStart = compatible.length >= maxPlayers || (compatible.length >= 1 && waitSec >= instantThresholdWaitSec);
    if (!canStart) return null;

    const selected = compatible.slice(0, maxPlayers);
    const selectedIds = new Set(selected.map((s) => s.playerId));
    this.queue = this.queue.filter((t) => !selectedIds.has(t.playerId));

    // Snake-draft sorted by MMR descending so both squads have balanced skill
    const sorted = [...selected].sort((a, b) => b.mmr - a.mmr);
    const cobalt: MatchmakingTicket[] = [];
    const ember: MatchmakingTicket[] = [];
    let sumCobalt = 0;
    let sumEmber = 0;

    for (const player of sorted) {
      if (cobalt.length < maxSquadSize && (sumCobalt <= sumEmber || ember.length >= maxSquadSize)) {
        cobalt.push(player);
        sumCobalt += player.mmr;
      } else {
        ember.push(player);
        sumEmber += player.mmr;
      }
    }

    const matchId = `arena-${this.matchCounter++}-${Math.floor(nowMs % 10000)}`;
    return {
      matchId,
      region: anchor.region,
      mode: anchor.mode,
      cobalt,
      ember,
      avgMmrCobalt: cobalt.length ? Math.round(sumCobalt / cobalt.length) : anchor.mmr,
      avgMmrEmber: ember.length ? Math.round(sumEmber / ember.length) : anchor.mmr,
    };
  }

  static pickBalancedBotTeam(cobaltCount: number, emberCount: number): TeamId {
    return cobaltCount <= emberCount ? 'cobalt' : 'ember';
  }
}
