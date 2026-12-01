import type {
  BarrelAttachmentId,
  ComputedWeaponStats,
  MagazineAttachmentId,
  OpticAttachmentId,
  UnderbarrelAttachmentId,
  WeaponChassisId,
  WeaponLoadout,
} from './types.ts';

export interface ChassisDef {
  id: WeaponChassisId;
  name: string;
  role: string;
  damage: number;
  headshotMultiplier: number;
  rpm: number;
  magSize: number;
  reserveAmmo: number;
  reloadTimeSec: number;
  spreadRad: number;
  recoilPerShot: number;
  recoilHorizontal: number;
  adsTimeSec: number;
  muzzleVelocity: number;
  maxRange: number;
  destructionMultiplier: number;
  moveSpeedMultiplier: number;
}

export const CHASSIS_CATALOG: Record<WeaponChassisId, ChassisDef> = {
  carbine: {
    id: 'carbine',
    name: 'VX-47 IRONCARBINE',
    role: 'Versatile Mid-Range Assault',
    damage: 24,
    headshotMultiplier: 1.65,
    rpm: 680,
    magSize: 32,
    reserveAmmo: 160,
    reloadTimeSec: 1.55,
    spreadRad: 0.014,
    recoilPerShot: 0.017,
    recoilHorizontal: 0.008,
    adsTimeSec: 0.16,
    muzzleVelocity: 170,
    maxRange: 140,
    destructionMultiplier: 1.1,
    moveSpeedMultiplier: 1.0,
  },
  rail_lmg: {
    id: 'rail_lmg',
    name: 'KESTREL-90 BREACHER',
    role: 'Heavy Suppression & Cover Shredder',
    damage: 29,
    headshotMultiplier: 1.45,
    rpm: 520,
    magSize: 60,
    reserveAmmo: 240,
    reloadTimeSec: 2.35,
    spreadRad: 0.022,
    recoilPerShot: 0.021,
    recoilHorizontal: 0.014,
    adsTimeSec: 0.27,
    muzzleVelocity: 155,
    maxRange: 130,
    destructionMultiplier: 1.85,
    moveSpeedMultiplier: 0.91,
  },
  dmr: {
    id: 'dmr',
    name: 'LONGBOW M8 DMR',
    role: 'Precision Marksman Railgun',
    damage: 54,
    headshotMultiplier: 2.0,
    rpm: 210,
    magSize: 12,
    reserveAmmo: 72,
    reloadTimeSec: 1.75,
    spreadRad: 0.004,
    recoilPerShot: 0.036,
    recoilHorizontal: 0.006,
    adsTimeSec: 0.21,
    muzzleVelocity: 240,
    maxRange: 210,
    destructionMultiplier: 1.35,
    moveSpeedMultiplier: 0.96,
  },
};

export interface AttachmentOption<T extends string> {
  id: T;
  label: string;
  summary: string;
  statTag: string;
}

export const BARREL_OPTIONS: AttachmentOption<BarrelAttachmentId>[] = [
  { id: 'standard', label: 'Factory Shroud', summary: 'Balanced velocity & handling', statTag: '0% DMG · 0% RECOIL' },
  { id: 'suppressor', label: 'Whisper Suppressor', summary: 'Muted audio, -12% recoil, slower ADS', statTag: '-12% RECOIL · +10% ADS' },
  { id: 'heavy_rifled', label: 'Heavy Rifled Barrel', summary: '+14% damage, +22% range, +8% recoil', statTag: '+14% DMG · +8% RECOIL' },
  { id: 'breacher', label: 'Tungsten Breacher', summary: '+65% structural destruction, +10% recoil', statTag: '+65% BREACH · +5% DMG' },
];

export const OPTIC_OPTIONS: AttachmentOption<OpticAttachmentId>[] = [
  { id: 'iron', label: 'Combat Irons', summary: 'Fastest ADS snap (65° FOV)', statTag: '-18% ADS TIME' },
  { id: 'holo', label: 'Echelon Holo', summary: 'Crisp sight picture (56° FOV)', statTag: '+12% HANDLING' },
  { id: 'acog', label: '2.5x ACOG Prism', summary: 'Long-range magnification (40° FOV)', statTag: '+25% ADS TIME · -15% RECOIL' },
  { id: 'thermal', label: 'Cryo-Thermal 2x', summary: 'High-contrast target highlight (46° FOV)', statTag: '+20% ADS TIME · THERMAL' },
];

