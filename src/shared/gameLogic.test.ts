import test from 'node:test';
import assert from 'node:assert/strict';
import { computeWeaponStats, DEFAULT_LOADOUT, sanitizeLoadout } from './weapons.ts';
import { detectPlatformFromProbe } from './platform.ts';
import {
  applyDamageToModularCell,
  getCellWorldBounds,
  isColumnWalkableBreach,
} from './destructibles.ts';
import {
  ARENA_HALF_SIZE,
  CAR_SPAWNS,
  createInitialDestructibles,
  createInitialPickups,
  groundHeightAt,
  HOUSES,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  PLAYER_VISUAL_SCALE,
  raycastArenaWorld,
  resolveHorizontalCollision,
  SPAWN_POINTS,
  STATIC_OBSTACLES,
  YARD_TREES,
} from './mapData.ts';
import { AntiCheatEngine } from './antiCheat.ts';
import { Matchmaker } from './matchmaking.ts';
import http from 'node:http';
import { WebSocket } from 'ws';
import { WeaponService } from '../server/WeaponService.ts';
import { GameServer } from '../server/GameServer.ts';

test('weapon stats scale properly across chassis and attachments including recoil and handling', () => {
  const base = computeWeaponStats(DEFAULT_LOADOUT);
  const breacherLmg = computeWeaponStats({
    chassis: 'rail_lmg',
    barrel: 'breacher',
    optic: 'acog',
    magazine: 'extended_mag',
    underbarrel: 'vertical_grip',
    finishColor: '#d9532f',
  });
  const agileCarbine = computeWeaponStats({
    chassis: 'carbine',
    barrel: 'suppressor',
    optic: 'iron',
    magazine: 'standard_mag',
    underbarrel: 'laser_sight',
    finishColor: '#2a303c',
  });

  assert.ok(breacherLmg.magSize > base.magSize, 'Extended LMG mag should exceed carbine mag');
  assert.ok(
    breacherLmg.destructionMultiplier > base.destructionMultiplier,
    'Breacher LMG should deal higher structural destruction damage'
  );
  assert.equal(breacherLmg.adsFov, 40);
  assert.ok(
    agileCarbine.handlingScore > breacherLmg.handlingScore,
    'Agile carbine should have higher handling score than heavy extended LMG'
  );
  assert.ok(
    agileCarbine.adsTimeSec < breacherLmg.adsTimeSec,
    'Combat irons + laser sight carbine should ADS faster than ACOG extended LMG'
  );
  assert.ok(
    agileCarbine.recoilScore > 0 && breacherLmg.recoilHorizontal > 0,
    'Recoil score and horizontal recoil should be populated'
  );

  const sanitized = sanitizeLoadout({ chassis: 'invalid_gun' as never });
  assert.equal(sanitized.chassis, DEFAULT_LOADOUT.chassis);
});

test('WeaponService persists per-player loadouts and recalculates authoritative ballistic stats', () => {
  const ws = new WeaponService();
  const catalog = ws.getCatalog();
  assert.equal(catalog.chassis.length, 3);
  assert.ok(catalog.barrels.length >= 4);

  const initial = ws.getPlayerLoadout('player-42');
  assert.equal(initial.playerId, 'player-42');
  assert.equal(initial.loadout.chassis, DEFAULT_LOADOUT.chassis);

  const updated = ws.savePlayerLoadout('player-42', {
    chassis: 'dmr',
    barrel: 'heavy_rifled',
    optic: 'thermal',
    magazine: 'ap_rounds',
    underbarrel: 'none',
  });
  assert.equal(updated.loadout.chassis, 'dmr');
  assert.equal(updated.stats.isThermal, true);
  assert.ok(updated.stats.damage > initial.stats.damage, 'AP DMR should exceed carbine damage');

  const fetched = ws.getPlayerLoadout('player-42');
  assert.equal(fetched.loadout.magazine, 'ap_rounds');
  assert.equal(fetched.stats.damage, updated.stats.damage);
});

