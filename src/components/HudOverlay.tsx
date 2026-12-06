import React, { useEffect, useRef, useState } from 'react';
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
  isMobile: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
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
  onTouchMove: (moveX: number, moveY: number) => void;
  onTouchLook: (lookDx: number, lookDy: number) => void;
  onTouchFire: (firing: boolean) => void;
  onTouchBrake: (braking: boolean) => void;
  onTouchAds: () => void;
  onTouchCrouch: () => void;
  onTouchJump: () => void;
  onTouchReload: () => void;
  onTouchGrenade: () => void;
}

function trySetPointerCapture(el: EventTarget & Element, pointerId: number): void {
  try {
    if (typeof el.setPointerCapture === 'function') {
      el.setPointerCapture(pointerId);
    }
  } catch {
    // Ignore if synthetic pointer cannot be captured
  }
}

function tryReleasePointerCapture(el: EventTarget & Element, pointerId: number): void {
  try {
    if (typeof el.hasPointerCapture === 'function' && el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore release errors
  }
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  telemetry,
  matchSnapshot,
  localPlayerId,
  localTeam,
  loadout,
  killFeed,
  inputMode,
  isMobile,
  isFullscreen,
  onToggleFullscreen,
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
  onTouchMove,
  onTouchLook,
  onTouchFire,
  onTouchBrake,
  onTouchAds,
  onTouchCrouch,
  onTouchJump,
  onTouchReload,
  onTouchGrenade,
}) => {
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const ghostHpRef = useRef<number>(telemetry.hp);

  // Independent multi-touch pointer IDs (move, right-half look, fire)
  const movePointerIdRef = useRef<number | null>(null);
  const moveOriginRef = useRef<{ x: number; y: number } | null>(null);
  const lookPointerIdRef = useRef<number | null>(null);
  const lookLastRef = useRef<{ x: number; y: number } | null>(null);
  const firePointerIdRef = useRef<number | null>(null);
  const fireLastRef = useRef<{ x: number; y: number } | null>(null);
  const [stickOffset, setStickOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  if (telemetry.hp > ghostHpRef.current) {
    ghostHpRef.current = telemetry.hp;
  } else {
    ghostHpRef.current = ghostHpRef.current + (telemetry.hp - ghostHpRef.current) * 0.14;
  }

  const isTouch = inputMode === 'touch';
  const isTouchPlane = isTouch && telemetry.alive && telemetry.dropPhase === 'plane';
  const isTouchFreefall = isTouch && telemetry.alive && telemetry.dropPhase === 'freefall';
  const isTouchParachute = isTouch && telemetry.alive && telemetry.dropPhase === 'parachute';
  const isTouchLanded = isTouch && telemetry.alive && telemetry.dropPhase === 'landed';
  const showCombatHud = !isTouch || isTouchLanded;

  // Clear stuck touch inputs on death, phase transition back to plane, or leaving touch mode
  useEffect(() => {
    if (!isTouch || !telemetry.alive || telemetry.dropPhase === 'plane') {
      movePointerIdRef.current = null;
      moveOriginRef.current = null;
      lookPointerIdRef.current = null;
      lookLastRef.current = null;
      firePointerIdRef.current = null;
      fireLastRef.current = null;
      setStickOffset({ x: 0, y: 0 });
      onTouchMove(0, 0);
      onTouchFire(false);
      onTouchBrake(false);
    } else if (telemetry.dropPhase !== 'landed') {
      firePointerIdRef.current = null;
      fireLastRef.current = null;
      onTouchFire(false);
      onTouchBrake(false);
    }
  }, [isTouch, telemetry.alive, telemetry.dropPhase, onTouchMove, onTouchFire, onTouchBrake]);

  // Project live arena roads, houses, vehicles, plane, kits & operators onto minimap
  useEffect(() => {
    if (isTouch && telemetry.dropPhase !== 'landed') return;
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

      // Houses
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
  }, [getMinimapSnapshot, isTouch, telemetry.dropPhase]);

  const localPlayer = matchSnapshot?.players.find((p) => p.id === localPlayerId);
  const stats = computeWeaponStats(loadout);
  const activeSpeakers = (matchSnapshot?.players ?? []).filter((p) => p.speaking && !p.muted);

  const timeSec = matchSnapshot?.timeRemainingSec ?? 420;
  const mins = Math.floor(timeSec / 60);
  const secs = String(timeSec % 60).padStart(2, '0');
  const spread = telemetry.crosshairSpreadPx;
  const showCrosshair = telemetry.alive && telemetry.dropPhase === 'landed' && !telemetry.vehicleId;

  const stopBtnPointer = (e: React.PointerEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden touch-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Right-Half Touch Camera / POV Look Surface (Pointer Events + setPointerCapture for conflict-free multi-touch) */}
      {isTouch && telemetry.alive && telemetry.dropPhase !== 'plane' && (
        <div
          data-testid="touch-look-zone"
          className="fixed inset-y-0 left-[42%] right-0 z-0 pointer-events-auto touch-none select-none"
          onPointerDown={(e) => {
            if (lookPointerIdRef.current !== null) return;
            e.preventDefault();
            lookPointerIdRef.current = e.pointerId;
            lookLastRef.current = { x: e.clientX, y: e.clientY };
            trySetPointerCapture(e.currentTarget, e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.pointerId !== lookPointerIdRef.current) return;
            const last = lookLastRef.current;
            if (!last) return;
            const dx = e.clientX - last.x;
            const dy = e.clientY - last.y;
            if (dx !== 0 || dy !== 0) {
              onTouchLook(dx, dy);
              lookLastRef.current = { x: e.clientX, y: e.clientY };
            }
          }}
          onPointerUp={(e) => {
            if (e.pointerId === lookPointerIdRef.current) {
              tryReleasePointerCapture(e.currentTarget, e.pointerId);
              lookPointerIdRef.current = null;
              lookLastRef.current = null;
            }
          }}
          onPointerCancel={(e) => {
            if (e.pointerId === lookPointerIdRef.current) {
              tryReleasePointerCapture(e.currentTarget, e.pointerId);
              lookPointerIdRef.current = null;
              lookLastRef.current = null;
            }
          }}
        />
      )}

      {/* Peripheral Damage Vignette */}
      {telemetry.damageFlashAlpha > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none z-10"
          style={{
            boxShadow: `inset 0 0 110px rgba(225, 29, 72, ${telemetry.damageFlashAlpha})`,
          }}
        />
      )}

      {/* MOBILE STATE 1: Inside Transport Plane -> ONLY centered EJECT button at bottom-middle */}
      {isTouchPlane && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-30 pointer-events-auto touch-none">
          <button
            type="button"
            data-testid="eject-button"
            aria-label="Eject"
            onPointerDown={stopBtnPointer}
            onClick={onEjectPlane}
            className="flex items-center gap-2.5 px-7 py-3 rounded-full border-2 border-amber-300 bg-amber-500 active:scale-95 text-slate-950 font-black text-sm tracking-widest uppercase shadow-2xl cursor-pointer touch-none"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.4">
              <path d="M12 3v12m0 0-4-4m4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M5 19h14" strokeLinecap="round" />
            </svg>
            <span>EJECT</span>
          </button>
        </div>
      )}

      {/* MOBILE STATE 2: Skydiving / Parachuting -> Subtle top-middle status text (no bulky banner) + Open Parachute button in freefall */}
      {(isTouchFreefall || isTouchParachute) && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
          <span
            data-testid="drop-status-text"
            className="px-2.5 py-0.5 rounded bg-slate-950/60 text-[11px] font-mono font-bold tracking-widest text-amber-200 uppercase drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
          >
            {isTouchFreefall ? `FREEFALL · ${telemetry.altitude}M` : `PARACHUTE · ${telemetry.altitude}M`}
          </span>
        </div>
      )}

      {isTouchFreefall && (
        <div className="fixed bottom-7 right-6 z-30 pointer-events-auto touch-none">
          <button
            type="button"
            data-testid="deploy-chute-button"
            aria-label="Open Parachute"
            onPointerDown={stopBtnPointer}
            onClick={onDeployParachute}
            className="flex items-center gap-2 px-5 py-3 rounded-full border-2 border-sky-300 bg-sky-500/95 active:scale-95 text-slate-950 font-black text-xs tracking-wider uppercase shadow-2xl cursor-pointer touch-none"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M4 12a8 8 0 0 1 16 0" strokeLinecap="round" />
              <path d="M4 12l8 7 8-7M12 4v15" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>OPEN PARACHUTE</span>
          </button>
        </div>
      )}

      {/* DESKTOP Plane Ejection & Parachute Drop Banner */}
      {!isTouch && telemetry.alive && telemetry.dropPhase !== 'landed' && (
        <div className="fixed inset-x-0 top-14 short:top-1.5 md:top-20 flex justify-center z-20 px-4">
          <div
            data-testid="drop-banner"
            className="pointer-events-auto px-4 py-2.5 short:px-3 short:py-1.5 rounded-lg border border-amber-400/80 text-center flex flex-col items-center gap-1.5 short:gap-1 shadow-xl"
            style={{ backgroundColor: 'rgba(13, 17, 24, 0.9)' }}
          >
            <div className="text-[11px] short:text-[10px] font-mono uppercase tracking-widest text-amber-300">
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
                className="px-4 py-1.5 short:px-3 short:py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs short:text-[11px] uppercase tracking-wider cursor-pointer"
              >
                [SPACE] Eject From Plane
              </button>
            )}
            {telemetry.dropPhase === 'freefall' && (
              <button
                type="button"
                data-testid="deploy-chute-button"
                onClick={onDeployParachute}
                className="px-4 py-1.5 short:px-3 short:py-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs short:text-[11px] uppercase tracking-wider cursor-pointer"
              >
                [SPACE] Deploy Parachute
              </button>
            )}
            {telemetry.dropPhase === 'parachute' && (
              <div className="text-xs short:text-[10px] font-mono font-bold text-slate-200">
                STEER WITH WASD TO LAND AT A VILLAGE HOUSE
              </div>
            )}
          </div>
        </div>
      )}

      {/* Eliminated (No Respawn) Spectator Banner */}
      {!telemetry.alive && (
        <div className="fixed inset-x-0 top-1/4 short:top-10 flex justify-center z-20 px-4">
          <div
            data-testid="eliminated-banner"
            className="pointer-events-auto px-6 py-4 short:px-4 short:py-2.5 rounded-lg border border-rose-500/80 text-center flex flex-col items-center gap-2 short:gap-1 shadow-2xl"
            style={{ backgroundColor: 'rgba(13, 17, 24, 0.94)' }}
          >
            <div className="text-xs short:text-[10px] font-mono uppercase tracking-widest text-rose-400">
              Operator Eliminated
            </div>
            <div className="text-2xl short:text-lg font-black uppercase text-slate-100">
              ELIMINATED — NO RESPAWN
            </div>
            <div className="text-xs short:text-[11px] font-mono text-slate-300">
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

      {/* MOBILE LANDED: Subtle Top-Middle Status Text (replaces large notification banners/popups) */}
      {isTouchLanded && (telemetry.healStatusText || (telemetry.ammoInMag === 0 && telemetry.reserveAmmo === 0) || telemetry.vehicleId || telemetry.nearbyVehicleName) && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-20 pointer-events-none flex flex-col items-center gap-0.5 max-w-[260px] text-center">
          {telemetry.healStatusText && (
            <span
              data-testid="heal-status"
              className={`px-2 py-0.5 rounded bg-slate-950/65 text-[10px] font-mono font-bold tracking-wider uppercase drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${
                telemetry.healing
                  ? 'text-emerald-300'
                  : telemetry.healStatusText.includes('STOPPED') || telemetry.healStatusText.includes('NO HEALTH')
                  ? 'text-rose-300'
                  : 'text-amber-300'
              }`}
            >
              {telemetry.healStatusText}
            </span>
          )}
          {telemetry.ammoInMag === 0 && telemetry.reserveAmmo === 0 && (
            <span
              data-testid="low-ammo-warning"
              className="px-2 py-0.5 rounded bg-slate-950/65 text-[10px] font-mono font-bold text-amber-300 tracking-wide uppercase"
            >
              OUT OF AMMO · FIND AMMO KIT
            </span>
          )}
          {telemetry.vehicleId ? (
            <span
              data-testid="vehicle-hud"
              className="px-2.5 py-0.5 rounded bg-slate-950/70 text-[10px] font-mono font-bold text-sky-300 uppercase"
            >
              {telemetry.vehicleName} · {telemetry.vehicleSpeedKmh} KM/H
            </span>
          ) : telemetry.nearbyVehicleName ? (
            <span className="px-2 py-0.5 rounded bg-slate-950/60 text-[10px] font-mono font-bold text-amber-200 uppercase">
              NEAR {telemetry.nearbyVehicleName}
            </span>
          ) : null}
        </div>
      )}

      {/* DESKTOP Vehicle Prompt & Medkit Toast */}
      {!isTouch && telemetry.alive && telemetry.dropPhase === 'landed' && (telemetry.vehicleId || telemetry.nearbyVehicleName) && (
        <div className="fixed bottom-28 md:bottom-24 left-1/2 -translate-x-1/2 z-20 pointer-events-auto">
          {telemetry.vehicleId ? (
            <div
              data-testid="vehicle-hud"
              className="px-4 py-2 short:px-3 short:py-1 rounded border border-sky-400/80 flex items-center gap-4 short:gap-2.5 shadow-lg"
              style={{ backgroundColor: 'rgba(13, 17, 24, 0.9)' }}
            >
              <div className="flex flex-col">
                <span className="text-[10px] font-mono uppercase text-sky-300">{telemetry.vehicleName}</span>
                <span className="text-xl short:text-base font-black tabular-nums text-slate-100 leading-none">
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
              className="px-4 py-1.5 short:px-3 short:py-1 rounded border border-amber-400/80 text-xs short:text-[11px] font-mono font-bold text-amber-300 shadow-lg cursor-pointer"
              style={{ backgroundColor: 'rgba(13, 17, 24, 0.9)' }}
            >
              [E] DRIVE {telemetry.nearbyVehicleName?.toUpperCase()}
            </button>
          )}
        </div>
      )}

      {!isTouch && telemetry.alive && telemetry.healStatusText && (
        <div className="fixed bottom-36 md:bottom-32 left-1/2 -translate-x-1/2 pointer-events-none z-20">
          <div
            data-testid="heal-status"
            className={`px-3.5 py-1 rounded border text-[11px] md:text-xs font-mono font-bold tracking-wider ${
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

      {/* Center (0,0) Tactical Crosshair + Hitmarker + Destructible Aim Readout */}
      {showCrosshair && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10">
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

      {/* TOP-LEFT HUD CLUSTER */}
      {showCombatHud && (
        <div className="fixed top-2 left-2.5 md:top-4 md:left-4 flex flex-col gap-1.5 max-w-[260px] md:max-w-[350px] z-20 pointer-events-none">
          {isTouch ? (
            <>
              {/* Mobile Touch Rig: Compact Top-Left HP + Ammo + Squad Score */}
              <div className="flex items-stretch gap-1.5">
                {/* Compact HP + Armor Card */}
                <div
                  className="px-2 py-1 rounded border border-slate-700/80 min-w-[110px]"
                  style={{ backgroundColor: 'rgba(13, 17, 24, 0.84)' }}
                >
                  <div className="flex items-baseline justify-between gap-2 mb-0.5">
                    <span className="text-[9px] font-mono text-sky-300 font-bold tabular-nums">
                      A {telemetry.armor}
                    </span>
                    <span
                      data-testid="hud-hp-value"
                      className="text-sm font-black tabular-nums text-slate-100 leading-none"
                    >
                      {telemetry.hp}
                    </span>
                  </div>
                  <div className="relative h-1.5 w-full rounded-sm bg-slate-800 overflow-hidden">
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
                  <div className="h-1 w-full rounded-sm bg-slate-800 overflow-hidden mt-0.5">
                    <div
                      className="h-full bg-sky-400"
                      style={{ width: `${Math.max(0, Math.min(100, (telemetry.armor / telemetry.maxArmor) * 100))}%` }}
                    />
                  </div>
                </div>

                {/* Compact Ammo / Mag Counter */}
                <div
                  data-testid="ammo-counter"
                  className="px-2 py-1 rounded border border-slate-700/80 flex flex-col justify-center min-w-[66px]"
                  style={{ backgroundColor: 'rgba(13, 17, 24, 0.84)' }}
                >
                  <div className="flex items-baseline gap-1 leading-none">
                    <span
                      className={`text-sm font-black tabular-nums ${
                        telemetry.ammoInMag === 0 ? 'text-rose-400' : 'text-slate-100'
                      }`}
                    >
                      {telemetry.ammoInMag}
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-slate-400">
                      /{telemetry.reserveAmmo}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1 mt-0.5 text-[9px] font-mono text-slate-400">
                    <span className="text-sky-300 font-bold">{telemetry.aliveCobalt}v{telemetry.aliveEmber}</span>
                    <span className="tabular-nums">{mins}:{secs}</span>
                  </div>
                </div>
              </div>

              {/* Left Secondary Ergonomic Arc below HP/Ammo: Medkit & Frag Circular Icon Buttons */}
              {!telemetry.vehicleId && (
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    data-testid="touch-med-button"
                    aria-label="Use Medkit"
                    onPointerDown={stopBtnPointer}
                    onClick={onUseMedkit}
                    className={`pointer-events-auto relative w-10 h-10 rounded-full border flex flex-col items-center justify-center touch-none cursor-pointer active:scale-95 ${
                      telemetry.healing
                        ? 'border-emerald-300 bg-emerald-950/90 text-emerald-200'
                        : telemetry.healthKits > 0
                        ? 'border-emerald-500/80 text-emerald-300'
                        : 'border-slate-700 text-slate-500'
                    }`}
                    style={telemetry.healing ? undefined : { backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
                  >
                    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.4">
                      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
                    </svg>
                    <span className="text-[8px] font-mono font-bold leading-none">x{telemetry.healthKits}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="touch-frag-button"
                    aria-label="Throw Frag Grenade"
                    onPointerDown={stopBtnPointer}
                    onClick={onTouchGrenade}
                    className={`pointer-events-auto relative w-10 h-10 rounded-full border flex flex-col items-center justify-center touch-none cursor-pointer active:scale-95 ${
                      telemetry.grenades > 0
                        ? 'border-amber-500/80 text-amber-300'
                        : 'border-slate-700 text-slate-500'
                    }`}
                    style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
                  >
                    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                      <ellipse cx="12" cy="14" rx="5" ry="6" />
                      <path d="M10 8V5h4v3M14 5l3 2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <span className="text-[8px] font-mono font-bold leading-none">x{telemetry.grenades}</span>
                  </button>
                </div>
              )}

              {/* Compact 1-2 line Kill Feed */}
              {killFeed.length > 0 && (
                <div className="flex flex-col gap-0.5">
                  {killFeed.slice(0, 2).map((k) => (
                    <div
                      key={k.id}
                      className="px-1.5 py-0.5 rounded text-[9px] font-mono flex items-center gap-1 border border-slate-800/70 w-fit"
                      style={{ backgroundColor: 'rgba(13, 17, 24, 0.68)' }}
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
              )}
            </>
          ) : (
            <>
              {/* Desktop Top-Left: Alive Squads, Timer, Anti-Cheat Shield & Kill Feed */}
              <div
                className="flex items-center gap-2 short:gap-1.5 md:gap-3 px-2.5 py-1.5 short:px-2 short:py-1 md:px-3.5 md:py-2 rounded border border-slate-700/80"
                style={{ backgroundColor: 'rgba(13, 17, 24, 0.88)' }}
              >
                <div className="flex items-center gap-1 md:gap-1.5">
                  <span className="text-[9px] md:text-[10px] font-mono uppercase text-sky-400">CBL</span>
                  <span className="text-base short:text-sm md:text-xl font-black tabular-nums text-sky-300">
                    {telemetry.aliveCobalt}
                  </span>
                </div>
                <div className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] md:text-xs font-mono font-bold tabular-nums text-slate-200">
                  {mins}:{secs}
                </div>
                <div className="flex items-center gap-1 md:gap-1.5">
                  <span className="text-base short:text-sm md:text-xl font-black tabular-nums text-rose-300">
                    {telemetry.aliveEmber}
                  </span>
                  <span className="text-[9px] md:text-[10px] font-mono uppercase text-rose-400">EMB</span>
                </div>
              </div>

              <div
                className="flex items-center gap-1.5 md:gap-2.5 px-2 md:px-3 py-1 short:py-0.5 rounded border border-slate-800 text-[9px] md:text-[10px] font-mono text-slate-300 w-fit"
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
                <span className="text-sky-300 font-bold hidden sm:inline short:hidden">VANGUARD-AC</span>
                <span className="text-sky-300 font-bold sm:hidden short:inline">VG-AC</span>
                <span className="tabular-nums">{localPlayer?.trustScore ?? 100}%</span>
                <span className="text-slate-500">|</span>
                <span className="tabular-nums">{localPlayer?.pingMs ?? 18}ms</span>
              </div>

              <div className="flex flex-col gap-1">
                {killFeed.slice(0, 3).map((k, idx) => (
                  <div
                    key={k.id}
                    className={`px-2 py-0.5 md:px-2.5 md:py-1 rounded text-[10px] md:text-[11px] font-mono items-center gap-1.5 border border-slate-800/90 w-fit ${
                      idx >= 2 ? 'flex short:hidden' : 'flex'
                    }`}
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
            </>
          )}
        </div>
      )}

      {/* TOP-RIGHT: Utility Buttons + Live Tactical Minimap (hidden in plane/freefall/parachute on mobile touch) */}
      {showCombatHud && (
        <div className="fixed top-2 right-2.5 md:top-4 md:right-4 flex flex-col items-end gap-1 md:gap-2 z-20 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-1 md:gap-1.5">
            {isMobile && (
              <button
                type="button"
                tabIndex={-1}
                data-testid="hud-fullscreen-button"
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                onPointerDown={stopBtnPointer}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleFullscreen();
                }}
                className={`${isTouch ? 'w-7 h-7' : 'w-8 h-8 md:w-9 md:h-9'} rounded border flex items-center justify-center cursor-pointer touch-none ${
                  isFullscreen ? 'border-sky-400 text-sky-300' : 'border-slate-700 text-slate-200 hover:border-sky-500'
                }`}
                style={{ backgroundColor: 'rgba(13, 17, 24, 0.84)' }}
              >
                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 md:w-4 md:h-4" fill="none" stroke="currentColor" strokeWidth="2.2">
                  {isFullscreen ? (
                    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" strokeLinecap="round" strokeLinejoin="round" />
                  ) : (
                    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" strokeLinecap="round" strokeLinejoin="round" />
                  )}
                </svg>
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              title="Toggle Audio [M]"
              aria-label="Toggle Audio Mute"
              onPointerDown={stopBtnPointer}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleAudioMute();
              }}
              className={`${isTouch ? 'w-7 h-7' : 'w-8 h-8 md:w-9 md:h-9'} rounded border border-slate-700 flex items-center justify-center text-slate-200 hover:border-sky-500 cursor-pointer touch-none`}
              style={{ backgroundColor: 'rgba(13, 17, 24, 0.84)' }}
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 md:w-4 md:h-4">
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
              onPointerDown={stopBtnPointer}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleVoiceMode();
              }}
              className={`${isTouch ? 'w-7 h-7' : 'w-8 h-8 md:w-9 md:h-9'} rounded border flex items-center justify-center cursor-pointer touch-none ${
                voiceOpenMic ? 'border-sky-400 text-sky-300' : 'border-slate-700 text-slate-200 hover:border-sky-500'
              }`}
              style={{ backgroundColor: 'rgba(13, 17, 24, 0.84)' }}
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 md:w-4 md:h-4">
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
              onPointerDown={stopBtnPointer}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenArmory();
              }}
              className={`${isTouch ? 'w-7 h-7' : 'w-8 h-8 md:w-9 md:h-9'} rounded border border-slate-700 flex items-center justify-center text-amber-300 hover:border-amber-400 cursor-pointer touch-none`}
              style={{ backgroundColor: 'rgba(13, 17, 24, 0.84)' }}
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 md:w-4 md:h-4">
                <path d="M3 10 H19 L21 12 H15 L14 16 H10 L11 12 H3 Z" fill="#f59e0b" />
              </svg>
            </button>

            <button
              type="button"
              tabIndex={-1}
              title="Pause [Esc / P]"
              aria-label="Pause Match"
              onPointerDown={stopBtnPointer}
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              className={`${isTouch ? 'w-7 h-7' : 'w-8 h-8 md:w-9 md:h-9'} rounded border border-slate-700 flex items-center justify-center text-slate-200 hover:border-sky-500 cursor-pointer touch-none`}
              style={{ backgroundColor: 'rgba(13, 17, 24, 0.84)' }}
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 md:w-4 md:h-4">
                <rect x="6" y="5" width="4" height="14" fill="#f8fafc" />
                <rect x="14" y="5" width="4" height="14" fill="#f8fafc" />
              </svg>
            </button>
          </div>

          {/* Live Tactical Minimap */}
          <div
            className="p-1 md:p-1.5 rounded border border-slate-700/80 shadow-lg"
            style={{ backgroundColor: 'rgba(13, 17, 24, 0.84)' }}
          >
            <canvas
              ref={minimapRef}
              width={140}
              height={140}
              className={`block rounded-sm ${isTouch ? 'w-16 h-16' : 'w-16 h-16 md:w-[140px] md:h-[140px]'}`}
            />
            <div className="flex items-center justify-between text-[8px] md:text-[9px] font-mono text-slate-400 mt-0.5 px-0.5">
              <span>{localTeam.toUpperCase()}</span>
              <span>K {localPlayer?.kills ?? 0}</span>
            </div>
          </div>
        </div>
      )}

      {/* DESKTOP BOTTOM HUD BAR (Mobile Touch Rig renders HP & Ammo compactly in top-left instead!) */}
      {!isTouch && (
        <div className="fixed bottom-2.5 inset-x-2.5 short:bottom-1.5 md:inset-x-4 md:bottom-4 flex items-end justify-between gap-2 z-10">
          <div
            className="px-2.5 py-2 short:px-2.5 short:py-1.5 md:px-3.5 md:py-2.5 rounded border border-slate-700/80 min-w-[146px] md:min-w-[245px]"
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
                  className="text-lg short:text-base md:text-2xl font-black tabular-nums text-slate-100 leading-none"
                >
                  {telemetry.hp}
                </span>
              </div>
            </div>
            <div className="relative h-2 short:h-1.5 md:h-2.5 w-full rounded-sm bg-slate-800 overflow-hidden">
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

          <div
            className="px-2.5 py-2 short:px-2.5 short:py-1.5 md:px-4 md:py-2 rounded border border-slate-700/80 flex flex-col items-center gap-1"
            style={{ backgroundColor: 'rgba(13, 17, 24, 0.88)' }}
          >
            <div className="flex items-center gap-2.5 md:gap-5">
              <div className="hidden md:flex short:hidden flex-col">
                <span className="text-[11px] font-mono font-bold text-amber-300 tracking-wider">{stats.name}</span>
                <span className="text-[10px] font-mono text-slate-400">
                  {loadout.optic.toUpperCase()} · {loadout.barrel.replace('_', ' ').toUpperCase()}
                </span>
              </div>

              <div
                className="flex items-baseline gap-1 md:gap-1.5 md:border-l short:border-l-0 border-slate-700 md:pl-4 short:pl-0"
                data-testid="ammo-counter"
              >
                <span
                  className={`text-xl short:text-base md:text-2xl font-black tabular-nums leading-none ${
                    telemetry.ammoInMag === 0 ? 'text-rose-400' : 'text-slate-100'
                  }`}
                >
                  {telemetry.ammoInMag}
                </span>
                <span className="text-[10px] md:text-xs font-mono tabular-nums text-slate-400">
                  / {telemetry.reserveAmmo}
                </span>
              </div>

              <div className="hidden sm:flex short:hidden items-center gap-1.5 border-l border-slate-700 pl-3 md:pl-4 text-xs font-mono text-slate-300">
                <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px]">[G]</span>
                <span className="tabular-nums font-bold">FRAG x{telemetry.grenades}</span>
              </div>

              {telemetry.reloading && (
                <div className="w-10 md:w-16 h-1.5 bg-slate-800 rounded overflow-hidden">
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
                className="text-[9px] md:text-[10px] font-mono font-bold text-amber-300 tracking-wide whitespace-nowrap"
              >
                OUT OF AMMO — FIND AMMO KIT
              </div>
            )}
          </div>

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
      )}

      {/* LEFT MOVEMENT JOYSTICK (Shown in Skydiving, Parachuting, and Landed states; hidden in Plane) */}
      {isTouch && telemetry.alive && telemetry.dropPhase !== 'plane' && (
        <div
          data-testid="touch-move-stick"
          className="fixed bottom-4 left-4 short:bottom-3 short:left-3.5 z-20 pointer-events-auto w-28 h-28 short:w-24 short:h-24 rounded-full border-2 border-slate-400/55 flex items-center justify-center touch-none select-none"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.45)' }}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (movePointerIdRef.current !== null) return;
            e.preventDefault();
            movePointerIdRef.current = e.pointerId;
            trySetPointerCapture(e.currentTarget, e.pointerId);
            const rect = e.currentTarget.getBoundingClientRect();
            moveOriginRef.current = { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
            const rawX = (e.clientX - moveOriginRef.current.x) / 36;
            const rawY = (e.clientY - moveOriginRef.current.y) / 36;
            const mag = Math.hypot(rawX, rawY);
            const clampedX = mag > 1 ? rawX / mag : rawX;
            const clampedY = mag > 1 ? rawY / mag : rawY;
            setStickOffset({ x: clampedX * 28, y: clampedY * 28 });
            onTouchMove(clampedX, clampedY);
          }}
          onPointerMove={(e) => {
            if (e.pointerId !== movePointerIdRef.current) return;
            const origin = moveOriginRef.current;
            if (!origin) return;
            const rawX = (e.clientX - origin.x) / 36;
            const rawY = (e.clientY - origin.y) / 36;
            const mag = Math.hypot(rawX, rawY);
            const clampedX = mag > 1 ? rawX / mag : rawX;
            const clampedY = mag > 1 ? rawY / mag : rawY;
            setStickOffset({ x: clampedX * 28, y: clampedY * 28 });
            onTouchMove(clampedX, clampedY);
          }}
          onPointerUp={(e) => {
            if (e.pointerId === movePointerIdRef.current) {
              tryReleasePointerCapture(e.currentTarget, e.pointerId);
              movePointerIdRef.current = null;
              moveOriginRef.current = null;
              setStickOffset({ x: 0, y: 0 });
              onTouchMove(0, 0);
            }
          }}
          onPointerCancel={(e) => {
            if (e.pointerId === movePointerIdRef.current) {
              tryReleasePointerCapture(e.currentTarget, e.pointerId);
              movePointerIdRef.current = null;
              moveOriginRef.current = null;
              setStickOffset({ x: 0, y: 0 });
              onTouchMove(0, 0);
            }
          }}
        >
          <div
            className="w-10 h-10 short:w-9 short:h-9 rounded-full bg-sky-400/75 border border-sky-200 pointer-events-none"
            style={{ transform: `translate3d(${stickOffset.x}px, ${stickOffset.y}px, 0)` }}
          />
        </div>
      )}

      {/* RIGHT-SIDE FREE FIRE–STYLE ERGONOMIC ICON BUTTON ARC (Landed Only) */}
      {isTouchLanded && (
        <div
          data-testid="touch-action-cluster"
          className="fixed bottom-0 right-0 w-[230px] h-[220px] short:w-[210px] short:h-[195px] z-20 pointer-events-none"
        >
          {telemetry.vehicleId ? (
            <>
              {/* Vehicle Brake (Bottom-Right Primary Thumb) */}
              <button
                type="button"
                data-testid="touch-brake-button"
                aria-label="Brake Vehicle"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  trySetPointerCapture(e.currentTarget, e.pointerId);
                  onTouchBrake(true);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  tryReleasePointerCapture(e.currentTarget, e.pointerId);
                  onTouchBrake(false);
                }}
                onPointerCancel={() => onTouchBrake(false)}
                className="pointer-events-auto absolute right-4 bottom-4 w-16 h-16 short:w-14 short:h-14 rounded-full border-2 border-rose-400 bg-rose-950/85 text-rose-200 flex flex-col items-center justify-center touch-none cursor-pointer active:scale-95"
              >
                <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <circle cx="12" cy="12" r="7" />
                  <path d="M5 7a9 9 0 0 0 0 10M19 7a9 9 0 0 1 0 10" strokeLinecap="round" />
                </svg>
                <span className="text-[9px] font-mono font-bold leading-none mt-0.5">BRK</span>
              </button>

              {/* Exit Vehicle (Left of Brake) */}
              <button
                type="button"
                data-testid="touch-vehicle-button"
                aria-label="Exit Vehicle"
                onPointerDown={stopBtnPointer}
                onClick={onToggleVehicle}
                className="pointer-events-auto absolute right-[98px] short:right-[86px] bottom-5 w-12 h-12 rounded-full border border-amber-400 text-amber-300 flex flex-col items-center justify-center touch-none cursor-pointer active:scale-95"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.84)' }}
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="text-[8px] font-mono font-bold leading-none">EXIT</span>
              </button>
            </>
          ) : (
            <>
              {/* Nearby Vehicle Prompt Icon (Secondary Left Edge of Right Arc) */}
              {telemetry.nearbyVehicleName && (
                <button
                  type="button"
                  data-testid="touch-vehicle-button"
                  aria-label="Drive Vehicle"
                  onPointerDown={stopBtnPointer}
                  onClick={onToggleVehicle}
                  className="pointer-events-auto absolute right-[156px] short:right-[140px] bottom-5 w-11 h-11 rounded-full border border-amber-400 text-amber-300 flex flex-col items-center justify-center touch-none cursor-pointer active:scale-95"
                  style={{ backgroundColor: 'rgba(15, 23, 42, 0.84)' }}
                >
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="8" />
                    <circle cx="12" cy="12" r="2" />
                    <path d="M4.5 10h15M12 14v6" />
                  </svg>
                  <span className="text-[8px] font-mono font-bold leading-none">DRV</span>
                </button>
              )}

              {/* Reload: Higher up in Upper-Right / Claw Index Zone */}
              <button
                type="button"
                data-testid="touch-reload-button"
                aria-label="Reload Weapon"
                onPointerDown={stopBtnPointer}
                onClick={onTouchReload}
                className={`pointer-events-auto absolute right-[76px] bottom-[154px] short:right-[68px] short:bottom-[138px] w-11 h-11 short:w-10 short:h-10 rounded-full border flex flex-col items-center justify-center touch-none cursor-pointer active:scale-95 ${
                  telemetry.reloading
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-400/75 text-slate-100'
                }`}
                style={telemetry.reloading ? undefined : { backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M21 12a9 9 0 0 0-15.5-6.3L3 8M3 3v5h5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M3 12a9 9 0 0 0 15.5 6.3L21 16M21 21v-5h-5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="text-[8px] font-mono font-bold leading-none">RLD</span>
              </button>

              {/* ADS / Scope: Directly Above Main Fire Button */}
              <button
                type="button"
                data-testid="touch-ads-button"
                aria-label="Aim Down Sights"
                onPointerDown={stopBtnPointer}
                onClick={onTouchAds}
                className={`pointer-events-auto absolute right-5 bottom-[98px] short:right-5 short:bottom-[86px] w-12 h-12 short:w-11 short:h-11 rounded-full border flex flex-col items-center justify-center touch-none cursor-pointer active:scale-95 ${
                  telemetry.ads
                    ? 'border-sky-300 bg-sky-500/35 text-sky-100'
                    : 'border-slate-400/75 text-slate-100'
                }`}
                style={telemetry.ads ? undefined : { backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="6" />
                  <path d="M12 2v4M12 18v4M2 12h4M18 12h4" strokeLinecap="round" />
                  <circle cx="12" cy="12" r="1" fill="currentColor" />
                </svg>
                <span className="text-[8px] font-mono font-bold leading-none">ADS</span>
              </button>

              {/* Jump: Slightly Up & Left of Main Fire Button */}
              <button
                type="button"
                data-testid="touch-jump-button"
                aria-label="Jump"
                onPointerDown={stopBtnPointer}
                onClick={onTouchJump}
                className="pointer-events-auto absolute right-[98px] bottom-[74px] short:right-[86px] short:bottom-[64px] w-12 h-12 short:w-11 short:h-11 rounded-full border border-slate-400/75 text-slate-100 flex flex-col items-center justify-center touch-none cursor-pointer active:scale-95"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M12 18V7m0 0-4 4m4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M7 20h10" strokeLinecap="round" />
                </svg>
                <span className="text-[8px] font-mono font-bold leading-none">JMP</span>
              </button>

              {/* Crouch: Left / Bottom-Left of Main Fire Button */}
              <button
                type="button"
                data-testid="touch-crouch-button"
                aria-label="Crouch"
                onPointerDown={stopBtnPointer}
                onClick={onTouchCrouch}
                className={`pointer-events-auto absolute right-[98px] bottom-4 short:right-[86px] short:bottom-4 w-12 h-12 short:w-11 short:h-11 rounded-full border flex flex-col items-center justify-center touch-none cursor-pointer active:scale-95 ${
                  telemetry.crouching
                    ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                    : 'border-slate-400/75 text-slate-100'
                }`}
                style={telemetry.crouching ? undefined : { backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
              >
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M12 6v10m0 0-4-4m4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M6 19h12" strokeLinecap="round" />
                </svg>
                <span className="text-[8px] font-mono font-bold leading-none">CRH</span>
              </button>

              {/* Main Fire Button: Large Circular Icon Button in Bottom-Right Thumb Zone (+ drags POV aim while firing) */}
              <button
                type="button"
                data-testid="touch-fire-button"
                aria-label="Fire Weapon"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  firePointerIdRef.current = e.pointerId;
                  fireLastRef.current = { x: e.clientX, y: e.clientY };
                  trySetPointerCapture(e.currentTarget, e.pointerId);
                  onTouchFire(true);
                }}
                onPointerMove={(e) => {
                  if (e.pointerId !== firePointerIdRef.current) return;
                  const last = fireLastRef.current;
                  if (!last) return;
                  const dx = e.clientX - last.x;
                  const dy = e.clientY - last.y;
                  if (dx !== 0 || dy !== 0) {
                    onTouchLook(dx, dy);
                    fireLastRef.current = { x: e.clientX, y: e.clientY };
                  }
                }}
                onPointerUp={(e) => {
                  if (e.pointerId === firePointerIdRef.current) {
                    tryReleasePointerCapture(e.currentTarget, e.pointerId);
                    firePointerIdRef.current = null;
                    fireLastRef.current = null;
                    onTouchFire(false);
                  }
                }}
                onPointerCancel={(e) => {
                  if (e.pointerId === firePointerIdRef.current) {
                    tryReleasePointerCapture(e.currentTarget, e.pointerId);
                    firePointerIdRef.current = null;
                    fireLastRef.current = null;
                    onTouchFire(false);
                  }
                }}
                className="pointer-events-auto absolute right-4 bottom-4 w-[68px] h-[68px] short:w-[60px] short:h-[60px] rounded-full border-2 border-amber-200 bg-amber-500/95 active:scale-95 text-slate-950 flex flex-col items-center justify-center shadow-2xl touch-none cursor-pointer"
              >
                <svg viewBox="0 0 24 24" className="w-7 h-7 short:w-6 short:h-6" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <circle cx="12" cy="12" r="7" />
                  <path d="M12 2v3M12 19v3M2 12h3M19 12h3" strokeLinecap="round" />
                  <circle cx="12" cy="12" r="2" fill="currentColor" />
                </svg>
                <span className="text-[9px] font-black tracking-wider leading-none">FIRE</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Pointer Lock Hint (Desktop Only) */}
      {inputMode === 'keyboard-mouse' && !telemetry.pointerLocked && telemetry.dropPhase === 'landed' && telemetry.alive && (
        <div
          className="fixed top-16 left-1/2 -translate-x-1/2 px-3 py-1 rounded text-[11px] font-mono text-slate-300 border border-slate-700/70 z-20"
          style={{ backgroundColor: 'rgba(13, 17, 24, 0.78)' }}
        >
          Click Arena to Lock Mouse Aim · Arrow Keys Also Turn
        </div>
      )}
    </div>
  );
};