export const MAGAZINE_OPTIONS: AttachmentOption<MagazineAttachmentId>[] = [
  { id: 'standard_mag', label: 'Polymer 1x Mag', summary: 'Fast reload & agile handling', statTag: '+8% HANDLING' },
  { id: 'extended_mag', label: 'Dual-Drum Extended', summary: '+50% capacity, +18% reload, heavier', statTag: '+50% MAG · -12% HANDLING' },
  { id: 'ap_rounds', label: 'Depleted AP Core', summary: '+12% damage, +35% cover shred, +10% recoil', statTag: '+12% DMG · +35% BREACH' },
];

export const UNDERBARREL_OPTIONS: AttachmentOption<UnderbarrelAttachmentId>[] = [
  { id: 'none', label: 'Stripped Rail', summary: 'Lightest handling & fastest ADS', statTag: '+10% HANDLING' },
  { id: 'vertical_grip', label: 'Angled Foregrip', summary: '-28% vertical & -25% horizontal recoil', statTag: '-28% RECOIL · -6% ADS' },
  { id: 'laser_sight', label: 'Tactical Laser', summary: '-35% hipfire spread & fast snap', statTag: '+15% HANDLING · -35% SPREAD' },
];

export const WEAPON_FINISHES: Array<{ label: string; hex: string }> = [
  { label: 'Carbon Slate', hex: '#2a303c' },
  { label: 'Cobalt Tactical', hex: '#2d6cdf' },
  { label: 'Ember Hazard', hex: '#d9532f' },
  { label: 'Sandstone Tan', hex: '#a8906e' },
  { label: 'Titanium Chrome', hex: '#94a3b8' },
];

export const DEFAULT_LOADOUT: WeaponLoadout = {
  chassis: 'carbine',
  barrel: 'heavy_rifled',
  optic: 'holo',
  magazine: 'standard_mag',
  underbarrel: 'vertical_grip',
  finishColor: '#2a303c',
};

export function sanitizeLoadout(input: Partial<WeaponLoadout> | undefined): WeaponLoadout {
  const chassis: WeaponChassisId =
    input?.chassis && input.chassis in CHASSIS_CATALOG ? input.chassis : DEFAULT_LOADOUT.chassis;
  const barrel: BarrelAttachmentId = BARREL_OPTIONS.some((b) => b.id === input?.barrel)
    ? (input!.barrel as BarrelAttachmentId)
    : DEFAULT_LOADOUT.barrel;
  const optic: OpticAttachmentId = OPTIC_OPTIONS.some((o) => o.id === input?.optic)
    ? (input!.optic as OpticAttachmentId)
    : DEFAULT_LOADOUT.optic;
  const magazine: MagazineAttachmentId = MAGAZINE_OPTIONS.some((m) => m.id === input?.magazine)
    ? (input!.magazine as MagazineAttachmentId)
    : DEFAULT_LOADOUT.magazine;
  const underbarrel: UnderbarrelAttachmentId = UNDERBARREL_OPTIONS.some((u) => u.id === input?.underbarrel)
    ? (input!.underbarrel as UnderbarrelAttachmentId)
    : DEFAULT_LOADOUT.underbarrel;
  const finishColor = WEAPON_FINISHES.some((f) => f.hex === input?.finishColor)
    ? input!.finishColor!
    : DEFAULT_LOADOUT.finishColor;

  return { chassis, barrel, optic, magazine, underbarrel, finishColor };
}