test('house walls are indestructible static cover while outdoor tactical cover deforms and breaches', () => {
  const destructibles = createInitialDestructibles();
  // Ensure NO house walls are destructible
  assert.ok(
    !destructibles.some((d) => d.kind === 'house_wall'),
    'House walls must NOT be destructible by bullets'
  );

  // Shooting a house exterior wall hits static geometry
  const firstHouse = HOUSES[0];
  const wallTargetX = firstHouse.x - firstHouse.width * 0.5 + 1.2;
  const wallTargetZ = firstHouse.z - firstHouse.depth * 0.5;
  const houseRay = raycastArenaWorld(
    { x: wallTargetX, y: 1.4, z: wallTargetZ - 6 },
    { x: 0, y: 0, z: 1 },
    12,
    destructibles
  );
  assert.equal(houseRay?.hitType, 'static', 'House wall hit must return static (indestructible)');

  // Outdoor concrete wall deforms & breaches modularly
  const wall = destructibles.find((d) => d.id === 'cover_cross_nw')!;
  assert.equal(wall.cols, 4);
  assert.equal(wall.rows, 2);

  const topCell = wall.cells[5];
  const topBounds = getCellWorldBounds(wall, topCell);
  const midX = (topBounds.minX + topBounds.maxX) * 0.5;
  const topY = (topBounds.minY + topBounds.maxY) * 0.5;

  const hit1 = applyDamageToModularCell(wall, topCell.index, Math.round(topCell.maxHp * 0.35), {
    x: midX,
    y: topY,
    z: wall.z,
  });
  assert.ok(hit1 && hit1.cell.deformLevel >= 1 && !hit1.cell.breached);

  const hit2 = applyDamageToModularCell(wall, topCell.index, topCell.maxHp + 10, {
    x: midX,
    y: topY,
    z: wall.z,
  });
  assert.ok(hit2 && hit2.newlyBreached && hit2.cell.breached && !hit2.structureDestroyed);

  const portRay = raycastArenaWorld(
    { x: midX, y: topY, z: wall.z - 4 },
    { x: 0, y: 0, z: 1 },
    12,
    destructibles
  );
  assert.notEqual(portRay?.destructibleId, wall.id, 'Ray should pass through breached upper firing port');

  const bottomCell = wall.cells[1];
  applyDamageToModularCell(wall, bottomCell.index, bottomCell.maxHp + 10);
  assert.equal(isColumnWalkableBreach(wall, midX, wall.z), true);
  const walkResolved = resolveHorizontalCollision(midX, 0, wall.z, PLAYER_RADIUS, destructibles);
  assert.ok(
    Math.hypot(walkResolved.x - midX, walkResolved.z - wall.z) < 0.05,
    'Operator should walk freely through breached outdoor wall column'
  );
});

test('expanded village map has 16 houses, 6 vehicles, natural yard trees, floor kits, and accurate 2F height checks', () => {
  assert.equal(ARENA_HALF_SIZE, 135);
  assert.equal(HOUSES.length, 16, 'Must have 16 houses across compounds');
  const twoStorey = HOUSES.filter((h) => h.stories === 2);
  const oneStorey = HOUSES.filter((h) => h.stories === 1);
  assert.equal(twoStorey.length, 5, 'Must have 5 two-storey houses');
  assert.equal(oneStorey.length, 11, 'Must have 11 one-storey houses');
  assert.equal(CAR_SPAWNS.length, 6, 'Must have 6 driveable cars on map');

  for (const h of HOUSES) {
    const trees = YARD_TREES.filter((t) => t.houseId === h.id);
    assert.ok(trees.length >= 2, `${h.id} must have yard trees`);
  }

  const pickups = createInitialPickups();
  for (const h of HOUSES) {
    const hKits = pickups.filter((k) => k.houseId === h.id);
    assert.ok(hKits.some((k) => k.kind === 'ammo_kit' && k.floor === 1), `${h.id} missing 1F ammo kit`);
    assert.ok(hKits.some((k) => k.kind === 'health_kit' && k.floor === 1), `${h.id} missing 1F health kit`);
    if (h.stories === 2) {
      assert.ok(hKits.some((k) => k.kind === 'ammo_kit' && k.floor === 2), `${h.id} missing 2F ammo kit`);
      assert.ok(hKits.some((k) => k.kind === 'health_kit' && k.floor === 2), `${h.id} missing 2F health kit`);
    }
  }

  // West Manor (house_2f_nw_core) center is (-18, -20), stair on left, main 2F deck at x = -16
  assert.equal(groundHeightAt(-16, -20, STATIC_OBSTACLES, 0), 0);
  assert.equal(groundHeightAt(-16, -20, STATIC_OBSTACLES, 3.8), 3.8);

  // Compact operator proportions so 3.8m storeys feel > 3x taller than the operator
  assert.ok(PLAYER_VISUAL_SCALE <= 0.7, 'Operator visual scale should stay compact');
  assert.ok(PLAYER_HEIGHT <= 1.25, 'Operator hitbox height should match compact scale');
  assert.ok(HOUSES[0].storyHeight / PLAYER_HEIGHT > 3.0, 'Single storey height must exceed 3x operator height');
});

