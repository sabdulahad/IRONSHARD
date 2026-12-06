import React from 'react';
import type { AntiCheatReport, InputMode, MatchmakingLobbyUpdate, MatchStateSnapshot, TeamId } from '../shared/types.ts';

interface MatchmakingModalProps {
  status: MatchmakingLobbyUpdate;
  onCancel: () => void;
  onInstantDeploy: () => void;
}

export const MatchmakingModal: React.FC<MatchmakingModalProps> = ({
  status,
  onCancel,
  onInstantDeploy,
}) => {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 short:p-2 overflow-y-auto" style={{ backgroundColor: 'rgba(9, 13, 20, 0.72)' }}>
      <div
        className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto rounded-lg border border-sky-600/60 p-6 short:p-3.5 flex flex-col gap-4 short:gap-2.5 shadow-2xl"
        style={{ backgroundColor: 'rgba(13, 17, 24, 0.96)' }}
      >
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-widest text-sky-400">Matchmaker // Skill Search</div>
            <h2 className="text-xl font-black text-slate-100 uppercase">Searching Squads</h2>
          </div>
          <span className="px-2.5 py-1 rounded bg-sky-950 border border-sky-600/60 text-xs font-mono font-bold tabular-nums text-sky-200">
            {status.queueWaitSec.toFixed(1)}s
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs font-mono">
          <div className="p-3 rounded bg-[#151b26] border border-slate-800">
            <div className="text-slate-400 text-[10px]">REGION / MODE</div>
            <div className="text-slate-100 font-bold mt-0.5 uppercase">
              {status.region} · {status.mode}
            </div>
          </div>
          <div className="p-3 rounded bg-[#151b26] border border-slate-800">
            <div className="text-slate-400 text-[10px]">MMR BRACKET</div>
            <div className="text-slate-100 font-bold tabular-nums mt-0.5">{status.mmrBracket}</div>
          </div>
          <div className="p-3 rounded bg-[#151b26] border border-slate-800">
            <div className="text-slate-400 text-[10px]">SQUAD ROSTER</div>
            <div className="text-slate-100 font-bold tabular-nums mt-0.5">
              {status.playersFound} / {status.targetPlayers} Matched
            </div>
          </div>
          <div className="p-3 rounded bg-[#151b26] border border-slate-800">
            <div className="text-slate-400 text-[10px]">CROSS-PLATFORM</div>
            <div className="text-sky-300 font-bold mt-0.5">
              {status.crossplayActive ? 'PC · CONSOLE · MOBILE' : 'SAME PLATFORM'}
            </div>
          </div>
        </div>

        <div className="flex gap-3 pt-1">
          <button
            type="button"
            onClick={onInstantDeploy}
            className="flex-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider py-2.5 cursor-pointer"
          >
            Deploy Now (Backfill Squads)
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded border border-slate-600 bg-[#1a202c] hover:bg-[#232b3b] text-slate-200 font-bold text-xs uppercase tracking-wider px-4 py-2.5 cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

interface PauseModalProps {
  inputMode: InputMode;
  onInputModeChange: (m: InputMode) => void;
  antiCheatReport: AntiCheatReport | null;
  isMobile: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onResume: () => void;
  onOpenArmory: () => void;
  onLeaveToTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  inputMode,
  onInputModeChange,
  antiCheatReport,
  isMobile,
  isFullscreen,
  onToggleFullscreen,
  onResume,
  onOpenArmory,
  onLeaveToTitle,
}) => {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 short:p-2 overflow-y-auto" style={{ backgroundColor: 'rgba(9, 13, 20, 0.72)' }}>
      <div
        className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto rounded-lg border border-slate-700 p-6 short:p-3.5 flex flex-col gap-4 short:gap-2.5 shadow-2xl"
        style={{ backgroundColor: 'rgba(13, 17, 24, 0.96)' }}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-widest text-amber-400">Match Suspended</div>
            <h2 className="text-2xl short:text-lg font-black text-slate-100 uppercase">Tactical Pause</h2>
          </div>
          {isMobile && (
            <button
              type="button"
              data-testid="pause-fullscreen-button"
              onClick={onToggleFullscreen}
              className="rounded border border-sky-500/70 bg-sky-950/60 hover:bg-sky-900/60 text-sky-200 font-mono font-bold text-[10px] uppercase tracking-wider px-2.5 py-1.5 cursor-pointer"
            >
              {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            </button>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="pause-input-mode" className="text-[10px] font-mono uppercase text-slate-400">
            Cross-Platform Input Rig
          </label>
          <select
            id="pause-input-mode"
            value={inputMode}
            onChange={(e) => onInputModeChange(e.target.value as InputMode)}
            className="rounded border border-slate-700 bg-[#151b26] px-3 py-2 text-xs font-semibold text-slate-100"
          >
            <option value="keyboard-mouse">PC Mouse &amp; Keyboard</option>
            <option value="gamepad">Console Gamepad</option>
            <option value="touch">Mobile Touch Controls</option>
          </select>
        </div>

        <div className="p-3 rounded bg-[#151b26] border border-slate-800 text-[11px] font-mono flex flex-col gap-1">
          <div className="flex justify-between">
            <span className="text-sky-400 font-bold">VANGUARD-AC ENGINE</span>
            <span className="text-slate-300">{antiCheatReport?.matchIntegrityHash ?? 'VG-ACTIVE-CLEAN'}</span>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Verified Operators: {antiCheatReport?.verifiedPlayers ?? 8}</span>
            <span>Blocked Exploits: {antiCheatReport?.totalViolationsBlocked ?? 0}</span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onResume}
            className="w-full rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider py-3 cursor-pointer"
          >
            Resume Combat
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenArmory}
              className="rounded border border-slate-600 bg-[#1a202c] hover:bg-[#232b3b] text-slate-100 font-bold text-xs uppercase tracking-wider py-2.5 cursor-pointer"
            >
              Weapon Armory
            </button>
            <button
              type="button"
              onClick={onLeaveToTitle}
              className="rounded border border-rose-700/60 bg-rose-950/50 hover:bg-rose-900/50 text-rose-200 font-bold text-xs uppercase tracking-wider py-2.5 cursor-pointer"
            >
              Leave Match
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface GameOverModalProps {
  winner: TeamId | 'draw';
  localTeam: TeamId;
  snapshot: MatchStateSnapshot | null;
  localPlayerId: string | null;
  antiCheatReport: AntiCheatReport | null;
  onPlayAgain: () => void;
  onReturnTitle: () => void;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  winner,
  localTeam,
  snapshot,
  localPlayerId,
  antiCheatReport,
  onPlayAgain,
  onReturnTitle,
}) => {
  const victory = winner === localTeam;
  const me = snapshot?.players.find((p) => p.id === localPlayerId);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 short:p-2 overflow-y-auto" style={{ backgroundColor: 'rgba(9, 13, 20, 0.78)' }}>
      <div
        className="w-full max-w-lg max-h-[calc(100dvh-16px)] overflow-y-auto rounded-lg border border-slate-700 p-6 short:p-3.5 flex flex-col gap-4 short:gap-2.5 shadow-2xl"
        style={{ backgroundColor: 'rgba(13, 17, 24, 0.97)' }}
      >
        <div className="flex items-center justify-between">
          <div>
            <div className={`text-xs font-mono uppercase tracking-widest ${victory ? 'text-sky-400' : 'text-rose-400'}`}>
              {winner === 'draw' ? 'Stalemate' : victory ? 'Last Squad Standing' : 'Squad Eliminated'}
            </div>
            <h2 className="text-3xl short:text-xl font-black text-slate-100 uppercase">
              {winner === 'draw' ? 'Match Draw' : victory ? 'Booyah · Victory' : 'Eliminated'}
            </h2>
          </div>
          <div className="text-right font-mono tabular-nums">
            <div className="text-xs text-slate-400">SURVIVORS / KILLS</div>
            <div className="text-2xl font-black">
              <span className="text-sky-300">{snapshot?.aliveCobalt ?? 0}</span>
              <span className="text-slate-500 mx-1.5">:</span>
              <span className="text-rose-300">{snapshot?.aliveEmber ?? 0}</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-center font-mono">
          <div className="p-3 rounded bg-[#151b26] border border-slate-800">
            <div className="text-[10px] text-slate-400">KILLS / DEATHS</div>
            <div className="text-xl font-black tabular-nums text-slate-100 mt-1">
              {me?.kills ?? 0} / {me?.deaths ?? 0}
            </div>
          </div>
          <div className="p-3 rounded bg-[#151b26] border border-slate-800">
            <div className="text-[10px] text-slate-400">DESTRUCTION</div>
            <div className="text-xl font-black tabular-nums text-amber-300 mt-1">
              {me?.destructionScore ?? 0}
            </div>
          </div>
          <div className="p-3 rounded bg-[#151b26] border border-slate-800">
            <div className="text-[10px] text-slate-400">DAMAGE DEALT</div>
            <div className="text-xl font-black tabular-nums text-sky-300 mt-1">
              {me?.damageDealt ?? 0}
            </div>
          </div>
        </div>

        <div className="p-3 rounded bg-[#151b26] border border-slate-800 text-[11px] font-mono text-slate-300 flex justify-between">
          <span>VANGUARD-AC INTEGRITY</span>
          <span className="text-sky-300 font-bold">
            {antiCheatReport?.matchIntegrityHash ?? 'VG-VERIFIED-CLEAN'}
          </span>
        </div>

        <div className="flex gap-3 pt-1">
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="flex-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider py-3 cursor-pointer"
          >
            Play Again
          </button>
          <button
            type="button"
            onClick={onReturnTitle}
            className="rounded border border-slate-600 bg-[#1a202c] hover:bg-[#232b3b] text-slate-200 font-bold text-xs uppercase tracking-wider px-5 py-3 cursor-pointer"
          >
            Title
          </button>
        </div>
      </div>
    </div>
  );
};