export function computeWeaponStats(rawLoadout: WeaponLoadout): ComputedWeaponStats {
  const loadout = sanitizeLoadout(rawLoadout);
  const base = CHASSIS_CATALOG[loadout.chassis];

  let damage = base.damage;
  let rpm = base.rpm;
  let magSize = base.magSize;
  let reserveAmmo = base.reserveAmmo;
  let reloadTimeSec = base.reloadTimeSec;
  let spreadRad = base.spreadRad;
  let adsSpreadMultiplier = 0.35;
  let recoilPerShot = base.recoilPerShot;
  let recoilHorizontal = base.recoilHorizontal;
  let adsTimeSec = base.adsTimeSec;
  let muzzleVelocity = base.muzzleVelocity;
  let maxRange = base.maxRange;
  let destructionMultiplier = base.destructionMultiplier;
  let adsFov = 62;
  let suppressed = false;
  let hasLaser = false;
  let isThermal = false;
  let moveSpeedMultiplier = base.moveSpeedMultiplier;

  switch (loadout.barrel) {
    case 'suppressor':
      suppressed = true;
      spreadRad *= 0.88;
      recoilPerShot *= 0.88;
      recoilHorizontal *= 0.85;
      maxRange *= 0.92;
      adsTimeSec *= 1.1;
      break;
    case 'heavy_rifled':
      damage *= 1.14;
      maxRange *= 1.22;
      muzzleVelocity *= 1.15;
      recoilPerShot *= 1.08;
      recoilHorizontal *= 1.06;
      adsTimeSec *= 1.08;
      moveSpeedMultiplier *= 0.98;
      break;
    case 'breacher':
      destructionMultiplier *= 1.65;
      damage *= 1.05;
      spreadRad *= 1.08;
      recoilPerShot *= 1.1;
      adsTimeSec *= 1.06;
      break;
    default:
      break;
  }

  switch (loadout.optic) {
    case 'iron':
      adsFov = 65;
      adsTimeSec *= 0.82;
      break;
    case 'holo':
      adsFov = 56;
      adsSpreadMultiplier = 0.28;
      adsTimeSec *= 0.92;
      break;
    case 'acog':
      adsFov = 40;
      adsSpreadMultiplier = 0.18;
      recoilPerShot *= 0.85;
      adsTimeSec *= 1.25;
      break;
    case 'thermal':
      adsFov = 46;
      adsSpreadMultiplier = 0.22;
      isThermal = true;
      adsTimeSec *= 1.2;
      break;
  }

  switch (loadout.magazine) {
    case 'extended_mag':
      magSize = Math.round(magSize * 1.5);
      reserveAmmo = Math.round(reserveAmmo * 1.35);
      reloadTimeSec *= 1.18;
      adsTimeSec *= 1.14;
      moveSpeedMultiplier *= 0.95;
      break;
    case 'ap_rounds':
      damage *= 1.12;
      destructionMultiplier *= 1.35;
      recoilPerShot *= 1.1;
      magSize = Math.max(8, Math.round(magSize * 0.9));
      break;
    default:
      reloadTimeSec *= 0.95;
      break;
  }

  switch (loadout.underbarrel) {
    case 'vertical_grip':
      recoilPerShot *= 0.72;
      recoilHorizontal *= 0.75;
      adsTimeSec *= 0.94;
      break;
    case 'laser_sight':
      spreadRad *= 0.65;
      adsTimeSec *= 0.88;
      moveSpeedMultiplier *= 1.02;
      hasLaser = true;
      break;
    default:
      adsTimeSec *= 0.92;
      moveSpeedMultiplier *= 1.02;
      break;
  }

  // Normalized 0-100 ratings for UI clarity and backend stat inspection
  const recoilScore = Math.max(
    12,
    Math.min(98, Math.round(100 - (recoilPerShot * 1450 + recoilHorizontal * 1200)))
  );
  const handlingScore = Math.max(
    15,
    Math.min(
      98,
      Math.round(moveSpeedMultiplier * 52 + (0.35 - Math.min(0.32, adsTimeSec)) * 130 + (2.8 - Math.min(2.6, reloadTimeSec)) * 14)
    )
  );

  return {
    name: base.name,
    role: base.role,
    damage: Math.round(damage),
    headshotMultiplier: base.headshotMultiplier,
    rpm,
    fireIntervalSec: 60 / rpm,
    magSize,
    reserveAmmo,
    reloadTimeSec: Number(reloadTimeSec.toFixed(2)),
    spreadRad,
    adsSpreadMultiplier,
    recoilPerShot: Number(recoilPerShot.toFixed(4)),
    recoilHorizontal: Number(recoilHorizontal.toFixed(4)),
    recoilScore,
    handlingScore,
    adsTimeSec: Number(adsTimeSec.toFixed(2)),
    muzzleVelocity: Math.round(muzzleVelocity),
    maxRange: Math.round(maxRange),
    destructionMultiplier: Number(destructionMultiplier.toFixed(2)),
    adsFov,
    suppressed,
    hasLaser,
    isThermal,
    moveSpeedMultiplier: Number(moveSpeedMultiplier.toFixed(2)),
  };
}