test('spawn points sit on clear lanes and do not collide into houses or trees', () => {
  const destructibles = createInitialDestructibles();
  for (const sp of SPAWN_POINTS) {
    const resolved = resolveHorizontalCollision(sp.x, sp.y, sp.z, PLAYER_RADIUS, destructibles);
    assert.ok(
      Math.hypot(resolved.x - sp.x, resolved.z - sp.z) < 0.05,
      `Spawn point (${sp.x}, ${sp.z}) overlaps obstacle`
    );
  }
});

test('AntiCheatEngine tolerates bunched WS packets, allows driving speed override, and catches exploits', () => {
  const ac = new AntiCheatEngine();
  ac.registerPlayer('p1', { x: 0, y: 0, z: 0 }, 1000);

  // Bunched packet arriving only 17ms later with normal 50ms sprint distance (0.5m) must NOT rubberband
  const bunched = ac.validateMovement('p1', 'Alpha', { x: 0.5, y: 0, z: 0 }, 1017, 1.0);
  assert.equal(bunched.accepted, true, 'Bunched packet should not cause false SPEED_HACK rubberband');

  // Vehicle driving at ~20 m/s with maxSpeedOverride = 28 must be accepted
  const driving = ac.validateMovement('p1', 'Alpha', { x: 2.5, y: 0, z: 0 }, 1117, 1.0, 28);
  assert.equal(driving.accepted, true, 'Driving vehicle within 28 m/s override should be accepted');

  // Genuine speed hack on foot
  const speedHack = ac.validateMovement('p1', 'Alpha', { x: 14.0, y: 0, z: 0 }, 1217, 1.0);
  assert.equal(speedHack.accepted, false);
  assert.equal(speedHack.violation?.type, 'SPEED_HACK');

  // Extreme teleport
  const teleport = ac.validateMovement('p1', 'Alpha', { x: 45, y: 0, z: 0 }, 1317, 1.0);
  assert.equal(teleport.accepted, false);
  assert.equal(teleport.violation?.type, 'TELEPORT');

  const stats = computeWeaponStats(DEFAULT_LOADOUT);
  const firstShot = ac.validateFire('p1', 'Alpha', stats, 25, 2000);
  assert.equal(firstShot.accepted, true);
  const cheatShot = ac.validateFire('p1', 'Alpha', stats, 25, 2010);
  assert.equal(cheatShot.accepted, false);
  assert.equal(cheatShot.violation?.type, 'RAPID_FIRE');

  const rangeShot = ac.validateFire('p1', 'Alpha', stats, stats.maxRange * 3, 2500);
  assert.equal(rangeShot.accepted, false);
  assert.equal(rangeShot.violation?.type, 'RANGE_IMPLAUSIBLE');
});

