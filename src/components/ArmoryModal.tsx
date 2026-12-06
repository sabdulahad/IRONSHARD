import React from 'react';
import type { ComputedWeaponStats, WeaponLoadout } from '../shared/types.ts';
import {
  BARREL_OPTIONS,
  CHASSIS_CATALOG,
  computeWeaponStats,
  MAGAZINE_OPTIONS,
  OPTIC_OPTIONS,
  UNDERBARREL_OPTIONS,
  WEAPON_FINISHES,
} from '../shared/weapons.ts';

interface ArmoryModalProps {
  loadout: WeaponLoadout;
  serverStats?: ComputedWeaponStats | null;
  saveState?: 'idle' | 'saving' | 'saved';
  onChange: (next: WeaponLoadout) => void;
  onClose: () => void;
}

export const ArmoryModal: React.FC<ArmoryModalProps> = ({
  loadout,
  serverStats,
  saveState = 'idle',
  onChange,
  onClose,
}) => {
  const stats = serverStats ?? computeWeaponStats(loadout);
  const chassisList = Object.values(CHASSIS_CATALOG);

  const statRows: Array<{ label: string; valueText: string; pct: number; color: string }> = [
    { label: 'Damage', valueText: `${stats.damage}`, pct: Math.min(100, (stats.damage / 68) * 100), color: 'bg-amber-400' },
    {
      label: 'Recoil Control',
      valueText: `${stats.recoilScore}/100`,
      pct: stats.recoilScore,
      color: 'bg-cyan-400',
    },
    {
      label: 'Handling',
      valueText: `${stats.handlingScore}/100 (${stats.adsTimeSec}s ADS)`,
      pct: stats.handlingScore,
      color: 'bg-violet-400',
    },
    { label: 'Fire Rate', valueText: `${stats.rpm} RPM`, pct: Math.min(100, (stats.rpm / 750) * 100), color: 'bg-sky-400' },
    {
      label: 'Destruction',
      valueText: `${stats.destructionMultiplier}x`,
      pct: Math.min(100, (stats.destructionMultiplier / 3.2) * 100),
      color: 'bg-rose-400',
    },
    {
      label: 'Effective Range',
      valueText: `${stats.maxRange}m`,
      pct: Math.min(100, (stats.maxRange / 250) * 100),
      color: 'bg-emerald-400',
    },
    {
      label: 'Mag Capacity',
      valueText: `${stats.magSize}`,
      pct: Math.min(100, (stats.magSize / 90) * 100),
      color: 'bg-indigo-400',
    },
  ];

  const barrelOpt = BARREL_OPTIONS.find((o) => o.id === loadout.barrel);
  const opticOpt = OPTIC_OPTIONS.find((o) => o.id === loadout.optic);
  const magOpt = MAGAZINE_OPTIONS.find((o) => o.id === loadout.magazine);
  const underOpt = UNDERBARREL_OPTIONS.find((o) => o.id === loadout.underbarrel);

  return (
    <div className="fixed inset-0 z-30 pointer-events-none flex flex-col justify-between p-5 short:p-2.5 gap-2 overflow-y-auto">
      {/* Top Bar */}
      <div className="pointer-events-auto flex items-center justify-between gap-2 shrink-0">
        <div
          className="px-4 py-2.5 short:px-3 short:py-1.5 rounded border border-slate-700"
          style={{ backgroundColor: 'rgba(13, 17, 24, 0.92)' }}
        >
          <div className="flex items-center gap-3">
            <span className="text-[10px] font-mono uppercase tracking-widest text-sky-400">
              3D Weapon Workbench
            </span>
            <span
              data-testid="armory-save-state"
              className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                saveState === 'saving'
                  ? 'bg-amber-500/20 text-amber-300'
                  : saveState === 'saved'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {saveState === 'saving' ? 'Syncing Loadout...' : saveState === 'saved' ? 'Saved to Server' : 'Backend Ready'}
            </span>
          </div>
          <div className="text-lg short:text-sm font-black tracking-wide text-slate-100">{stats.name}</div>
          <div className="text-xs short:hidden text-slate-400">{stats.role} · Drag 3D View to Inspect</div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="px-5 py-2.5 short:px-3.5 short:py-2 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider cursor-pointer shadow-lg shrink-0"
        >
          Equip &amp; Return
        </button>
      </div>

      {/* Bottom Compact Customization Dock leaving center 3D weapon model completely visible */}
      <div
        className="pointer-events-auto w-full max-w-[1160px] mx-auto rounded-lg border border-slate-700/90 p-4 short:p-2.5 grid grid-cols-1 md:grid-cols-12 short:grid-cols-12 gap-4 short:gap-2.5 max-h-[60dvh] overflow-y-auto"
        style={{ backgroundColor: 'rgba(13, 17, 24, 0.94)' }}
      >
        {/* Chassis & Finish Swatches */}
        <div className="md:col-span-4 short:col-span-4 flex flex-col gap-2 short:gap-1">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Weapon Chassis</div>
          <div className="flex flex-col gap-1.5">
            {chassisList.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onChange({ ...loadout, chassis: c.id })}
                className={`text-left px-3 py-1.5 rounded border transition-colors cursor-pointer ${
                  loadout.chassis === c.id
                    ? 'border-amber-400 bg-amber-500/15 text-slate-100'
                    : 'border-slate-700 bg-[#151b26] text-slate-300 hover:border-slate-500'
                }`}
              >
                <div className="text-xs font-bold">{c.name}</div>
                <div className="text-[10px] text-slate-400">{c.role}</div>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <span className="text-[10px] font-mono uppercase text-slate-400">Finish</span>
            {WEAPON_FINISHES.map((f) => (
              <button
                key={f.hex}
                type="button"
                aria-label={`Weapon Finish ${f.label}`}
                title={f.label}
                onClick={() => onChange({ ...loadout, finishColor: f.hex })}
                className={`w-6 h-6 rounded-sm border-2 cursor-pointer ${
                  loadout.finishColor === f.hex ? 'border-amber-400 scale-110' : 'border-slate-600'
                }`}
                style={{ backgroundColor: f.hex }}
              />
            ))}
          </div>
        </div>

        {/* Modular Attachments Grid */}
        <div className="md:col-span-5 short:col-span-5 grid grid-cols-2 gap-3 short:gap-1.5">
          <div className="flex flex-col gap-1 short:gap-0.5">
            <label htmlFor="att-barrel" className="text-[10px] font-mono uppercase text-slate-400">
              Barrel
            </label>
            <select
              id="att-barrel"
              value={loadout.barrel}
              onChange={(e) => onChange({ ...loadout, barrel: e.target.value as WeaponLoadout['barrel'] })}
              className="rounded border border-slate-700 bg-[#151b26] px-2.5 py-2 short:px-2 short:py-1 text-xs text-slate-100"
            >
              {BARREL_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <span className="text-[10px] font-mono text-sky-400">{barrelOpt?.statTag}</span>
            <span className="text-[10px] text-slate-400 short:hidden">{barrelOpt?.summary}</span>
          </div>

          <div className="flex flex-col gap-1 short:gap-0.5">
            <label htmlFor="att-optic" className="text-[10px] font-mono uppercase text-slate-400">
              Optic
            </label>
            <select
              id="att-optic"
              value={loadout.optic}
              onChange={(e) => onChange({ ...loadout, optic: e.target.value as WeaponLoadout['optic'] })}
              className="rounded border border-slate-700 bg-[#151b26] px-2.5 py-2 short:px-2 short:py-1 text-xs text-slate-100"
            >
              {OPTIC_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <span className="text-[10px] font-mono text-sky-400">{opticOpt?.statTag}</span>
            <span className="text-[10px] text-slate-400 short:hidden">{opticOpt?.summary}</span>
          </div>

          <div className="flex flex-col gap-1 short:gap-0.5">
            <label htmlFor="att-mag" className="text-[10px] font-mono uppercase text-slate-400">
              Magazine
            </label>
            <select
              id="att-mag"
              value={loadout.magazine}
              onChange={(e) => onChange({ ...loadout, magazine: e.target.value as WeaponLoadout['magazine'] })}
              className="rounded border border-slate-700 bg-[#151b26] px-2.5 py-2 short:px-2 short:py-1 text-xs text-slate-100"
            >
              {MAGAZINE_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <span className="text-[10px] font-mono text-sky-400">{magOpt?.statTag}</span>
            <span className="text-[10px] text-slate-400 short:hidden">{magOpt?.summary}</span>
          </div>

          <div className="flex flex-col gap-1 short:gap-0.5">
            <label htmlFor="att-under" className="text-[10px] font-mono uppercase text-slate-400">
              Underbarrel
            </label>
            <select
              id="att-under"
              value={loadout.underbarrel}
              onChange={(e) => onChange({ ...loadout, underbarrel: e.target.value as WeaponLoadout['underbarrel'] })}
              className="rounded border border-slate-700 bg-[#151b26] px-2.5 py-2 short:px-2 short:py-1 text-xs text-slate-100"
            >
              {UNDERBARREL_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <span className="text-[10px] font-mono text-sky-400">{underOpt?.statTag}</span>
            <span className="text-[10px] text-slate-400 short:hidden">{underOpt?.summary}</span>
          </div>
        </div>

        {/* Live Ballistic Telemetry Bars */}
        <div className="md:col-span-3 short:col-span-3 flex flex-col justify-center gap-1.5 short:gap-1 border-t md:border-t-0 md:border-l short:border-t-0 short:border-l border-slate-800 pt-2 md:pt-0 md:pl-4 short:pt-0 short:pl-3">
          {statRows.map((row) => (
            <div key={row.label} className="flex flex-col gap-0.5">
              <div className="flex justify-between text-[11px] short:text-[10px] font-mono">
                <span className="text-slate-400">{row.label}</span>
                <span className="text-slate-100 font-bold tabular-nums">{row.valueText}</span>
              </div>
              <div className="h-1.5 rounded-sm bg-slate-800 overflow-hidden">
                <div className={`h-full ${row.color}`} style={{ width: `${row.pct}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
