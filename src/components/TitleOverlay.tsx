import React from 'react';
import type { GameMode, InputMode, PlatformKind, RegionId } from '../shared/types.ts';

interface TitleOverlayProps {
  callsign: string;
  onCallsignChange: (v: string) => void;
  mode: GameMode;
  onModeChange: (m: GameMode) => void;
  region: RegionId;
  onRegionChange: (r: RegionId) => void;
  platform: PlatformKind;
  inputMode: InputMode;
  onInputModeChange: (im: InputMode) => void;
  crossplayEnabled: boolean;
  onCrossplayToggle: () => void;
  onQuickDeploy: () => void;
  onJoinMatchmaking: () => void;
  onOpenArmory: () => void;
  serverConnected: boolean;
  isMobile: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  callsign,
  onCallsignChange,
  mode,
  onModeChange,
  region,
  onRegionChange,
  inputMode,
  onInputModeChange,
  crossplayEnabled,
  onCrossplayToggle,
  onQuickDeploy,
  onJoinMatchmaking,
  onOpenArmory,
  serverConnected,
  isMobile,
  isFullscreen,
  onToggleFullscreen,
}) => {
  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-5 md:p-10 short:p-3 overflow-y-auto">
      {/* Landscape-aware Title & Deployment Container */}
      <div className="pointer-events-auto w-full flex flex-col gap-4 mt-1 md:mt-6 max-w-[410px] short:max-w-none short:mt-0 short:flex-row short:items-center short:justify-between short:gap-4 short:my-auto">
        {/* Bespoke Inline SVG Title Lockup */}
        <div className="flex flex-col gap-1.5 short:flex-1 short:max-w-[330px]">
          <svg
            viewBox="0 0 380 86"
            className="w-full max-w-[360px] short:max-w-[270px] h-auto drop-shadow-[0_4px_18px_rgba(0,0,0,0.85)]"
            aria-label="IRONSHARD Tactical Arena"
          >
            <path
              d="M6 12 L26 12 L34 26 L26 40 L6 40 L14 26 Z"
              fill="#38bdf8"
              stroke="#0f172a"
              strokeWidth="2.5"
            />
            <path
              d="M20 46 L34 46 L26 70 L12 70 Z"
              fill="#f59e0b"
              stroke="#0f172a"
              strokeWidth="2"
            />
            <text
              x="48"
              y="48"
              fill="#f1f5f9"
              stroke="#090d14"
              strokeWidth="5"
              paintOrder="stroke fill"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontWeight="900"
              fontSize="44"
              letterSpacing="3"
            >
              IRONSHARD
            </text>
            <text
              x="50"
              y="72"
              fill="#94a3b8"
              fontFamily="ui-monospace, SFMono-Regular, monospace"
              fontWeight="700"
              fontSize="12"
              letterSpacing="3.5"
            >
              DESTRUCTIBLE TACTICAL ARENA
            </text>
          </svg>
          <div className="hidden short:block text-[10px] font-mono text-slate-200/90 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] pl-1">
            {inputMode === 'touch'
              ? 'Left Stick Move · Right Screen Aim · Dual-Thumb Fire & ADS'
              : 'WASD Move · Space Eject/Parachute/Jump · E Drive · H Medkit'}
          </div>
          {isMobile && (
            <button
              type="button"
              data-testid="mobile-fullscreen-button"
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              onClick={onToggleFullscreen}
              className="self-start mt-1 flex items-center gap-1.5 px-3 py-1.5 rounded border border-sky-400/75 bg-slate-950/85 hover:bg-slate-900 text-sky-200 text-[11px] font-mono font-bold uppercase tracking-wider shadow-lg cursor-pointer touch-none active:scale-95"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2">
                {isFullscreen ? (
                  <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" strokeLinecap="round" strokeLinejoin="round" />
                ) : (
                  <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" strokeLinecap="round" strokeLinejoin="round" />
                )}
              </svg>
              <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Mode'}</span>
            </button>
          )}
        </div>

        {/* Compact Tactical Deployment Card (solid rgba, zero backdrop-filter) */}
        <div
          className="rounded-lg border border-slate-700/80 p-4 short:p-2.5 flex flex-col gap-3 short:gap-1.5 shadow-2xl w-full short:max-w-[410px]"
          style={{ backgroundColor: 'rgba(13, 17, 24, 0.92)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="callsign-input" className="text-[11px] short:text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Operator Callsign
            </label>
            <span className="text-[11px] short:text-[10px] font-mono uppercase tracking-wider text-sky-400">
              {serverConnected ? 'NET // ONLINE' : 'NET // SYNCING'}
            </span>
          </div>
          <input
            id="callsign-input"
            type="text"
            maxLength={16}
            value={callsign}
            onChange={(e) => onCallsignChange(e.target.value.toUpperCase())}
            className="w-full rounded border border-slate-700 bg-[#151b26] px-3 py-2 short:py-1 text-sm short:text-xs font-mono font-bold tracking-wider text-slate-100 focus:outline-none focus:border-sky-500"
            placeholder="CALLSIGN"
          />

          <div className="grid grid-cols-2 gap-2.5 short:gap-1.5">
            <div className="flex flex-col gap-1 short:gap-0.5">
              <label htmlFor="mode-select" className="text-[10px] short:text-[9px] font-mono uppercase tracking-wider text-slate-400">
                Match Mode
              </label>
              <select
                id="mode-select"
                value={mode}
                onChange={(e) => onModeChange(e.target.value as GameMode)}
                className="rounded border border-slate-700 bg-[#151b26] px-2.5 py-2 short:py-1 text-xs short:text-[11px] font-semibold text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value="tdm">4v4 Squad Drop (No Respawn)</option>
                <option value="destruction">Breacher Drop (No Respawn)</option>
              </select>
            </div>

            <div className="flex flex-col gap-1 short:gap-0.5">
              <label htmlFor="region-select" className="text-[10px] short:text-[9px] font-mono uppercase tracking-wider text-slate-400">
                Server Region
              </label>
              <select
                id="region-select"
                value={region}
                onChange={(e) => onRegionChange(e.target.value as RegionId)}
                className="rounded border border-slate-700 bg-[#151b26] px-2.5 py-2 short:py-1 text-xs short:text-[11px] font-semibold text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value="na-west">NA-West (18ms)</option>
                <option value="na-east">NA-East (38ms)</option>
                <option value="eu-central">EU-Central (64ms)</option>
                <option value="ap-northeast">AP-Tokyo (24ms)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 short:gap-1.5 items-end">
            <div className="flex flex-col gap-1 short:gap-0.5">
              <label htmlFor="input-select" className="text-[10px] short:text-[9px] font-mono uppercase tracking-wider text-slate-400">
                Control Rig
              </label>
              <select
                id="input-select"
                value={inputMode}
                onChange={(e) => onInputModeChange(e.target.value as InputMode)}
                className="rounded border border-slate-700 bg-[#151b26] px-2.5 py-2 short:py-1 text-xs short:text-[11px] font-semibold text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value="keyboard-mouse">PC Mouse &amp; Keys</option>
                <option value="gamepad">Console Gamepad</option>
                <option value="touch">Mobile Touch Rig</option>
              </select>
            </div>

            <button
              type="button"
              onClick={onCrossplayToggle}
              className={`rounded border px-2.5 py-2 short:py-1 text-xs short:text-[11px] font-mono font-bold tracking-wide transition-colors cursor-pointer ${
                crossplayEnabled
                  ? 'border-sky-500/70 bg-sky-950/70 text-sky-200'
                  : 'border-slate-700 bg-[#151b26] text-slate-400'
              }`}
            >
              CROSSPLAY: {crossplayEnabled ? 'ON' : 'OFF'}
            </button>
          </div>

          {/* Primary Start CTA + 2 Secondary Actions */}
          <button
            type="button"
            data-start="true"
            onClick={onQuickDeploy}
            className="w-full mt-1 short:mt-0.5 rounded bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-black tracking-wider uppercase py-3 short:py-2 px-4 text-sm short:text-xs transition-colors shadow-lg cursor-pointer"
          >
            Deploy to Match
          </button>

          <div className="grid grid-cols-2 gap-2.5 short:gap-1.5">
            <button
              type="button"
              onClick={onJoinMatchmaking}
              className="rounded border border-sky-600/70 bg-[#142238] hover:bg-[#1a2c47] text-sky-100 font-bold text-xs short:text-[11px] uppercase tracking-wider py-2.5 short:py-1.5 px-3 transition-colors cursor-pointer"
            >
              Ranked Queue
            </button>
            <button
              type="button"
              onClick={onOpenArmory}
              className="rounded border border-slate-600 bg-[#1a202c] hover:bg-[#232b3b] text-slate-100 font-bold text-xs short:text-[11px] uppercase tracking-wider py-2.5 short:py-1.5 px-3 transition-colors cursor-pointer"
            >
              Weapon Armory
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] short:text-[9px] font-mono text-slate-400 pt-1 short:pt-0.5 border-t border-slate-800">
            <span>VANGUARD-AC v4.2 ACTIVE</span>
            <span>WEBRTC VOICE READY</span>
          </div>
        </div>
      </div>

      {/* Flat single-line control hint in bottom safe margin */}
      <div className="text-center text-xs font-mono tracking-wider text-slate-200/95 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] short:hidden">
        {inputMode === 'touch'
          ? 'Left Stick Move · Right Screen Aim · Dual-Thumb Fire & ADS · Tap Fullscreen Above'
          : 'WASD Move · Space Eject/Parachute/Jump · E Drive Car · H Medkit · Mouse Aim/Fire · R Reload · Esc Pause'}
      </div>
    </div>
  );
};