test('Matchmaker balances cross-platform squads by MMR and respects crossplay toggle', () => {
  const mm = new Matchmaker();
  const t0 = 10_000;
  mm.enqueue({
    playerId: 'pc1',
    callsign: 'Viper',
    mmr: 1500,
    region: 'na-west',
    mode: 'tdm',
    platform: 'pc',
    crossplayEnabled: true,
    enqueuedAt: t0,
  });
  mm.enqueue({
    playerId: 'con1',
    callsign: 'Titan',
    mmr: 1480,
    region: 'na-west',
    mode: 'tdm',
    platform: 'console',
    crossplayEnabled: true,
    enqueuedAt: t0,
  });
  mm.enqueue({
    playerId: 'mob1',
    callsign: 'Nomad',
    mmr: 1420,
    region: 'na-west',
    mode: 'tdm',
    platform: 'mobile',
    crossplayEnabled: true,
    enqueuedAt: t0,
  });
  mm.enqueue({
    playerId: 'pc2',
    callsign: 'Echo',
    mmr: 1460,
    region: 'na-west',
    mode: 'tdm',
    platform: 'pc',
    crossplayEnabled: false,
    enqueuedAt: t0,
  });

  const compatWithPc2 = mm.findCompatibleTickets(
    {
      playerId: 'pc2',
      callsign: 'Echo',
      mmr: 1460,
      region: 'na-west',
      mode: 'tdm',
      platform: 'pc',
      crossplayEnabled: false,
      enqueuedAt: t0,
    },
    t0 + 500
  );
  assert.ok(!compatWithPc2.some((c) => c.platform === 'mobile'), 'Crossplay opt-out must exclude mobile');

  const match = mm.popBalancedMatch(t0 + 2000, 4, 1.0);
  assert.ok(match !== null);
  assert.ok(match!.cobalt.length >= 1 && match!.ember.length >= 1);
  assert.ok(Math.abs(match!.avgMmrCobalt - match!.avgMmrEmber) <= 100);
});

