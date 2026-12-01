import type { ComputedWeaponStats, WeaponLoadout } from '../shared/types.ts';
import {
  BARREL_OPTIONS,
  CHASSIS_CATALOG,
  computeWeaponStats,
  DEFAULT_LOADOUT,
  MAGAZINE_OPTIONS,
  OPTIC_OPTIONS,
  sanitizeLoadout,
  UNDERBARREL_OPTIONS,
  WEAPON_FINISHES,
} from '../shared/weapons.ts';

export interface PlayerLoadoutRecord {
  playerId: string;
  loadout: WeaponLoadout;
  stats: ComputedWeaponStats;
  savedAt: number;
}

export class WeaponService {
  private records = new Map<string, PlayerLoadoutRecord>();

  public getCatalog() {
    return {
      chassis: Object.values(CHASSIS_CATALOG),
      barrels: BARREL_OPTIONS,
      optics: OPTIC_OPTIONS,
      magazines: MAGAZINE_OPTIONS,
      underbarrels: UNDERBARREL_OPTIONS,
      finishes: WEAPON_FINISHES,
      defaultLoadout: DEFAULT_LOADOUT,
    };
  }

  public getPlayerLoadout(playerId: string): PlayerLoadoutRecord {
    const cleanId = this.normalizePlayerId(playerId);
    const existing = this.records.get(cleanId);
    if (existing) {
      return existing;
    }
    const loadout = { ...DEFAULT_LOADOUT };
    const record: PlayerLoadoutRecord = {
      playerId: cleanId,
      loadout,
      stats: computeWeaponStats(loadout),
      savedAt: Date.now(),
    };
    this.records.set(cleanId, record);
    return record;
  }

  public savePlayerLoadout(playerId: string, partial: Partial<WeaponLoadout>): PlayerLoadoutRecord {
    const cleanId = this.normalizePlayerId(playerId);
    const current = this.records.get(cleanId)?.loadout ?? DEFAULT_LOADOUT;
    const merged = sanitizeLoadout({ ...current, ...partial });
    const record: PlayerLoadoutRecord = {
      playerId: cleanId,
      loadout: merged,
      stats: computeWeaponStats(merged),
      savedAt: Date.now(),
    };
    this.records.set(cleanId, record);
    return record;
  }

  private normalizePlayerId(playerId: string): string {
    const trimmed = String(playerId ?? '').trim().slice(0, 48);
    return trimmed.length > 0 ? trimmed : 'guest';
  }
}
