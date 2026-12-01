import {
  buildModularCells,
  getCellWorldBounds,
  isColumnWalkableBreach,
  mapHitPointToCell,
} from './destructibles.ts';
import type {
  CarSpawnSpec,
  DestructibleKind,
  DestructibleStructure,
  HouseSpec,
  PickupKit,
  StaticObstacle,
  TeamId,
  TreeSpec,
  Vec3,
} from './types.ts';

export const ARENA_HALF_SIZE = 135;
// Slightly compact tactical player proportions so 1-storey and 2-storey houses feel grand & realistic
export const PLAYER_RADIUS = 0.42;
export const PLAYER_EYE_HEIGHT = 1.32;
export const PLAYER_CROUCH_EYE_HEIGHT = 0.84;
export const PLAYER_HEIGHT = 1.48;
export const PLAYER_VISUAL_SCALE = 0.82;
export const PLANE_ALTITUDE = 54;

export interface SpawnPoint {
  team: TeamId;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export const SPAWN_POINTS: SpawnPoint[] = [
  { team: 'cobalt', x: -34, y: 0, z: -34, yaw: -Math.PI * 0.75 },
  { team: 'cobalt', x: -48, y: 0, z: -12, yaw: -Math.PI * 0.5 },
  { team: 'cobalt', x: -12, y: 0, z: -48, yaw: Math.PI },
  { team: 'cobalt', x: -58, y: 0, z: -46, yaw: -Math.PI * 0.75 },
  { team: 'ember', x: 34, y: 0, z: 34, yaw: Math.PI * 0.25 },
  { team: 'ember', x: 48, y: 0, z: 12, yaw: Math.PI * 0.5 },
  { team: 'ember', x: 12, y: 0, z: 48, yaw: 0 },
  { team: 'ember', x: 58, y: 0, z: 46, yaw: Math.PI * 0.25 },
];

export interface RoadSegment {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export const ROAD_SEGMENTS: RoadSegment[] = [
  // Main North-South Avenue
  { x: 0, z: 0, width: 9.5, depth: 256 },
  // Main East-West Avenue
  { x: 0, z: 0, width: 256, depth: 9.5 },
  // North Village Loop Road
  { x: 0, z: -56, width: 192, depth: 7.5 },
  // South Village Loop Road
  { x: 0, z: 56, width: 192, depth: 7.5 },
];

// 16 Houses across 4 Village Compounds (5 Two-Storey + 11 One-Storey)
export const HOUSES: HouseSpec[] = [
  // Central Crossroads Compound (2 Two-Storey + 2 One-Storey)
  {
    id: 'house_2f_nw_core',
    name: 'West Manor',
    stories: 2,
    x: -18,
    z: -20,
    width: 14,
    depth: 12,
    storyHeight: 3.8,
    wallColor: 0xd8cfc2,
    roofColor: 0x8b3a2b,
    doorAxis: 'z',
    stairSide: 'left',
  },
  {
    id: 'house_2f_se_core',
    name: 'East Manor',
    stories: 2,
    x: 18,
    z: 20,
    width: 14,
    depth: 12,
    storyHeight: 3.8,
    wallColor: 0xcbc2b3,
    roofColor: 0x3b4958,
    doorAxis: 'z',
    stairSide: 'right',
  },
  {
    id: 'house_1f_ne_core',
    name: 'Crossroads Clinic',
    stories: 1,
    x: 18,
    z: -20,
    width: 11,
    depth: 10,
    storyHeight: 3.8,
    wallColor: 0xdcd6cb,
    roofColor: 0x5c4738,
    doorAxis: 'z',
  },
  {
    id: 'house_1f_sw_core',
    name: 'Corner Market',
    stories: 1,
    x: -18,
    z: 20,
    width: 11,
    depth: 10,
    storyHeight: 3.8,
    wallColor: 0xcfc4b4,
    roofColor: 0x6f3c2d,
    doorAxis: 'z',
  },

  // North Ridge Village (1 Two-Storey + 3 One-Storey)
  {
    id: 'house_2f_north',
    name: 'Ridge Villa',
    stories: 2,
    x: 18,
    z: -76,
    width: 14,
    depth: 12,
    storyHeight: 3.8,
    wallColor: 0xd5cdc0,
    roofColor: 0x455a44,
    doorAxis: 'z',
    stairSide: 'left',
  },
  {
    id: 'house_1f_n_west',
    name: 'Pine Lodge',
    stories: 1,
    x: -20,
    z: -76,
    width: 11,
    depth: 10,
    storyHeight: 3.8,
    wallColor: 0xc8bfb0,
    roofColor: 0x7c3e2a,
    doorAxis: 'z',
  },
  {
    id: 'house_1f_nw_outer',
    name: 'Meadow Barn',
    stories: 1,
    x: -66,
    z: -76,
    width: 11,
    depth: 10,
    storyHeight: 3.8,
    wallColor: 0xd1c7b8,
    roofColor: 0x4a5568,
    doorAxis: 'z',
  },
  {
    id: 'house_1f_ne_outer',
    name: 'Lookout Cottage',
    stories: 1,
    x: 66,
    z: -76,
    width: 11,
    depth: 10,
    storyHeight: 3.8,
    wallColor: 0xd8d0c3,
    roofColor: 0x6e4730,
    doorAxis: 'z',
  },

  // West Timber Compound (1 Two-Storey + 3 One-Storey)
  {
    id: 'house_2f_west',
    name: 'Timber Estate',
    stories: 2,
    x: -76,
    z: -22,
    width: 14,
    depth: 12,
    storyHeight: 3.8,
    wallColor: 0xc9beae,
    roofColor: 0x3f4e5f,
    doorAxis: 'z',
    stairSide: 'left',
  },
  {
    id: 'house_1f_w_south',
    name: 'Orchard House',
    stories: 1,
    x: -76,
    z: 22,
    width: 11,
    depth: 10,
    storyHeight: 3.8,
    wallColor: 0xd7cfc2,
    roofColor: 0x854430,
    doorAxis: 'z',
  },
  {
    id: 'house_1f_w_far',
    name: 'Mill Cabin',
    stories: 1,
    x: -108,
    z: -20,
    width: 11,
    depth: 10,
    storyHeight: 3.8,
    wallColor: 0xc5bba9,
    roofColor: 0x4d5d43,
    doorAxis: 'z',
  },
  {
    id: 'house_1f_sw_outer',
    name: 'Valley Cottage',
    stories: 1,
    x: -66,
    z: 76,
    width: 11,
    depth: 10,
    storyHeight: 3.8,
    wallColor: 0xd4cbbe,
    roofColor: 0x73422e,
    doorAxis: 'z',
  },

  // East Highland Outpost (1 Two-Storey + 3 One-Storey)
  {
    id: 'house_2f_east',
    name: 'Highland Manor',
    stories: 2,
    x: 76,
    z: 22,
    width: 14,
    depth: 12,
    storyHeight: 3.8,
    wallColor: 0xdcd4c8,
    roofColor: 0x7a3829,
    doorAxis: 'z',
    stairSide: 'right',
  },
  {
    id: 'house_1f_e_north',
    name: 'Creek House',
    stories: 1,
    x: 76,
    z: -22,
    width: 11,
    depth: 10,
    storyHeight: 3.8,
    wallColor: 0xcbc2b5,
    roofColor: 0x3b4f41,
    doorAxis: 'z',
  },
  {
    id: 'house_1f_e_far',
    name: 'Hilltop Cabin',
    stories: 1,
    x: 108,
    z: 20,
    width: 11,
    depth: 10,
    storyHeight: 3.8,
    wallColor: 0xd2c8b8,
    roofColor: 0x4b5563,
    doorAxis: 'z',
  },
  {
    id: 'house_1f_s_core',
    name: 'South Ranch',
    stories: 1,
    x: -20,
    z: 76,
    width: 11,
    depth: 10,
    storyHeight: 3.8,
    wallColor: 0xd7cfc1,
    roofColor: 0x82442f,
    doorAxis: 'z',
  },
];

function buildTreesForVillage(): TreeSpec[] {
  const list: TreeSpec[] = [];

  // 2 Natural trees in each of the 16 houses' yards (32 yard trees)
  HOUSES.forEach((h, idx) => {
    const hw = h.width * 0.5;
    const hd = h.depth * 0.5;
    list.push({
      id: `tree_${h.id}_1`,
      houseId: h.id,
      x: Number((h.x - hw - 3.6).toFixed(1)),
      z: Number((h.z - hd * 0.5).toFixed(1)),
      scale: 0.95 + (idx % 4) * 0.08,
      trunkRadius: 0.34,
      height: 6.4 + (idx % 3) * 0.7,
      variant: idx % 2 === 0 ? 'oak' : 'pine',
    });
    list.push({
      id: `tree_${h.id}_2`,
      houseId: h.id,
      x: Number((h.x + hw + 3.6).toFixed(1)),
      z: Number((h.z + hd * 0.5).toFixed(1)),
      scale: 0.9 + ((idx + 1) % 4) * 0.08,
      trunkRadius: 0.32,
      height: 6.0 + ((idx + 1) % 3) * 0.75,
      variant: idx % 2 === 0 ? 'pine' : 'oak',
    });
  });

  // Natural perimeter grove & roadside woodland trees
  const groveCoords: Array<[number, number]> = [
    [-124, -110], [-94, -118], [-48, -114], [12, -116], [52, -114], [96, -118], [122, -98],
    [-124, -52], [-122, 10], [-124, 54], [-116, 102], [-78, 118], [-32, 116], [18, 118],
    [68, 116], [114, 106], [124, 58], [124, -10], [124, -54], [46, 78], [88, 76],
    [-46, -40], [46, -40], [-46, 40], [46, 40], [-102, 54], [102, -54],
  ];
  groveCoords.forEach(([tx, tz], i) => {
    list.push({
      id: `tree_grove_${i}`,
      houseId: 'wild_grove',
      x: tx,
      z: tz,
      scale: 1.05 + (i % 5) * 0.08,
      trunkRadius: 0.38,
      height: 7.0 + (i % 4) * 0.65,
      variant: i % 3 === 0 ? 'oak' : 'pine',
    });
  });

  return list;
}

export const YARD_TREES: TreeSpec[] = buildTreesForVillage();

export const CAR_SPAWNS: CarSpawnSpec[] = [
  { id: 'car_1', name: 'Nomad SUV', x: -2.4, z: -36, yaw: 0, color: 0x4b5d42 },
  { id: 'car_2', name: 'Dune 4x4', x: 2.4, z: 36, yaw: Math.PI, color: 0xb08d57 },
  { id: 'car_3', name: 'Patrol Truck', x: -42, z: 2.4, yaw: Math.PI * 0.5, color: 0x3b4c5e },
  { id: 'car_4', name: 'Trailblazer', x: 42, z: -2.4, yaw: -Math.PI * 0.5, color: 0x8f392d },
  { id: 'car_5', name: 'Ranger 4x4', x: -44, z: -56, yaw: Math.PI * 0.5, color: 0x3d444d },
  { id: 'car_6', name: 'Outpost SUV', x: 44, z: 56, yaw: -Math.PI * 0.5, color: 0x5d6b58 },
];

export function buildStaticObstaclesFromVillage(): StaticObstacle[] {
  const list: StaticObstacle[] = [];

  for (const h of HOUSES) {
    const totalH = h.stories * h.storyHeight;
    const hw = h.width * 0.5;
    const hd = h.depth * 0.5;
    const doorHalf = 1.7; // Wide 3.4m front & back doorways
    const wingW = Math.max(1.8, hw - 0.7 - doorHalf);
    const wingOffset = doorHalf + wingW * 0.5;
    const sideDepth = h.depth - 1.4;
    const wallH = h.storyHeight - 0.25;

    // 4 Corner structural pillars
    const corners: Array<[string, number, number]> = [
      ['nw', h.x - hw + 0.35, h.z - hd + 0.35],
      ['ne', h.x + hw - 0.35, h.z - hd + 0.35],
      ['sw', h.x - hw + 0.35, h.z + hd - 0.35],
      ['se', h.x + hw - 0.35, h.z + hd - 0.35],
    ];
    for (const [tag, cx, cz] of corners) {
      list.push({
        id: `${h.id}_col_${tag}`,
        kind: 'pillar',
        x: cx,
        y: 0,
        z: cz,
        width: 0.7,
        height: totalH,
        depth: 0.7,
      });
    }

    // Solid INDESTRUCTIBLE 1F House Walls (bullets CANNOT destroy house walls)
    list.push(
      { id: `${h.id}_wall_n_l`, kind: 'pillar', x: h.x - wingOffset, y: 0, z: h.z - hd + 0.28, width: wingW, height: wallH, depth: 0.52 },
      { id: `${h.id}_wall_n_r`, kind: 'pillar', x: h.x + wingOffset, y: 0, z: h.z - hd + 0.28, width: wingW, height: wallH, depth: 0.52 },
      { id: `${h.id}_wall_s_l`, kind: 'pillar', x: h.x - wingOffset, y: 0, z: h.z + hd - 0.28, width: wingW, height: wallH, depth: 0.52 },
      { id: `${h.id}_wall_s_r`, kind: 'pillar', x: h.x + wingOffset, y: 0, z: h.z + hd - 0.28, width: wingW, height: wallH, depth: 0.52 },
      { id: `${h.id}_wall_w_1f`, kind: 'pillar', x: h.x - hw + 0.28, y: 0, z: h.z, width: 0.52, height: wallH, depth: sideDepth },
      { id: `${h.id}_wall_e_1f`, kind: 'pillar', x: h.x + hw - 0.28, y: 0, z: h.z, width: 0.52, height: wallH, depth: sideDepth }
    );

    // Roof canopy overhead
    list.push({
      id: `${h.id}_roof`,
      kind: 'platform',
      x: h.x,
      y: totalH,
      z: h.z,
      width: h.width + 1.0,
      height: 0.45,
      depth: h.depth + 1.0,
    });

    // 2nd-storey walls, deck & interior staircase
    if (h.stories === 2) {
      const f2Y = h.storyHeight;
      const f2WallH = h.storyHeight - 0.25;
      list.push(
        { id: `${h.id}_wall_2f_n_l`, kind: 'pillar', x: h.x - wingOffset, y: f2Y, z: h.z - hd + 0.28, width: wingW, height: f2WallH, depth: 0.48 },
        { id: `${h.id}_wall_2f_n_r`, kind: 'pillar', x: h.x + wingOffset, y: f2Y, z: h.z - hd + 0.28, width: wingW, height: f2WallH, depth: 0.48 },
        { id: `${h.id}_wall_2f_s_l`, kind: 'pillar', x: h.x - wingOffset, y: f2Y, z: h.z + hd - 0.28, width: wingW, height: f2WallH, depth: 0.48 },
        { id: `${h.id}_wall_2f_s_r`, kind: 'pillar', x: h.x + wingOffset, y: f2Y, z: h.z + hd - 0.28, width: wingW, height: f2WallH, depth: 0.48 },
        { id: `${h.id}_wall_2f_w`, kind: 'pillar', x: h.x - hw + 0.28, y: f2Y, z: h.z, width: 0.48, height: f2WallH, depth: sideDepth },
        { id: `${h.id}_wall_2f_e`, kind: 'pillar', x: h.x + hw - 0.28, y: f2Y, z: h.z, width: 0.48, height: f2WallH, depth: sideDepth }
      );

      const stairW = 2.1;
      const stairD = 6.4;
      const stairZCenter = h.z + 0.6;
      const stairNorthZ = stairZCenter - stairD * 0.5;
      const isLeft = h.stairSide !== 'right';
      const stairX = isLeft ? h.x - hw + 0.65 + stairW * 0.5 : h.x + hw - 0.65 - stairW * 0.5;

      // Staircase ramp rising from South (y=0) to North (y=storyHeight)
      list.push({
        id: `${h.id}_stairs`,
        kind: 'ramp',
        x: stairX,
        y: 0,
        z: stairZCenter,
        width: stairW - 0.1,
        height: h.storyHeight,
        depth: stairD,
        rampAxis: 'z',
        rampDir: -1,
      });

      const mainW = h.width - 0.7 - stairW;
      const mainX = isLeft ? h.x + stairW * 0.5 : h.x - stairW * 0.5;
      list.push({
        id: `${h.id}_2f_main`,
        kind: 'platform',
        x: mainX,
        y: h.storyHeight - 0.25,
        z: h.z,
        width: mainW,
        height: 0.25,
        depth: h.depth - 0.7,
      });

      const northSpan = stairNorthZ - (h.z - hd + 0.35);
      if (northSpan > 0.3) {
        list.push({
          id: `${h.id}_2f_landing`,
          kind: 'platform',
          x: stairX,
          y: h.storyHeight - 0.25,
          z: h.z - hd + 0.35 + northSpan * 0.5,
          width: stairW + 0.1,
          height: 0.25,
          depth: northSpan,
        });
      }
    }
  }

  // Solid tree trunk colliders
  for (const t of YARD_TREES) {
    list.push({
      id: `${t.id}_trunk`,
      kind: 'pillar',
      x: t.x,
      y: 0,
      z: t.z,
      width: t.trunkRadius * 2,
      height: t.height * 0.55,
      depth: t.trunkRadius * 2,
    });
  }

  return list;
}

export const STATIC_OBSTACLES: StaticObstacle[] = buildStaticObstaclesFromVillage();

export function createInitialPickups(): PickupKit[] {
  const kits: PickupKit[] = [];

  for (const h of HOUSES) {
    const isLeftStair = h.stairSide !== 'right';
    const f1OffsetX = h.stories === 2 ? (isLeftStair ? 2.4 : -2.4) : 2.0;

    kits.push({
      id: `${h.id}_1f_ammo`,
      kind: 'ammo_kit',
      houseId: h.id,
      floor: 1,
      x: Number((h.x + f1OffsetX).toFixed(2)),
      y: 0,
      z: Number((h.z - 1.5).toFixed(2)),
      available: true,
    });
    kits.push({
      id: `${h.id}_1f_health`,
      kind: 'health_kit',
      houseId: h.id,
      floor: 1,
      x: Number((h.x + f1OffsetX).toFixed(2)),
      y: 0,
      z: Number((h.z + 1.5).toFixed(2)),
      available: true,
    });

    if (h.stories === 2) {
      const f2X = isLeftStair ? h.x + 2.8 : h.x - 2.8;
      kits.push({
        id: `${h.id}_2f_ammo`,
        kind: 'ammo_kit',
        houseId: h.id,
        floor: 2,
        x: Number(f2X.toFixed(2)),
        y: h.storyHeight,
        z: Number((h.z - 2.0).toFixed(2)),
        available: true,
      });
      kits.push({
        id: `${h.id}_2f_health`,
        kind: 'health_kit',
        houseId: h.id,
        floor: 2,
        x: Number(f2X.toFixed(2)),
        y: h.storyHeight,
        z: Number((h.z + 2.0).toFixed(2)),
        available: true,
      });
    }
  }

  return kits;
}

function getGridDimensions(kind: DestructibleKind): { cols: number; rows: number } {
  switch (kind) {
    case 'concrete_wall':
      return { cols: 4, rows: 2 };
    case 'house_wall':
      return { cols: 3, rows: 2 };
    case 'container':
      return { cols: 3, rows: 2 };
    case 'bridge_barrier':
      return { cols: 3, rows: 1 };
    case 'watchtower':
      return { cols: 2, rows: 2 };
    case 'reactor_pylon':
      return { cols: 1, rows: 2 };
    case 'fuel_barrel':
      return { cols: 1, rows: 1 };
  }
}

function d(
  id: string,
  kind: DestructibleKind,
  zone: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  maxHp: number,
  explosive = false
): DestructibleStructure {
  const { cols, rows } = getGridDimensions(kind);
  const cells = buildModularCells(cols, rows, maxHp);
  const actualMaxHp = cells.reduce((acc, c) => acc + c.maxHp, 0);
  return {
    id,
    kind,
    zone,
    x,
    y,
    z,
    width,
    height,
    depth,
    rotationY: 0,
    cols,
    rows,
    cells,
    maxHp: actualMaxHp,
    hp: actualMaxHp,
    destroyed: false,
    explosive,
    explosionRadius: explosive ? 9.5 : 0,
    explosionDamage: explosive ? 95 : 0,
  };
}

// House walls are indestructible; only outdoor tactical crates, barriers & fuel drums are destructible
export function createInitialDestructibles(): DestructibleStructure[] {
  return [
    d('cover_cross_nw', 'concrete_wall', 'Crossroads', -9, 0, -9, 4.8, 1.8, 0.7, 220),
    d('cover_cross_se', 'concrete_wall', 'Crossroads', 9, 0, 9, 4.8, 1.8, 0.7, 220),
    d('crate_n_road', 'container', 'North Road', -8, 0, -48, 3.6, 2.0, 2.0, 240),
    d('crate_s_road', 'container', 'South Road', 8, 0, 48, 3.6, 2.0, 2.0, 240),
    d('crate_w_road', 'container', 'West Road', -48, 0, -9, 2.2, 2.0, 3.6, 240),
    d('crate_e_road', 'container', 'East Road', 48, 0, 9, 2.2, 2.0, 3.6, 240),
    d('barrel_nw', 'fuel_barrel', 'West Manor Yard', -28, 0, -14, 1.0, 1.5, 1.0, 80, true),
    d('barrel_se', 'fuel_barrel', 'East Manor Yard', 28, 0, 14, 1.0, 1.5, 1.0, 80, true),
    d('barrel_north', 'fuel_barrel', 'Ridge Villa Yard', 9, 0, -68, 1.0, 1.5, 1.0, 80, true),
    d('barrel_west', 'fuel_barrel', 'Timber Estate Yard', -66, 0, -16, 1.0, 1.5, 1.0, 80, true),
    d('barrel_east', 'fuel_barrel', 'Highland Manor Yard', 66, 0, 16, 1.0, 1.5, 1.0, 80, true),
    d('barrier_n', 'bridge_barrier', 'North Checkpoint', 0, 0, -64, 4.2, 1.2, 0.65, 150),
    d('barrier_s', 'bridge_barrier', 'South Checkpoint', 0, 0, 64, 4.2, 1.2, 0.65, 150),
  ];
}

export function groundHeightAt(
  x: number,
  z: number,
  obstacles: StaticObstacle[] = STATIC_OBSTACLES,
  currentY = 999
): number {
  let maxGround = 0;
  for (const obs of obstacles) {
    const hw = obs.width * 0.5;
    const hd = obs.depth * 0.5;
    if (x >= obs.x - hw && x <= obs.x + hw && z >= obs.z - hd && z <= obs.z + hd) {
      if (obs.kind === 'platform') {
        const top = obs.y + obs.height;
        if (currentY + 0.85 >= top) {
          maxGround = Math.max(maxGround, top);
        }
      } else if (obs.kind === 'ramp') {
        let t = 0;
        if (obs.rampAxis === 'z') {
          const relZ = (z - (obs.z - hd)) / obs.depth;
          t = obs.rampDir === 1 ? relZ : 1 - relZ;
        } else {
          const relX = (x - (obs.x - hw)) / obs.width;
          t = obs.rampDir === 1 ? relX : 1 - relX;
        }
        const h = obs.y + Math.max(0, Math.min(1, t)) * obs.height;
        if (currentY + 1.1 >= h) {
          maxGround = Math.max(maxGround, h);
        }
      }
    }
  }
  return maxGround;
}

export interface AabbBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export function obstacleToAabb(obs: { x: number; y: number; z: number; width: number; height: number; depth: number }): AabbBox {
  return {
    minX: obs.x - obs.width * 0.5,
    maxX: obs.x + obs.width * 0.5,
    minY: obs.y,
    maxY: obs.y + obs.height,
    minZ: obs.z - obs.depth * 0.5,
    maxZ: obs.z + obs.depth * 0.5,
  };
}

export function resolveHorizontalCollision(
  x: number,
  y: number,
  z: number,
  radius: number,
  destructibles: DestructibleStructure[],
  obstacles: StaticObstacle[] = STATIC_OBSTACLES
): { x: number; z: number } {
  let nx = Math.max(-ARENA_HALF_SIZE + radius, Math.min(ARENA_HALF_SIZE - radius, x));
  let nz = Math.max(-ARENA_HALF_SIZE + radius, Math.min(ARENA_HALF_SIZE - radius, z));

  const checkBox = (box: AabbBox) => {
    if (y + PLAYER_HEIGHT <= box.minY || y + 0.52 >= box.maxY) return;
    const closestX = Math.max(box.minX, Math.min(nx, box.maxX));
    const closestZ = Math.max(box.minZ, Math.min(nz, box.maxZ));
    const dx = nx - closestX;
    const dz = nz - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq < radius * radius) {
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        nx += (dx / dist) * push;
        nz += (dz / dist) * push;
      } else {
        const penLeft = Math.abs(nx - box.minX);
        const penRight = Math.abs(box.maxX - nx);
        const penFront = Math.abs(nz - box.minZ);
        const penBack = Math.abs(box.maxZ - nz);
        const m = Math.min(penLeft, penRight, penFront, penBack);
        if (m === penLeft) nx = box.minX - radius;
        else if (m === penRight) nx = box.maxX + radius;
        else if (m === penFront) nz = box.minZ - radius;
        else nz = box.maxZ + radius;
      }
    }
  };