test('GameServer cleans up previous room on Play Again quick_deploy and ignores stale pre-vehicle state packets', async () => {
  const server = http.createServer();
  const gameServer = new GameServer(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws`);

  const inbox: Array<Record<string, unknown>> = [];
  try {
    ws.on('message', (raw) => {
      inbox.push(JSON.parse(raw.toString()) as Record<string, unknown>);
    });
    await new Promise<void>((resolve) => {
      if (ws.readyState === WebSocket.OPEN) resolve();
      else ws.on('open', () => resolve());
    });

    const waitForMsg = (
      predicate: (m: Record<string, unknown>) => boolean,
      label = 'WS message',
      timeoutMs = 4000
    ) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const start = Date.now();
        const poll = () => {
          const idx = inbox.findIndex(predicate);
          if (idx >= 0) {
            const [found] = inbox.splice(idx, 1);
            resolve(found);
            return;
          }
          if (Date.now() - start > timeoutMs) {
            reject(new Error(`Timed out waiting for ${label}`));
            return;
          }
          setTimeout(poll, 15);
        };
        poll();
      });

    await waitForMsg((m) => m.type === 'session:welcome', 'session:welcome');

    // 1. Deploy to match #1
    ws.send(JSON.stringify({ type: 'match:quick_deploy', mode: 'tdm', region: 'na-west' }));
    const ready1 = await waitForMsg((m) => m.type === 'match:ready');
    const match1 = String(ready1.matchId);

    // Eject & glide legally toward car_5 (-44, 0, -56) within airborne anti-cheat speed bounds
    ws.send(JSON.stringify({ type: 'player:eject' }));
    const dropped = await waitForMsg((m) => m.type === 'player:drop_phase');
    let curX = Number(dropped.x);
    let curY = Number(dropped.y);
    let curZ = Number(dropped.z);
    const targetX = -44;
    const targetZ = -54;
    const totalHoriz = Math.hypot(targetX - curX, targetZ - curZ);
    const steps = Math.max(1, Math.ceil(totalHoriz / 2.3));
    for (let i = 1; i <= steps; i++) {
      await new Promise((r) => setTimeout(r, 95));
      const t = i / steps;
      const nx = curX + (targetX - curX) * (1 / (steps - i + 1));
      const nz = curZ + (targetZ - curZ) * (1 / (steps - i + 1));
      const ny = Math.max(0, Number(dropped.y) * (1 - t));
      curX = nx;
      curY = ny;
      curZ = nz;
      ws.send(
        JSON.stringify({
          type: 'player:state',
          x: curX,
          y: curY,
          z: curZ,
          yaw: 0,
          pitch: 0,
          crouching: false,
          ads: false,
          dropPhase: i === steps ? 'landed' : 'freefall',
          vehicleId: null,
        })
      );
    }

    // Enter vehicle car_5
    ws.send(JSON.stringify({ type: 'vehicle:enter' }));
    const entered = await waitForMsg((m) => m.type === 'vehicle:entered');
    assert.equal(entered.vehicleId, 'car_5');

    // Send a stale pre-transition packet (vehicleId: null at foot position 2m away)
    inbox.length = 0;
    ws.send(
      JSON.stringify({
        type: 'player:state',
        x: -44,
        y: 0,
        z: -53.5,
        yaw: 0,
        pitch: 0,
        crouching: false,
        ads: false,
        dropPhase: 'landed',
        vehicleId: null,
      })
    );
    await new Promise((r) => setTimeout(r, 120));
    assert.ok(
      !inbox.some((m) => m.type === 'anticheat:correction'),
      'Stale pre-vehicle packet must NOT trigger anticheat:correction'
    );

    // 2. Play Again directly (match:quick_deploy without match:leave)
    ws.send(JSON.stringify({ type: 'match:quick_deploy', mode: 'tdm', region: 'na-west' }));
    const ready2 = await waitForMsg((m) => m.type === 'match:ready', 'ready2');
    const match2 = String(ready2.matchId);
    inbox.length = 0;
    assert.notEqual(match2, match1, 'Replay must allocate a fresh match room');
    assert.equal(gameServer.getStats().activeMatches, 1, 'Previous room must be cleaned up on Play Again');

    await new Promise((r) => setTimeout(r, 240));
    const stateStreams = inbox
      .filter((m) => m.type === 'match:state')
      .map((m) => (m.snapshot as { matchId: string }).matchId);
    assert.ok(stateStreams.length >= 2, 'Should receive active state snapshots for replay room');
    assert.ok(
      stateStreams.every((id) => id === match2),
      'Replay must never receive interleaved match:state packets from the previous room'
    );
  } finally {
    ws.close();
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    gameServer.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('detectPlatformFromProbe identifies mobile browsers across landscape, desktop-site mode, and iPadOS without false positives on PC', () => {
  // Android Chrome portrait/landscape
  const android = detectPlatformFromProbe({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36',
    platform: 'Linux armv81',
    maxTouchPoints: 5,
    hasTouchEvent: true,
    userAgentDataMobile: true,
    coarsePointer: true,
    anyCoarsePointer: true,
    hoverNone: true,
    innerWidth: 844,
    innerHeight: 390,
  });
  assert.deepEqual(android, { isMobile: true, platform: 'mobile', inputMode: 'touch' });

  // Android Chrome with "Desktop site" checked (Linux x86_64 UA + wide 980px+ layout + coarse/hover:none)
  const androidDesktopSite = detectPlatformFromProbe({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
    platform: 'Linux x86_64',
    maxTouchPoints: 5,
    hasTouchEvent: true,
    userAgentDataMobile: false,
    coarsePointer: true,
    anyCoarsePointer: true,
    hoverNone: true,
    innerWidth: 1280,
    innerHeight: 900,
  });
  assert.deepEqual(androidDesktopSite, { isMobile: true, platform: 'mobile', inputMode: 'touch' });

  // iPadOS Desktop UA
  const ipad = detectPlatformFromProbe({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    hasTouchEvent: true,
    userAgentDataMobile: false,
    coarsePointer: true,
    anyCoarsePointer: true,
    hoverNone: true,
    innerWidth: 1366,
    innerHeight: 1024,
  });
  assert.deepEqual(ipad, { isMobile: true, platform: 'mobile', inputMode: 'touch' });

  // Standard Desktop PC
  const desktop = detectPlatformFromProbe({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36',
    platform: 'Win32',
    maxTouchPoints: 0,
    hasTouchEvent: false,
    userAgentDataMobile: false,
    coarsePointer: false,
    anyCoarsePointer: false,
    hoverNone: false,
    innerWidth: 1440,
    innerHeight: 900,
  });
  assert.deepEqual(desktop, { isMobile: false, platform: 'pc', inputMode: 'keyboard-mouse' });
});

