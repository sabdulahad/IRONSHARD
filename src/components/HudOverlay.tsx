import React, { useEffect, useRef } from 'react';
import type { HudTelemetry } from '../game/ArenaEngine.ts';
import { ARENA_HALF_SIZE, HOUSES, ROAD_SEGMENTS, YARD_TREES } from '../shared/mapData.ts';
import type {
  DestructibleStructure,
  InputMode,
  KillFeedItem,
  MatchStateSnapshot,
  PickupKit,
  PlaneState,
  PlayerSnapshot,
  TeamId,
  VehicleSnapshot,
  WeaponLoadout,
} from '../shared/types.ts';
import { computeWeaponStats } from '../shared/weapons.ts';

interface HudOverlayProps {
  telemetry: HudTelemetry;
  matchSnapshot: MatchStateSnapshot | null;
  localPlayerId: string | null;
  localTeam: TeamId;
  loadout: WeaponLoadout;
  killFeed: KillFeedItem[];
  inputMode: InputMode;
  audioMuted: boolean;
  voiceMuted: boolean;
  voiceSpeaking: boolean;
  voiceLevel: number;
  voiceOpenMic: boolean;
  getMinimapSnapshot: () => {
    localPos: { x: number; z: number; yaw: number };
    destructibles: DestructibleStructure[];
    pickups: PickupKit[];
    vehicles: VehicleSnapshot[];
    plane: PlaneState;
    players: PlayerSnapshot[];
    localPlayerId: string | null;
    localTeam: TeamId;
  };
  onToggleAudioMute: () => void;
  onToggleVoiceMode: () => void;
  onOpenArmory: () => void;
  onPause: () => void;
  onUseMedkit: () => void;
  onEjectPlane: () => void;
  onDeployParachute: () => void;
  onToggleVehicle: () => void;
  onReturnTitle: () => void;
  onTouchControl: (moveX: number, moveY: number, lookDx: number, lookDy: number, firing: boolean) => void;
  onTouchJump: () => void;
  onTouchReload: () => void;
  onTouchGrenade: () => void;
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  telemetry,
  matchSnapshot,
  localPlayerId,
  localTeam,
  loadout,
  killFeed,
  inputMode,
  audioMuted,
  voiceMuted,
  voiceSpeaking,
  voiceLevel,
  voiceOpenMic,
  getMinimapSnapshot,
  onToggleAudioMute,
  onToggleVoiceMode,
  onOpenArmory,
  onPause,
  onUseMedkit,
  onEjectPlane,
  onDeployParachute,
  onToggleVehicle,
  onReturnTitle,
  onTouchControl,
  onTouchJump,
  onTouchReload,
  onTouchGrenade,
}) => {
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const ghostHpRef = useRef<number>(telemetry.hp);
  const touchStickOrigin = useRef<{ x: number; y: number } | null>(null);
  const lookTouchLast = useRef<{ x: number; y: number } | null>(null);

  if (telemetry.hp > ghostHpRef.current) {
    ghostHpRef.current = telemetry.hp;
  } else {
    ghostHpRef.current = ghostHpRef.current + (telemetry.hp - ghostHpRef.current) * 0.14;
  }

  // Project live arena roads, 16 houses, vehicles, plane, kits & operators onto minimap
  useEffect(() => {
    const id = window.setInterval(() => {
      const canvas = minimapRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const size = canvas.width;
      const scale = size / (ARENA_HALF_SIZE * 2);
      const toMapX = (wx: number) => (wx + ARENA_HALF_SIZE) * scale;
      const toMapY = (wz: number) => (wz + ARENA_HALF_SIZE) * scale;

      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = 'rgba(20, 29, 22, 0.92)';
      ctx.fillRect(0, 0, size, size);

      // Roads
      ctx.fillStyle = 'rgba(71, 85, 105, 0.55)';
      for (const r of ROAD_SEGMENTS) {
        ctx.fillRect(
          toMapX(r.x - r.width * 0.5),
          toMapY(r.z - r.depth * 0.5),
          Math.max(2, r.width * scale),
          Math.max(2, r.depth * scale)
        );
      }

      // 16 Houses
      for (const h of HOUSES) {
        const hx = toMapX(h.x - h.width * 0.5);
        const hz = toMapY(h.z - h.depth * 0.5);
        const hw = Math.max(3, h.width * scale);
        const hd = Math.max(3, h.depth * scale);
        ctx.fillStyle = h.stories === 2 ? 'rgba(203, 213, 225, 0.7)' : 'rgba(148, 163, 184, 0.52)';
        ctx.fillRect(hx, hz, hw, hd);
      }

      // Natural trees
      ctx.fillStyle = 'rgba(74, 124, 68, 0.55)';
      for (const t of YARD_TREES) {
        ctx.beginPath();
        ctx.arc(toMapX(t.x), toMapY(t.z), 1.6, 0, Math.PI * 2);
        ctx.fill();
      }

      const snap = getMinimapSnapshot();

      // Floor kits
      for (const k of snap.pickups) {
        if (!k.available) continue;
        ctx.fillStyle = k.kind === 'ammo_kit' ? '#f59e0b' : '#10b981';
        ctx.fillRect(toMapX(k.x) - 1, toMapY(k.z) - 1, 2, 2);
      }

      // Vehicles
      for (const v of snap.vehicles) {
        ctx.fillStyle = v.driverId ? '#38bdf8' : '#e2e8f0';
        ctx.fillRect(toMapX(v.x) - 2, toMapY(v.z) - 2, 4, 4);
      }

      // Cargo Plane if airborne
      if (snap.plane?.active) {
        ctx.save();
        ctx.translate(toMapX(snap.plane.x), toMapY(snap.plane.z));
        ctx.rotate(-snap.plane.yaw);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(-1.5, -5, 3, 10);
        ctx.fillRect(-5, -1, 10, 2);
        ctx.restore();
      }

      // Squad & Enemy Markers
      for (const p of snap.players) {
        if (!p.alive || p.id === snap.localPlayerId || p.dropPhase === 'plane') continue;
        const px = toMapX(p.x);
        const py = toMapY(p.z);
        ctx.fillStyle = p.team === snap.localTeam ? '#38bdf8' : '#fb7185';
        ctx.beginPath();
        ctx.arc(px, py, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Local player arrow
      const lx = toMapX(snap.localPos.x);
      const ly = toMapY(snap.localPos.z);
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(-snap.localPos.yaw);
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(0, -4.5);
      ctx.lineTo(3.5, 3.5);
      ctx.lineTo(-3.5, 3.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }, 100);

    return () => clearInterval(id);
  }, [getMinimapSnapshot]);

  const localPlayer = matchSnapshot?.players.find((p) => p.id === localPlayerId);
  const stats = computeWeaponStats(loadout);
  const activeSpeakers = (matchSnapshot?.players ?? []).filter((p) => p.speaking && !p.muted);

  const timeSec = matchSnapshot?.timeRemainingSec ?? 420;
  const mins = Math.floor(timeSec / 60);
  const secs = String(timeSec % 60).padStart(2, '0');
  const spread = telemetry.crosshairSpreadPx;
  const showCrosshair = telemetry.alive && telemetry.dropPhase === 'landed' && !telemetry.vehicleId;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden">
      {/* Peripheral Damage Vignette */}
      {telemetry.damageFlashAlpha > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 110px rgba(225, 29, 72, ${telemetry.damageFlashAlpha})`,
          }}
        />
      )}

      {/* Plane Ejection & Parachute Drop Banner */}
      {telemetry.alive && telemetry.dropPhase !== 'landed' && (
        <div className="fixed inset-x-0 top-16 md:top-20 flex justify-center z-20 px-4">
          <div
            data-testid="drop-banner"
            className="pointer-events-auto px-5 py-3 rounded-lg border border-amber-400/80 text-center flex flex-col items-center gap-2 shadow-xl"
            style={{ backgroundColor: 'rgba(13, 17, 24, 0.9)' }}
          >
            <div className="text-[11px] font-mono uppercase tracking-widest text-amber-300">
              {telemetry.dropPhase === 'plane'
                ? `DROP AIRCRAFT · ALT ${telemetry.altitude}m`
                : telemetry.dropPhase === 'freefall'
                ? `SKYDIVING · ALT ${telemetry.altitude}m`
                : `PARACHUTING · ALT ${telemetry.altitude}m`}
            </div>
            {telemetry.dropPhase === 'plane' && (
              <button
                type="button"
                data-testid="eject-button"
                onClick={onEjectPlane}
                className="px-4 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider cursor-pointer"
              >
                [SPACE] Eject From Plane
              </button>
            )}
            {telemetry.dropPhase === 'freefall' && (
              <button
                type="button"
                data-testid="deploy-chute-button"
                onClick={onDeployParachute}
                className="px-4 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs uppercase tracking-wider cursor-pointer"
              >
                [SPACE] Deploy Parachute
              </button>
            )}
            {telemetry.dropPhase === 'parachute' && (
              <div className="text-xs font-mono font-bold text-slate-200">
                STEER WITH WASD TO LAND AT A VILLAGE HOUSE
              </div>
            )}
          </div>
        </div>
      )}

      {/* Eliminated (No Respawn) Spectator Banner */}
      {!telemetry.alive && (
        <div className="fixed inset-x-0 top-1/4 flex justify-center z-20 px-4">
          <div
            data-testid="eliminated-banner"
            className="pointer-events-auto px-6 py-4 rounded-lg border border-rose-500/80 text-center flex flex-col items-center gap-2 shadow-2xl"
            style={{ backgroundColor: 'rgba(13, 17, 24, 0.94)' }}
          >
            <div className="text-xs font-mono uppercase tracking-widest text-rose-400">
              Operator Eliminated
            </div>
            <div className="text-2xl font-black uppercase text-slate-100">
              ELIMINATED — NO RESPAWN
            </div>
            <div className="text-xs font-mono text-slate-300">
              {telemetry.spectatingCallsign
                ? `Spectating Squadmate: ${telemetry.spectatingCallsign}`
                : 'Awaiting Squad Elimination Result'}
            </div>
            <button
              type="button"
              onClick={onReturnTitle}
              className="mt-1 px-4 py-1.5 rounded border border-slate-600 bg-[#1a202c] hover:bg-[#232b3b] text-slate-100 text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              Leave to Title
            </button>
          </div>
        </div>
      )}

      {/* Nearby Vehicle Enter Prompt OR Active Driving Speedometer */}
      {telemetry.alive && telemetry.dropPhase === 'landed' && (telemetry.vehicleId || telemetry.nearbyVehicleName) && (
        <div className="fixed bottom-28 md:bottom-24 left-1/2 -translate-x-1/2 z-20 pointer-events-auto">
          {telemetry.vehicleId ? (
            <div
              data-testid="vehicle-hud"
              className="px-4 py-2 rounded border border-sky-400/80 flex items-center gap-4 shadow-lg"
              style={{ backgroundColor: 'rgba(13, 17, 24, 0.9)' }}
            >
              <div className="flex flex-col">
                <span className="text-[10px] font-mono uppercase text-sky-300">{telemetry.vehicleName}</span>
                <span className="text-xl font-black tabular-nums text-slate-100 leading-none">
                  {telemetry.vehicleSpeedKmh} <span className="text-xs font-mono text-slate-400">KM/H</span>
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleVehicle();
                }}
                className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-mono font-bold text-amber-300 cursor-pointer"
              >
                [E] EXIT
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-testid="enter-vehicle-button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleVehicle();
              }}
              className="px-4 py-1.5 rounded border border-amber-400/80 text-xs font-mono font-bold text-amber-300 shadow-lg cursor-pointer"
              style={{ backgroundColor: 'rgba(13, 17, 24, 0.9)' }}
            >
              [E] DRIVE {telemetry.nearbyVehicleName?.toUpperCase()}
            </button>
          )}
        </div>
      )}

      {/* Center (0,0) Tactical Crosshair + Hitmarker + Destructible Aim Readout */}
      {showCrosshair && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
          <div className="relative w-12 h-12 flex items-center justify-center">
            <div className="w-1 h-1 rounded-full bg-slate-100 shadow-[0_0_2px_#000]" />
            <div
              className="absolute w-0.5 h-2.5 bg-slate-100 shadow-[0_0_2px_#000]"
              style={{ transform: `translateY(-${spread}px)` }}
            />
            <div
              className="absolute w-0.5 h-2.5 bg-slate-100 shadow-[0_0_2px_#000]"
              style={{ transform: `translateY(${spread}px)` }}
            />
            <div
              className="absolute h-0.5 w-2.5 bg-slate-100 shadow-[0_0_2px_#000]"
              style={{ transform: `translateX(-${spread}px)` }}
            />
            <div
              className="absolute h-0.5 w-2.5 bg-slate-100 shadow-[0_0_2px_#000]"
              style={{ transform: `translateX(${spread}px)` }}
            />

            {telemetry.hitmarkerKind !== 'none' && (
              <svg viewBox="0 0 32 32" className="w-7 h-7 absolute">
                <path
                  d="M6 6 L12 12 M26 6 L20 12 M6 26 L12 20 M26 26 L20 20"
                  stroke={
                    telemetry.hitmarkerKind === 'kill'
                      ? '#ef4444'
                      : telemetry.hitmarkerKind === 'headshot'
                      ? '#f59e0b'
                      : '#f8fafc'
                  }
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </div>

          {telemetry.aimTargetName && telemetry.aimTargetHpPct !== null && (
            <div
              className="mt-4 px-2.5 py-1 rounded border border-amber-500/60 text-center whitespace-nowrap"
              style={{ backgroundColor: 'rgba(13, 17, 24, 0.85)' }}
            >
              <div className="text-[10px] font-mono text-amber-300 tracking-wider">{telemetry.aimTargetName}</div>
              <div className="w-28 h-1.5 bg-slate-800 rounded overflow-hidden mt-0.5 mx-auto">
                <div className="h-full bg-amber-400" style={{ width: `${telemetry.aimTargetHpPct}%` }} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* TOP-LEFT: Alive Squads, Timer, Anti-Cheat Shield & Kill Feed */}
      <div className="fixed top-2.5 left-2.5 md:top-4 md:left-4 flex flex-col gap-1.5 md:gap-2 max-w-[220px] md:max-w-[350px]">
        <div
          className="flex items-center gap-2 md:gap-3 px-2.5 py-1.5 md:px-3.5 md:py-2 rounded border border-slate-700/80"
          style={{ backgroundColor: 'rgba(13, 17, 24, 0.88)' }}
        >
          <div className="flex items-center gap-1 md:gap-1.5">
            <span className="text-[9px] md:text-[10px] font-mono uppercase text-sky-400">CBL ALIVE</span>
            <span className="text-base md:text-xl font-black tabular-nums text-sky-300">
              {telemetry.aliveCobalt}
            </span>
          </div>
          <div className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] md:text-xs font-mono font-bold tabular-nums text-slate-200">
            {mins}:{secs}
          </div>
          <div className="flex items-center gap-1 md:gap-1.5">
            <span className="text-base md:text-xl font-black tabular-nums text-rose-300">
              {telemetry.aliveEmber}
            </span>
            <span className="text-[9px] md:text-[10px] font-mono uppercase text-rose-400">EMB ALIVE</span>
          </div>
        </div>

        {/* Anti-Cheat & Network Integrity Readout */}
        <div
          className="flex items-center gap-1.5 md:gap-2.5 px-2 md:px-3 py-1 rounded border border-slate-800 text-[9px] md:text-[10px] font-mono text-slate-300 w-fit"
          style={{ backgroundColor: 'rgba(13, 17, 24, 0.84)' }}
        >
          <svg viewBox="0 0 24 24" className="w-3 h-3 md:w-3.5 md:h-3.5 shrink-0">
            <path
              d="M12 2 L20 5 V12 C20 17 16 20.5 12 22 C8 20.5 4 17 4 12 V5 Z"
              fill="#0ea5e9"
              stroke="#0f172a"
              strokeWidth="2"
            />
            <path d="M8.5 12.2 L11 14.7 L15.5 9.8" stroke="#f8fafc" strokeWidth="2" fill="none" />
          </svg>
          <span className="text-sky-300 font-bold hidden sm:inline">VANGUARD-AC</span>
          <span className="text-sky-300 font-bold sm:hidden">VG-AC</span>
          <span className="tabular-nums">{localPlayer?.trustScore ?? 100}%</span>
          <span className="text-slate-500">|</span>
          <span className="tabular-nums">{localPlayer?.pingMs ?? 18}ms</span>
        </div>

        {/* Ephemeral Kill Feed */}
        <div className="flex flex-col gap-1">
          {killFeed.slice(0, 3).map((k) => (
            <div
              key={k.id}
              className="px-2.5 py-1 rounded text-[11px] font-mono flex items-center gap-1.5 border border-slate-800/90 w-fit"
              style={{ backgroundColor: 'rgba(13, 17, 24, 0.82)' }}
            >
              <span className={k.killerTeam === 'cobalt' ? 'text-sky-300 font-bold' : 'text-rose-300 font-bold'}>
                {k.killerCallsign}
              </span>
              <span className="text-slate-400">
                [{k.destructibleKill ? 'BLAST' : k.headshot ? 'HS' : k.weaponName.split(' ')[0]}]
              </span>
              <span className={k.victimTeam === 'cobalt' ? 'text-sky-300 font-bold' : 'text-rose-300 font-bold'}>
                {k.victimCallsign}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* TOP-RIGHT: Utility Buttons + Live Tactical Minimap */}
      <div className="fixed top-2.5 right-2.5 md:top-4 md:right-4 flex flex-col items-end gap-1.5 md:gap-2">
        <div className="pointer-events-auto flex items-center gap-1 md:gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            title="Toggle Audio [M]"
            aria-label="Toggle Audio Mute"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleAudioMute();
            }}
            className="w-8 h-8 md:w-9 md:h-9 rounded border border-slate-700 flex items-center justify-center text-slate-200 hover:border-sky-500 cursor-pointer"
            style={{ backgroundColor: 'rgba(13, 17, 24, 0.88)' }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4">
              <path d="M4 9 H8 L14 4 V20 L8 15 H4 Z" fill={audioMuted ? '#64748b' : '#f8fafc'} />
              {!audioMuted ? (
                <path d="M17 8 C19 10 19 14 17 16" stroke="#38bdf8" strokeWidth="2" fill="none" />
              ) : (
                <path d="M16 9 L21 15 M21 9 L16 15" stroke="#ef4444" strokeWidth="2" />
              )}
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            title="Voice Mic Mode [V]"
            aria-label="Toggle Voice Chat Mode"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleVoiceMode();
            }}
            className={`w-8 h-8 md:w-9 md:h-9 rounded border flex items-center justify-center cursor-pointer ${
              voiceOpenMic ? 'border-sky-400 text-sky-300' : 'border-slate-700 text-slate-200 hover:border-sky-500'
            }`}
            style={{ backgroundColor: 'rgba(13, 17, 24, 0.88)' }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4">
              <rect
                x="9"
                y="3"
                width="6"
                height="11"
                rx="3"
                fill={voiceOpenMic || voiceSpeaking ? '#38bdf8' : '#94a3b8'}
              />
              <path d="M5 11 C5 15 8 18 12 18 C16 18 19 15 19 11" stroke="#cbd5e1" strokeWidth="2" fill="none" />
              <path d="M12 18 V22" stroke="#cbd5e1" strokeWidth="2" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            title="Weapon Armory [B]"
            aria-label="Open Weapon Armory"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenArmory();
            }}
            className="w-8 h-8 md:w-9 md:h-9 rounded border border-slate-700 flex items-center justify-center text-amber-300 hover:border-amber-400 cursor-pointer"
            style={{ backgroundColor: 'rgba(13, 17, 24, 0.88)' }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4">
              <path d="M3 10 H19 L21 12 H15 L14 16 H10 L11 12 H3 Z" fill="#f59e0b" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            title="Pause [Esc / P]"
            aria-label="Pause Match"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-8 h-8 md:w-9 md:h-9 rounded border border-slate-700 flex items-center justify-center text-slate-200 hover:border-sky-500 cursor-pointer"
            style={{ backgroundColor: 'rgba(13, 17, 24, 0.88)' }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4">
              <rect x="6" y="5" width="4" height="14" fill="#f8fafc" />
              <rect x="14" y="5" width="4" height="14" fill="#f8fafc" />
            </svg>
          </button>
        </div>

        {/* Live Tactical Minimap */}
        <div
          className="p-1 md:p-1.5 rounded border border-slate-700/80 shadow-lg"
          style={{ backgroundColor: 'rgba(13, 17, 24, 0.88)' }}
        >
          <canvas ref={minimapRef} width={140} height={140} className="block rounded-sm w-24 h-24 md:w-[140px] md:h-[140px]" />
          <div className="flex items-center justify-between text-[9px] font-mono text-slate-400 mt-1 px-0.5">
            <span>{localTeam.toUpperCase()}</span>
            <span>K {localPlayer?.kills ?? 0} · {telemetry.alive ? 'ALIVE' : 'OUT'}</span>
          </div>
        </div>
      </div>

      {/* Active Medkit Regeneration / Interrupted / Pickup Toast Banner */}
      {telemetry.alive && telemetry.healStatusText && (
        <div className="fixed bottom-36 md:bottom-32 left-1/2 -translate-x-1/2 pointer-events-none z-20">
          <div
            data-testid="heal-status"
            className={`px-3.5 py-1.5 rounded border text-xs font-mono font-bold tracking-wider ${
              telemetry.healing
                ? 'border-emerald-400 text-emerald-300'
                : telemetry.healStatusText.includes('STOPPED')
                ? 'border-rose-400 text-rose-300'
                : 'border-amber-400 text-amber-300'
            }`}
            style={{ backgroundColor: 'rgba(13, 17, 24, 0.92)' }}
          >
            {telemetry.healStatusText}
          </div>
        </div>
      )}

      {/* BOTTOM HUD BAR */}
      <div className="fixed bottom-2.5 inset-x-2.5 md:inset-x-4 md:bottom-4 flex items-end justify-between gap-2">
        {/* BOTTOM-LEFT: Vitality HP + Armor Bars + Health Recover Kit */}
        <div
          className="px-2.5 py-2 md:px-3.5 md:py-2.5 rounded border border-slate-700/80 min-w-[146px] md:min-w-[245px]"
          style={{ backgroundColor: 'rgba(13, 17, 24, 0.88)' }}
        >
          <div className="flex items-baseline justify-between mb-1 gap-2">
            <span className="text-[9px] md:text-[10px] font-mono uppercase tracking-wider text-slate-400">HP</span>
            <div className="flex items-baseline gap-1.5 md:gap-2">
              <span className="text-[10px] md:text-xs font-mono font-bold tabular-nums text-sky-300">
                ARM {telemetry.armor}
              </span>
              <span
                data-testid="hud-hp-value"
                className="text-lg md:text-2xl font-black tabular-nums text-slate-100 leading-none"
              >
                {telemetry.hp}
              </span>
            </div>
          </div>
          <div className="relative h-2 md:h-2.5 w-full rounded-sm bg-slate-800 overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 bg-amber-400/75"
              style={{ width: `${Math.max(0, Math.min(100, (ghostHpRef.current / telemetry.maxHp) * 100))}%` }}
            />
            <div
              className={`absolute inset-y-0 left-0 ${
                telemetry.healing ? 'bg-emerald-300' : telemetry.hp < 30 ? 'bg-rose-500' : 'bg-emerald-400'
              }`}
              style={{ width: `${Math.max(0, Math.min(100, (telemetry.hp / telemetry.maxHp) * 100))}%` }}
            />
          </div>
          <div className="h-1 md:h-1.5 w-full rounded-sm bg-slate-800 overflow-hidden mt-1">
            <div
              className="h-full bg-sky-400"
              style={{ width: `${Math.max(0, Math.min(100, (telemetry.armor / telemetry.maxArmor) * 100))}%` }}
            />
          </div>

          <div className="mt-1.5 pt-1.5 border-t border-slate-800 flex items-center justify-between gap-2 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              data-testid="medkit-button"
              onClick={(e) => {
                e.currentTarget.blur();
                onUseMedkit();
              }}
              className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer ${
                telemetry.healing
                  ? 'border-emerald-400 bg-emerald-950/70 text-emerald-200'
                  : telemetry.healthKits > 0
                  ? 'border-emerald-600/80 bg-slate-900 text-emerald-300 hover:border-emerald-400'
                  : 'border-slate-700 bg-slate-900 text-slate-500'
              }`}
            >
              <span>[H] MEDKIT</span>
              <span className="tabular-nums">x{telemetry.healthKits}</span>
            </button>
            <span className="text-[9px] font-mono text-slate-400 hidden sm:inline">
              {telemetry.healing ? 'HEALING...' : 'STAND STILL'}
            </span>
          </div>
        </div>

        {/* BOTTOM-CENTER: Weapon & Ammo Cluster */}
        <div
          className="px-2.5 py-2 md:px-4 md:py-2 rounded border border-slate-700/80 flex flex-col items-center gap-1"
          style={{ backgroundColor: 'rgba(13, 17, 24, 0.88)' }}
        >
          <div className="flex items-center gap-2.5 md:gap-5">
            <div className="hidden md:flex flex-col">
              <span className="text-[11px] font-mono font-bold text-amber-300 tracking-wider">{stats.name}</span>
              <span className="text-[10px] font-mono text-slate-400">
                {loadout.optic.toUpperCase()} · {loadout.barrel.replace('_', ' ').toUpperCase()}
              </span>
            </div>

            <div className="flex items-baseline gap-1 md:gap-1.5 md:border-l border-slate-700 md:pl-4" data-testid="ammo-counter">
              <span
                className={`text-xl md:text-2xl font-black tabular-nums leading-none ${
                  telemetry.ammoInMag === 0 ? 'text-rose-400' : 'text-slate-100'
                }`}
              >
                {telemetry.ammoInMag}
              </span>
              <span className="text-[10px] md:text-xs font-mono tabular-nums text-slate-400">
                / {telemetry.reserveAmmo}
              </span>
            </div>

            <div className="hidden sm:flex items-center gap-1.5 border-l border-slate-700 pl-3 md:pl-4 text-xs font-mono text-slate-300">
              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px]">[G]</span>
              <span className="tabular-nums font-bold">FRAG x{telemetry.grenades}</span>
            </div>

            {telemetry.reloading && (
              <div className="w-12 md:w-16 h-1.5 bg-slate-800 rounded overflow-hidden">
                <div
                  className="h-full bg-amber-400"
                  style={{ width: `${Math.round(telemetry.reloadProgress * 100)}%` }}
                />
              </div>
            )}
          </div>

          {telemetry.ammoInMag === 0 && telemetry.reserveAmmo === 0 && (
            <div
              data-testid="low-ammo-warning"
              className="text-[10px] font-mono font-bold text-amber-300 tracking-wide"
            >
              OUT OF AMMO — COLLECT AMMO KIT IN HOUSES
            </div>
          )}
        </div>

        {/* BOTTOM-RIGHT: Real-Time WebRTC Voice Comms Cluster */}
        <div
          className="px-2.5 py-1.5 md:px-3 md:py-2 rounded border border-slate-700/80 min-w-[105px] md:min-w-[205px]"
          style={{ backgroundColor: 'rgba(13, 17, 24, 0.88)' }}
        >
          <div className="flex items-center justify-between text-[9px] md:text-[10px] font-mono gap-2">
            <span className="text-slate-400 uppercase tracking-wider hidden md:inline">Squad Voice</span>
            <span className="text-slate-400 uppercase md:hidden">Voice</span>
            <span className={voiceSpeaking ? 'text-sky-300 font-bold' : voiceMuted ? 'text-slate-500' : 'text-emerald-400'}>
              {voiceSpeaking ? 'TX' : voiceOpenMic ? 'OPEN' : 'PTT'}
            </span>
          </div>
          <div className="h-1 w-full bg-slate-800 rounded overflow-hidden my-1">
            <div
              className="h-full bg-sky-400"
              style={{ width: `${Math.round(Math.min(1, voiceLevel) * 100)}%` }}
            />
          </div>
          <div className="flex flex-wrap gap-1 min-h-[14px]">
            {activeSpeakers.length === 0 ? (
              <span className="text-[9px] md:text-[10px] font-mono text-slate-500">
                <span className="hidden md:inline">Channel Idle · Hold [V]</span>
                <span className="md:hidden">Idle [V]</span>
              </span>
            ) : (
              activeSpeakers.map((sp) => (
                <span
                  key={sp.id}
                  className="px-1 py-0.5 rounded bg-sky-950 border border-sky-600/60 text-[9px] md:text-[10px] font-mono text-sky-200"
                >
                  {sp.callsign}
                </span>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Cross-Platform Virtual Touch Controls */}
      {inputMode === 'touch' && telemetry.alive && (
        <div className="fixed inset-x-0 bottom-24 px-6 flex items-end justify-between pointer-events-none">
          <div
            className="pointer-events-auto w-28 h-28 rounded-full border-2 border-slate-500/70 flex items-center justify-center touch-none"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)' }}
            onTouchStart={(e) => {
              const t = e.touches[0];
              touchStickOrigin.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchMove={(e) => {
              const origin = touchStickOrigin.current;
              if (!origin) return;
              const t = e.touches[0];
              const dx = Math.max(-1, Math.min(1, (t.clientX - origin.x) / 44));
              const dy = Math.max(-1, Math.min(1, (t.clientY - origin.y) / 44));
              onTouchControl(dx, dy, 0, 0, false);
            }}
            onTouchEnd={() => {
              touchStickOrigin.current = null;
              onTouchControl(0, 0, 0, 0, false);
            }}
          >
            <div className="w-10 h-10 rounded-full bg-sky-400/70 border border-sky-200" />
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            {(telemetry.nearbyVehicleName || telemetry.vehicleId) && (
              <button
                type="button"
                onClick={onToggleVehicle}
                className="w-12 h-12 rounded-full border border-amber-400 text-xs font-mono font-bold text-amber-300"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
              >
                {telemetry.vehicleId ? 'EXIT' : 'DRV'}
              </button>
            )}
            <button
              type="button"
              onClick={onUseMedkit}
              className="w-12 h-12 rounded-full border border-emerald-500/80 text-xs font-mono font-bold text-emerald-300"
              style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
            >
              MED
            </button>
            <button
              type="button"
              onClick={onTouchReload}
              className="w-12 h-12 rounded-full border border-slate-600 text-xs font-mono font-bold text-slate-200"
              style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
            >
              RLD
            </button>
            <button
              type="button"
              onClick={onTouchGrenade}
              className="w-12 h-12 rounded-full border border-slate-600 text-xs font-mono font-bold text-amber-300"
              style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
            >
              FRG
            </button>
            <button
              type="button"
              onClick={onTouchJump}
              className="w-12 h-12 rounded-full border border-slate-600 text-xs font-mono font-bold text-slate-200"
              style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
            >
              {telemetry.dropPhase === 'plane' ? 'EJC' : telemetry.dropPhase === 'freefall' ? 'CHT' : 'JMP'}
            </button>
            <button
              type="button"
              onTouchStart={(e) => {
                const t = e.touches[0];
                lookTouchLast.current = { x: t.clientX, y: t.clientY };
                onTouchControl(0, 0, 0, 0, true);
              }}
              onTouchMove={(e) => {
                const last = lookTouchLast.current;
                if (!last) return;
                const t = e.touches[0];
                onTouchControl(0, 0, t.clientX - last.x, t.clientY - last.y, true);
                lookTouchLast.current = { x: t.clientX, y: t.clientY };
              }}
              onTouchEnd={() => {
                lookTouchLast.current = null;
                onTouchControl(0, 0, 0, 0, false);
              }}
              onMouseDown={() => onTouchControl(0, 0, 0, 0, true)}
              onMouseUp={() => onTouchControl(0, 0, 0, 0, false)}
              className="w-16 h-16 rounded-full border-2 border-amber-400 text-xs font-black tracking-wider text-slate-950 bg-amber-500"
            >
              FIRE
            </button>
          </div>
        </div>
      )}

      {/* Pointer Lock Hint */}
      {inputMode === 'keyboard-mouse' && !telemetry.pointerLocked && telemetry.dropPhase === 'landed' && telemetry.alive && (
        <div
          className="fixed top-16 left-1/2 -translate-x-1/2 px-3 py-1 rounded text-[11px] font-mono text-slate-300 border border-slate-700/70"
          style={{ backgroundColor: 'rgba(13, 17, 24, 0.78)' }}
        >
          Click Arena to Lock Mouse Aim · Arrow Keys Also Turn
        </div>
      )}
    </div>
  );
};