  for (const obs of obstacles) {
    if (obs.kind === 'ramp') continue;
    checkBox(obstacleToAabb(obs));
  }
  for (const dItem of destructibles) {
    if (dItem.destroyed) continue;
    if (dItem.cells.length > 1) {
      for (const cell of dItem.cells) {
        if (cell.breached) continue;
        checkBox(getCellWorldBounds(dItem, cell));
      }
    } else if (!isColumnWalkableBreach(dItem, nx, nz)) {
      checkBox(obstacleToAabb(dItem));
    }
  }

  return { x: nx, z: nz };
}

export function rayIntersectsAabb(
  origin: Vec3,
  dir: Vec3,
  box: AabbBox,
  maxDist: number
): number | null {
  let tmin = 0;
  let tmax = maxDist;

  const axes: Array<[number, number, number, number]> = [
    [origin.x, dir.x, box.minX, box.maxX],
    [origin.y, dir.y, box.minY, box.maxY],
    [origin.z, dir.z, box.minZ, box.maxZ],
  ];

  for (const [o, dVal, minB, maxB] of axes) {
    if (Math.abs(dVal) < 1e-8) {
      if (o < minB || o > maxB) return null;
    } else {
      let t1 = (minB - o) / dVal;
      let t2 = (maxB - o) / dVal;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin >= 0 && tmin <= maxDist ? tmin : null;
}

export function raycastArenaWorld(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  destructibles: DestructibleStructure[],
  obstacles: StaticObstacle[] = STATIC_OBSTACLES
): {
  distance: number;
  hitType: 'static' | 'destructible' | 'ground';
  destructibleId?: string;
  cellIndex?: number;
} | null {
  let closestDist = maxDist + 1;
  let hitType: 'static' | 'destructible' | 'ground' | null = null;
  let destructibleId: string | undefined;
  let cellIndex: number | undefined;

  if (dir.y < -1e-5 && origin.y > 0) {
    const tGround = -origin.y / dir.y;
    if (tGround >= 0 && tGround < closestDist) {
      closestDist = tGround;
      hitType = 'ground';
    }
  }

  for (const obs of obstacles) {
    const t = rayIntersectsAabb(origin, dir, obstacleToAabb(obs), maxDist);
    if (t !== null && t < closestDist) {
      closestDist = t;
      hitType = 'static';
      destructibleId = undefined;
      cellIndex = undefined;
    }
  }

  for (const dItem of destructibles) {
    if (dItem.destroyed) continue;
    const broadT = rayIntersectsAabb(origin, dir, obstacleToAabb(dItem), maxDist);
    if (broadT === null || broadT >= closestDist) continue;

    if (dItem.cells.length > 1) {
      for (const cell of dItem.cells) {
        if (cell.breached) continue;
        const cellT = rayIntersectsAabb(origin, dir, getCellWorldBounds(dItem, cell), maxDist);
        if (cellT !== null && cellT < closestDist) {
          closestDist = cellT;
          hitType = 'destructible';
          destructibleId = dItem.id;
          cellIndex = cell.index;
        }
      }
    } else {
      const hitPt: Vec3 = {
        x: origin.x + dir.x * broadT,
        y: origin.y + dir.y * broadT,
        z: origin.z + dir.z * broadT,
      };
      const cell = mapHitPointToCell(dItem, hitPt);
      if (cell && !cell.breached) {
        closestDist = broadT;
        hitType = 'destructible';
        destructibleId = dItem.id;
        cellIndex = cell.index;
      }
    }
  }

  if (!hitType) return null;
  return { distance: closestDist, hitType, destructibleId, cellIndex };
}
