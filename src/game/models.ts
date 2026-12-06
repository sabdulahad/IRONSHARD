import * as THREE from 'three';
import { getCellWorldBounds } from '../shared/destructibles.ts';
import {
  ARENA_HALF_SIZE,
  HOUSES,
  PLAYER_VISUAL_SCALE,
  ROAD_SEGMENTS,
  YARD_TREES,
} from '../shared/mapData.ts';
import type {
  DestructibleStructure,
  HouseSpec,
  PickupKind,
  StaticObstacle,
  TeamId,
  TreeSpec,
  WeaponLoadout,
} from '../shared/types.ts';
import { sanitizeLoadout } from '../shared/weapons.ts';
import type { ProceduralTextureSet } from './textures.ts';

export function buildWeaponGroup(rawLoadout: WeaponLoadout): THREE.Group {
  const loadout = sanitizeLoadout(rawLoadout);
  const group = new THREE.Group();

  const receiverMat = new THREE.MeshStandardMaterial({
    color: loadout.finishColor,
    roughness: 0.42,
    metalness: 0.65,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e242e,
    roughness: 0.28,
    metalness: 0.88,
  });
  const polymerMat = new THREE.MeshStandardMaterial({
    color: 0x12151b,
    roughness: 0.82,
    metalness: 0.08,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: loadout.chassis === 'rail_lmg' ? 0xf59e0b : loadout.chassis === 'dmr' ? 0x38bdf8 : 0x60a5fa,
    emissive: loadout.chassis === 'rail_lmg' ? 0xf59e0b : loadout.chassis === 'dmr' ? 0x38bdf8 : 0x2563eb,
    emissiveIntensity: 1.4,
    roughness: 0.2,
    metalness: 0.3,
  });

  // 1. Primary Receiver Silhouette (extruded beveled profile)
  const shape = new THREE.Shape();
  const bodyLen = loadout.chassis === 'dmr' ? 0.46 : loadout.chassis === 'rail_lmg' ? 0.44 : 0.38;
  const bodyH = loadout.chassis === 'rail_lmg' ? 0.12 : 0.095;
  shape.moveTo(-bodyLen * 0.5, -bodyH * 0.5);
  shape.lineTo(bodyLen * 0.5, -bodyH * 0.5);
  shape.lineTo(bodyLen * 0.5, bodyH * 0.5);
  shape.lineTo(-bodyLen * 0.45, bodyH * 0.5);
  shape.closePath();

  const receiverGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.068,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  receiverGeo.center();
  receiverGeo.rotateY(Math.PI * 0.5);
  const receiver = new THREE.Mesh(receiverGeo, receiverMat);
  group.add(receiver);

  // 2. Top Picatinny Rail
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.018, bodyLen * 0.92), gunmetalMat);
  rail.position.set(0, bodyH * 0.5 + 0.014, 0);
  group.add(rail);

  // 3. Handguard Shroud
  const shroudLen = loadout.chassis === 'dmr' ? 0.34 : 0.26;
  const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.072, shroudLen), receiverMat);
  shroud.position.set(0, 0.004, -bodyLen * 0.5 - shroudLen * 0.46);
  group.add(shroud);

  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.012, shroudLen * 0.72), accentMat);
  strip.position.set(0, 0.015, -bodyLen * 0.5 - shroudLen * 0.48);
  group.add(strip);

  // 4. Barrel + Muzzle Attachment
  const barrelLen = loadout.chassis === 'dmr' ? 0.38 : loadout.chassis === 'rail_lmg' ? 0.32 : 0.24;
  const barrelZ = -bodyLen * 0.5 - shroudLen * 0.85 - barrelLen * 0.5;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, barrelLen, 12), gunmetalMat);
  barrel.rotation.x = Math.PI * 0.5;
  barrel.position.set(0, 0.012, barrelZ);
  group.add(barrel);

  const muzzleZ = barrelZ - barrelLen * 0.5;
  if (loadout.barrel === 'suppressor') {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.19, 14), polymerMat);
    can.rotation.x = Math.PI * 0.5;
    can.position.set(0, 0.012, muzzleZ - 0.06);
    group.add(can);
  } else if (loadout.barrel === 'breacher') {
    const brake = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.056, 0.095), gunmetalMat);
    brake.position.set(0, 0.012, muzzleZ - 0.03);
    group.add(brake);
  } else if (loadout.barrel === 'heavy_rifled') {
    const comp = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 0.09, 10), gunmetalMat);
    comp.rotation.x = Math.PI * 0.5;
    comp.position.set(0, 0.012, muzzleZ - 0.02);
    group.add(comp);
  }

  // 5. Pistol Grip & Buttstock
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.13, 0.052), polymerMat);
  grip.position.set(0, -0.09, bodyLen * 0.24);
  grip.rotation.x = -0.28;
  group.add(grip);

  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.105, 0.24), polymerMat);
  stock.position.set(0, -0.015, bodyLen * 0.5 + 0.11);
  group.add(stock);

  // 6. Magazine Variant
  if (loadout.magazine === 'extended_mag') {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.065, 16), polymerMat);
    drum.rotation.x = Math.PI * 0.5;
    drum.position.set(0, -0.105, -0.04);
    group.add(drum);
  } else {
    const magMat =
      loadout.magazine === 'ap_rounds'
        ? new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: 0.35, metalness: 0.78 })
        : polymerMat;
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.16, 0.066), magMat);
    mag.position.set(0, -0.11, -0.05);
    mag.rotation.x = 0.16;
    group.add(mag);
    if (loadout.magazine === 'ap_rounds') {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.02, 0.069), accentMat);
      band.position.set(0, -0.14, -0.055);
      band.rotation.x = 0.16;
      group.add(band);
    }
  }

  // 7. Optic Variant
  const opticY = bodyH * 0.5 + 0.048;
  if (loadout.optic === 'holo') {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.054, 0.078), gunmetalMat);
    frame.position.set(0, opticY, 0.03);
    group.add(frame);
    const lens = new THREE.Mesh(
      new THREE.PlaneGeometry(0.038, 0.032),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
    );
    lens.position.set(0, opticY + 0.004, 0.03);
    group.add(lens);
  } else if (loadout.optic === 'acog' || loadout.optic === 'thermal') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.025, 0.17, 14), gunmetalMat);
    tube.rotation.x = Math.PI * 0.5;
    tube.position.set(0, opticY + 0.006, 0.02);
    group.add(tube);
    const glass = new THREE.Mesh(
      new THREE.CircleGeometry(0.021, 14),
      new THREE.MeshStandardMaterial({
        color: loadout.optic === 'thermal' ? 0xf59e0b : 0x38bdf8,
        emissive: loadout.optic === 'thermal' ? 0xf59e0b : 0x0284c7,
        emissiveIntensity: 0.85,
        roughness: 0.1,
        metalness: 0.2,
      })
    );
    glass.position.set(0, opticY + 0.006, -0.066);
    glass.rotation.y = Math.PI;
    group.add(glass);
  } else {
    const frontPost = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, 0.018), gunmetalMat);
    frontPost.position.set(0, opticY - 0.006, -bodyLen * 0.5 - shroudLen * 0.78);
    group.add(frontPost);
  }

  // 8. Underbarrel Attachment
  if (loadout.underbarrel === 'vertical_grip') {
    const fg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.016, 0.11, 10), polymerMat);
    fg.position.set(0, -0.075, -bodyLen * 0.5 - 0.1);
    fg.rotation.x = 0.15;
    group.add(fg);
  } else if (loadout.underbarrel === 'laser_sight') {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.03, 0.085), gunmetalMat);
    pod.position.set(0.038, 0.0, -bodyLen * 0.5 - 0.14);
    group.add(pod);
    const emitter = new THREE.Mesh(
      new THREE.SphereGeometry(0.008, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x22c55e })
    );
    emitter.position.set(0.038, 0.0, -bodyLen * 0.5 - 0.185);
    group.add(emitter);
  }

  return group;
}

export interface OperatorRig {
  root: THREE.Group;
  pelvisPivot: THREE.Group;
  torsoPivot: THREE.Group;
  head: THREE.Group;
  leftHipPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  leftAnklePivot: THREE.Group;
  rightHipPivot: THREE.Group;
  rightKneePivot: THREE.Group;
  rightAnklePivot: THREE.Group;
  leftShoulderPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightShoulderPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  visorMat: THREE.MeshStandardMaterial;
  armorMat: THREE.MeshStandardMaterial;
  weaponMount: THREE.Group;
  telegraphBeam: THREE.Mesh;
  parachute: THREE.Group;
}

export function buildParachuteGroup(team: TeamId): THREE.Group {
  const group = new THREE.Group();
  const fabricHex = team === 'cobalt' ? 0x2c5282 : 0x9b2c2c;
  const trimHex = team === 'cobalt' ? 0x63b3ed : 0xf6ad55;

  const canopyMat = new THREE.MeshStandardMaterial({
    color: fabricHex,
    roughness: 0.78,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: trimHex,
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  const cordMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });

  // Domed tactical parachute canopy
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(1.55, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.48),
    canopyMat
  );
  canopy.position.y = 2.75;
  canopy.scale.set(1.18, 0.68, 0.92);
  canopy.castShadow = true;
  group.add(canopy);

  const centerStripe = new THREE.Mesh(
    new THREE.SphereGeometry(1.57, 12, 8, -0.35, 0.7, 0, Math.PI * 0.48),
    trimMat
  );
  centerStripe.position.y = 2.75;
  centerStripe.scale.set(1.18, 0.68, 0.92);
  group.add(centerStripe);

  // 4 suspension riser lines anchored cleanly from canopy rim to operator shoulder harness
  const upAxis = new THREE.Vector3(0, 1, 0);
  const corners: Array<[[number, number, number], [number, number, number]]> = [
    [[-1.12, 2.48, -0.62], [-0.19, 1.34, -0.06]],
    [[1.12, 2.48, -0.62], [0.19, 1.34, -0.06]],
    [[-1.12, 2.48, 0.62], [-0.19, 1.34, 0.06]],
    [[1.12, 2.48, 0.62], [0.19, 1.34, 0.06]],
  ];
  for (const [startArr, endArr] of corners) {
    const start = new THREE.Vector3(...startArr);
    const end = new THREE.Vector3(...endArr);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, len, 6), cordMat);
    cord.position.copy(start).lerp(end, 0.5);
    cord.quaternion.setFromUnitVectors(upAxis, dir.normalize());
    group.add(cord);
  }

  group.visible = false;
  return group;
}

export function buildOperatorGroup(
  team: TeamId,
  loadout: WeaponLoadout,
  contactShadowTex: THREE.Texture
): OperatorRig {
  const root = new THREE.Group();
  root.scale.setScalar(PLAYER_VISUAL_SCALE);

  const teamHex = team === 'cobalt' ? 0x2b5f9e : 0xa3323b;
  const visorHex = team === 'cobalt' ? 0x38bdf8 : 0xfb7185;

  const armorMat = new THREE.MeshStandardMaterial({
    color: team === 'cobalt' ? 0x334456 : 0x4f3534,
    roughness: 0.64,
    metalness: 0.22,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: teamHex,
    roughness: 0.48,
    metalness: 0.34,
  });
  const underSuitMat = new THREE.MeshStandardMaterial({
    color: 0x242830,
    roughness: 0.82,
    metalness: 0.08,
  });
  const gearMat = new THREE.MeshStandardMaterial({
    color: 0x191c22,
    roughness: 0.78,
    metalness: 0.16,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: visorHex,
    emissive: visorHex,
    emissiveIntensity: 1.05,
    roughness: 0.18,
    metalness: 0.38,
  });

  // 1. Contact shadow disc grounded at y = 0.018
  const shadowPlane = new THREE.Mesh(
    new THREE.CircleGeometry(0.56, 16),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    })
  );
  shadowPlane.rotation.x = -Math.PI * 0.5;
  shadowPlane.position.y = 0.018;
  root.add(shadowPlane);

  // 2. Pelvis & Articulated Lower Body (feet rest cleanly at y = 0)
  const pelvisPivot = new THREE.Group();
  pelvisPivot.position.set(0, 0.88, 0);
  root.add(pelvisPivot);

  const pelvisMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.145, 0.132, 0.15, 16),
    underSuitMat
  );
  pelvisMesh.scale.set(1.06, 1, 0.78);
  pelvisMesh.position.y = 0.01;
  pelvisMesh.castShadow = true;
  pelvisPivot.add(pelvisMesh);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.152, 0.152, 0.055, 16), gearMat);
  belt.scale.set(1.06, 1, 0.8);
  belt.position.y = 0.065;
  pelvisPivot.add(belt);

  const buildLeg = (side: -1 | 1) => {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(side * 0.105, -0.02, 0);
    pelvisPivot.add(hipPivot);

    const hipJoint = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), underSuitMat);
    hipPivot.add(hipJoint);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.28, 6, 12), underSuitMat);
    thigh.scale.set(0.96, 1, 1.04);
    thigh.position.y = -0.205;
    thigh.castShadow = true;
    hipPivot.add(thigh);

    const thighStrap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.069, 0.066, 0.055, 12),
      gearMat
    );
    thighStrap.position.y = -0.2;
    hipPivot.add(thighStrap);

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.41, 0);
    hipPivot.add(kneePivot);

    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 10), underSuitMat);
    kneePivot.add(kneeJoint);

    const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.054, 12, 8), gearMat);
    kneePad.scale.set(0.95, 1.1, 0.65);
    kneePad.position.set(0, 0.005, -0.036);
    kneePivot.add(kneePad);

    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.25, 6, 12), underSuitMat);
    calf.position.y = -0.185;
    calf.castShadow = true;
    kneePivot.add(calf);

    const anklePivot = new THREE.Group();
    anklePivot.position.set(0, -0.37, 0);
    kneePivot.add(anklePivot);

    const ankleJoint = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 8), gearMat);
    anklePivot.add(ankleJoint);

    const bootBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.11, 6, 10), gearMat);
    bootBody.rotation.x = Math.PI * 0.5;
    bootBody.scale.set(0.96, 1, 0.84);
    bootBody.position.set(0, -0.04, -0.045);
    bootBody.castShadow = true;
    anklePivot.add(bootBody);

    return { hipPivot, kneePivot, anklePivot };
  };

  const leftLegJoints = buildLeg(-1);
  const rightLegJoints = buildLeg(1);

  // 3. Sculpted Torso, Chest Armor, Pack & Neck/Head
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.08, 0);
  pelvisPivot.add(torsoPivot);

  const ribcage = new THREE.Mesh(
    new THREE.CylinderGeometry(0.182, 0.136, 0.42, 16),
    underSuitMat
  );
  ribcage.scale.set(1.06, 1, 0.72);
  ribcage.position.y = 0.21;
  ribcage.castShadow = true;
  torsoPivot.add(ribcage);

  // Contoured ballistic chest carrier & shoulder trapezius bridge
  const chestPlate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.192, 0.158, 0.28, 16),
    armorMat
  );
  chestPlate.scale.set(1.02, 1, 0.78);
  chestPlate.position.set(0, 0.25, -0.008);
  chestPlate.castShadow = true;
  torsoPivot.add(chestPlate);

  const chestBadge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.194, 0.184, 0.075, 16, 1, true, Math.PI * 0.72, Math.PI * 0.56),
    trimMat
  );
  chestBadge.scale.set(1.02, 1, 0.78);
  chestBadge.position.set(0, 0.31, -0.009);
  torsoPivot.add(chestBadge);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.13, 0.075, 14), armorMat);
  collar.scale.set(1.15, 1, 0.9);
  collar.position.set(0, 0.425, 0);
  torsoPivot.add(collar);

  // Smooth rounded field backpack + comm whip antenna
  const pack = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.17, 6, 12), gearMat);
  pack.scale.set(1.18, 1, 0.62);
  pack.position.set(0, 0.24, 0.155);
  pack.castShadow = true;
  torsoPivot.add(pack);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.012, 0.34, 6), trimMat);
  antenna.position.set(0.095, 0.49, 0.165);
  torsoPivot.add(antenna);

  // Neck + Smooth Helmeted Head + Wrap-around Tactical Visor
  const head = new THREE.Group();
  head.position.set(0, 0.46, -0.008);
  torsoPivot.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.11, 12), underSuitMat);
  neck.position.y = 0.035;
  head.add(neck);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.112, 16, 12), gearMat);
  cranium.scale.set(0.92, 1.06, 1.0);
  cranium.position.set(0, 0.155, -0.005);
  cranium.castShadow = true;
  head.add(cranium);

  const helmetShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.125, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6),
    armorMat
  );
  helmetShell.scale.set(0.96, 1.02, 1.04);
  helmetShell.position.set(0, 0.168, 0.002);
  helmetShell.castShadow = true;
  head.add(helmetShell);

  // Curved visor wrapping cleanly across -Z face
  const visor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.118, 0.116, 0.052, 16, 1, true, Math.PI * 0.68, Math.PI * 0.64),
    visorMat
  );
  visor.scale.set(0.96, 1, 1.03);
  visor.position.set(0, 0.162, -0.005);
  head.add(visor);

  for (const side of [-1, 1] as const) {
    const earCup = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8), trimMat);
    earCup.scale.set(0.55, 1.1, 1.0);
    earCup.position.set(side * 0.112, 0.152, 0.005);
    head.add(earCup);
  }

  // 4. Articulated Shoulders, Elbows, Forearms & Gloved Hands
  const buildArm = (side: -1 | 1) => {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(side * 0.215, 0.385, 0);
    torsoPivot.add(shoulderPivot);

    const shoulderJoint = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), underSuitMat);
    shoulderPivot.add(shoulderJoint);

    const shoulderPad = new THREE.Mesh(
      new THREE.SphereGeometry(0.072, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
      trimMat
    );
    shoulderPad.rotation.z = -side * 0.45;
    shoulderPad.position.set(side * 0.012, 0.012, 0);
    shoulderPivot.add(shoulderPad);

    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.18, 6, 10), underSuitMat);
    upperArm.position.y = -0.14;
    upperArm.castShadow = true;
    shoulderPivot.add(upperArm);

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, -0.28, 0);
    shoulderPivot.add(elbowPivot);

    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), gearMat);
    elbowPivot.add(elbowJoint);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.039, 0.165, 6, 10), armorMat);
    forearm.position.y = -0.125;
    forearm.castShadow = true;
    elbowPivot.add(forearm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), gearMat);
    hand.scale.set(0.85, 1.15, 0.95);
    hand.position.y = -0.245;
    elbowPivot.add(hand);

    return { shoulderPivot, elbowPivot };
  };

  const leftArmJoints = buildArm(-1);
  const rightArmJoints = buildArm(1);

  // 5. Weapon Mount + Telegraph Sight Beam (attached to torso so stance/aim aligns seamlessly)
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.16, 0.23, -0.22);
  const weapon = buildWeaponGroup(loadout);
  weapon.scale.setScalar(1.12);
  weaponMount.add(weapon);
  torsoPivot.add(weaponMount);

  const beamGeo = new THREE.CylinderGeometry(0.014, 0.014, 48, 6);
  beamGeo.rotateX(Math.PI * 0.5);
  beamGeo.translate(0, 0, -24);
  const telegraphBeam = new THREE.Mesh(
    beamGeo,
    new THREE.MeshBasicMaterial({ color: 0xff2a4b, transparent: true, opacity: 0.7 })
  );
  telegraphBeam.position.set(0, 0.04, -0.25);
  telegraphBeam.visible = false;
  weaponMount.add(telegraphBeam);

  // 6. Deployable Parachute above operator
  const parachute = buildParachuteGroup(team);
  root.add(parachute);

  return {
    root,
    pelvisPivot,
    torsoPivot,
    head,
    leftHipPivot: leftLegJoints.hipPivot,
    leftKneePivot: leftLegJoints.kneePivot,
    leftAnklePivot: leftLegJoints.anklePivot,
    rightHipPivot: rightLegJoints.hipPivot,
    rightKneePivot: rightLegJoints.kneePivot,
    rightAnklePivot: rightLegJoints.anklePivot,
    leftShoulderPivot: leftArmJoints.shoulderPivot,
    leftElbowPivot: leftArmJoints.elbowPivot,
    rightShoulderPivot: rightArmJoints.shoulderPivot,
    rightElbowPivot: rightArmJoints.elbowPivot,
    visorMat,
    armorMat,
    weaponMount,
    telegraphBeam,
    parachute,
  };
}

export interface VehicleRig {
  root: THREE.Group;
  wheels: THREE.Mesh[];
  contactShadow: THREE.Mesh;
}

export function buildVehicleGroup(colorHex: number, contactShadowTex: THREE.Texture): VehicleRig {
  const root = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.44,
    metalness: 0.38,
  });
  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x1c2026,
    roughness: 0.78,
    metalness: 0.25,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1a2836,
    roughness: 0.14,
    metalness: 0.75,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x15171a,
    roughness: 0.9,
    metalness: 0.05,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.35,
    metalness: 0.8,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfde68a,
    emissiveIntensity: 1.5,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.2,
  });

  // Ground contact shadow
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 5.1),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
  );
  contactShadow.rotation.x = -Math.PI * 0.5;
  contactShadow.position.y = 0.025;
  root.add(contactShadow);

  // Lower chassis frame + bumpers (-Z is forward!)
  const underbody = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.32, 4.15), chassisMat);
  underbody.position.set(0, 0.42, 0);
  underbody.castShadow = true;
  root.add(underbody);

  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.26, 0.24), chassisMat);
  frontBumper.position.set(0, 0.44, -2.08);
  root.add(frontBumper);

  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.26, 0.22), chassisMat);
  rearBumper.position.set(0, 0.44, 2.08);
  root.add(rearBumper);

  // Main SUV body tub
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.62, 4.05), bodyMat);
  lowerBody.position.set(0, 0.78, 0);
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  root.add(lowerBody);

  // Sloped hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.16, 1.32), bodyMat);
  hood.position.set(0, 1.1, -1.32);
  hood.rotation.x = 0.08;
  root.add(hood);

  // Cabin + roof
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.68, 2.28), bodyMat);
  cabin.position.set(0, 1.4, 0.38);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  root.add(cabin);

  // Slanted windshield & rear glass
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.54, 0.08), glassMat);
  windshield.position.set(0, 1.38, -0.76);
  windshield.rotation.x = -0.34;
  root.add(windshield);

  const sideWindows = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.46, 1.92), glassMat);
  sideWindows.position.set(0, 1.42, 0.4);
  root.add(sideWindows);

  // Roof rack bars
  for (const rz of [-0.45, 0.35, 1.15]) {
    const rack = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.08), chassisMat);
    rack.position.set(0, 1.77, rz);
    root.add(rack);
  }

  // Front grille & headlights (-Z front)
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.28, 0.08), chassisMat);
  grille.position.set(0, 0.8, -2.03);
  root.add(grille);

  for (const sx of [-0.74, 0.74]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), headlightMat);
    hl.position.set(sx, 0.84, -2.03);
    root.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.08), taillightMat);
    tl.position.set(sx, 0.86, 2.03);
    root.add(tl);
  }

  // Rear spare tire mounted on tailgate
  const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14), tireMat);
  spare.rotation.x = Math.PI * 0.5;
  spare.position.set(0, 0.96, 2.12);
  root.add(spare);

  // 4 Wheels
  const wheels: THREE.Mesh[] = [];
  const tireGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.28, 16);
  tireGeo.rotateZ(Math.PI * 0.5);
  const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.3, 10);
  rimGeo.rotateZ(Math.PI * 0.5);

  const wheelPos: Array<[number, number, number]> = [
    [-0.98, 0.4, -1.32],
    [0.98, 0.4, -1.32],
    [-0.98, 0.4, 1.32],
    [0.98, 0.4, 1.32],
  ];
  for (const [wx, wy, wz] of wheelPos) {
    const wheel = new THREE.Mesh(tireGeo, tireMat);
    wheel.position.set(wx, wy, wz);
    wheel.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    wheel.add(rim);
    root.add(wheel);
    wheels.push(wheel);
  }

  return { root, wheels, contactShadow };
}

export interface PlaneRig {
  root: THREE.Group;
  propellers: THREE.Group[];
}

export function buildDropPlaneGroup(): PlaneRig {
  const root = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x4b5563,
    roughness: 0.52,
    metalness: 0.48,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.42,
    metalness: 0.68,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.12,
    metalness: 0.85,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.45,
    metalness: 0.2,
  });

  // Main cargo fuselage (-Z is nose forward)
  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.65, 14.5, 12), hullMat);
  fuselage.rotation.x = Math.PI * 0.5;
  root.add(fuselage);

  // Nose cone & cockpit glass
  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.55, 3.4, 12), hullMat);
  nose.rotation.x = -Math.PI * 0.5;
  nose.position.set(0, -0.15, -8.9);
  root.add(nose);

  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.72, 1.6), glassMat);
  cockpit.position.set(0, 0.75, -7.2);
  cockpit.rotation.x = 0.25;
  root.add(cockpit);

  // High-wing transport span
  const mainWing = new THREE.Mesh(new THREE.BoxGeometry(22.0, 0.34, 3.2), hullMat);
  mainWing.position.set(0, 1.25, -0.6);
  root.add(mainWing);

  const wingStripe = new THREE.Mesh(new THREE.BoxGeometry(22.05, 0.36, 0.45), stripeMat);
  wingStripe.position.set(0, 1.25, -1.5);
  root.add(wingStripe);

  // Tail fin & horizontal stabilizers
  const tailFin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.8, 2.8), hullMat);
  tailFin.position.set(0, 2.8, 6.2);
  tailFin.rotation.x = 0.22;
  root.add(tailFin);

  const tailPlane = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.24, 1.8), hullMat);
  tailPlane.position.set(0, 1.35, 6.4);
  root.add(tailPlane);

  // Open rear drop ramp + warm amber cabin jump beacon
  const ramp = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.16, 2.8), darkMetalMat);
  ramp.position.set(0, -1.2, 7.6);
  ramp.rotation.x = 0.38;
  root.add(ramp);

  const jumpBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b })
  );
  jumpBeacon.position.set(0, 0.6, 7.2);
  root.add(jumpBeacon);

  // 4 Wing-mounted turboprop engines + spinning propellers
  const propellers: THREE.Group[] = [];
  for (const ex of [-7.2, -3.9, 3.9, 7.2]) {
    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 2.4, 8), darkMetalMat);
    nacelle.rotation.x = Math.PI * 0.5;
    nacelle.position.set(ex, 0.88, -1.6);
    root.add(nacelle);

    const prop = new THREE.Group();
    prop.position.set(ex, 0.88, -2.9);
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.16, 0.06), darkMetalMat);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.1, 0.06), darkMetalMat);
    prop.add(blade1, blade2);
    root.add(prop);
    propellers.push(prop);
  }

  return { root, propellers };
}

export interface ModularCellVisual {
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  baseColor: THREE.Color;
  spanAlongX: boolean;
  col: number;
  row: number;
}

export function buildDestructibleGroup(
  d: DestructibleStructure,
  textures: ProceduralTextureSet
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(d.x, d.y, d.z);
  group.rotation.y = d.rotationY;

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.steelColor,
    roughness: 0.46,
    metalness: 0.68,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.hazardColor,
    roughness: 0.55,
    metalness: 0.2,
  });
  const rebarMat = new THREE.MeshStandardMaterial({
    color: 0x3f332c,
    roughness: 0.72,
    metalness: 0.68,
  });

  const cellVisuals: ModularCellVisual[] = [];
  const spanAlongX = d.width >= d.depth;

  const addCellPanel = (
    cellIndex: number,
    col: number,
    row: number,
    w: number,
    h: number,
    dep: number,
    lx: number,
    ly: number,
    lz: number,
    mat: THREE.MeshStandardMaterial
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, dep), mat);
    mesh.position.set(lx, ly, lz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    cellVisuals[cellIndex] = {
      mesh,
      basePos: new THREE.Vector3(lx, ly, lz),
      baseColor: mat.color.clone(),
      spanAlongX,
      col,
      row,
    };
  };

  if (d.kind === 'concrete_wall' || d.kind === 'bridge_barrier' || d.kind === 'house_wall') {
    const base = new THREE.Mesh(new THREE.BoxGeometry(d.width, 0.2, d.depth * 1.08), steelMat);
    base.position.y = 0.1;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const postCount = d.cols + 1;
    for (let i = 0; i < postCount; i++) {
      const t = i / Math.max(1, d.cols) - 0.5;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, d.height - 0.1, 0.1), rebarMat);
      post.position.set(
        spanAlongX ? t * d.width * 0.94 : 0,
        (d.height - 0.1) * 0.5,
        spanAlongX ? 0 : t * d.depth * 0.94
      );
      group.add(post);
    }

    for (const cell of d.cells) {
      const b = getCellWorldBounds(d, cell);
      const cw = (b.maxX - b.minX) * (spanAlongX ? 0.95 : 0.97);
      const ch = (b.maxY - b.minY) * 0.94;
      const cd = (b.maxZ - b.minZ) * (spanAlongX ? 0.97 : 0.95);
      const lx = (b.minX + b.maxX) * 0.5 - d.x;
      const ly = Math.max(0.2 + ch * 0.5, (b.minY + b.maxY) * 0.5 - d.y);
      const lz = (b.minZ + b.maxZ) * 0.5 - d.z;
      const isTopRow = cell.row === d.rows - 1;
      const panelMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: isTopRow ? textures.hazardColor : textures.concreteColor,
        bumpMap: textures.concreteBump,
        bumpScale: 0.035,
        roughness: 0.84,
        metalness: 0.06,
      });
      addCellPanel(cell.index, cell.col, cell.row, cw, ch, cd, lx, ly, lz, panelMat);
    }
  } else if (d.kind === 'fuel_barrel') {
    const points = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.46, 0),
      new THREE.Vector2(0.5, 0.15),
      new THREE.Vector2(0.48, 0.75),
      new THREE.Vector2(0.5, 1.35),
      new THREE.Vector2(0.46, 1.5),
      new THREE.Vector2(0, 1.5),
    ];
    const barrelMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      roughness: 0.42,
      metalness: 0.5,
    });
    const drum = new THREE.Mesh(new THREE.LatheGeometry(points, 14), barrelMat);
    drum.castShadow = true;
    drum.receiveShadow = true;
    group.add(drum);

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.51, 0.51, 0.24, 14), hazardMat);
    band.position.y = 0.75;
    group.add(band);

    cellVisuals[0] = {
      mesh: drum,
      basePos: drum.position.clone(),
      baseColor: barrelMat.color.clone(),
      spanAlongX: true,
      col: 0,
      row: 0,
    };
  } else if (d.kind === 'container') {
    const tint = (d.x + d.z) % 2 === 0 ? 0x3b4f3a : 0x6b4f35;
    const cornerGeo = new THREE.BoxGeometry(0.14, d.height, 0.14);
    for (const sx of [-d.width * 0.48, d.width * 0.48]) {
      for (const sz of [-d.depth * 0.48, d.depth * 0.48]) {
        const corner = new THREE.Mesh(cornerGeo, steelMat);
        corner.position.set(sx, d.height * 0.5, sz);
        corner.castShadow = true;
        group.add(corner);
      }
    }
    const topFrame = new THREE.Mesh(new THREE.BoxGeometry(d.width + 0.08, 0.14, d.depth + 0.08), steelMat);
    topFrame.position.y = d.height - 0.07;
    group.add(topFrame);

    for (const cell of d.cells) {
      const b = getCellWorldBounds(d, cell);
      const cw = (b.maxX - b.minX) * (spanAlongX ? 0.94 : 0.97);
      const ch = (b.maxY - b.minY) * 0.93;
      const cd = (b.maxZ - b.minZ) * (spanAlongX ? 0.97 : 0.94);
      const lx = (b.minX + b.maxX) * 0.5 - d.x;
      const ly = (b.minY + b.maxY) * 0.5 - d.y;
      const lz = (b.minZ + b.maxZ) * 0.5 - d.z;
      const bodyMat = new THREE.MeshStandardMaterial({
        color: cell.row === 0 ? tint : 0x52606d,
        map: textures.steelColor,
        roughness: 0.62,
        metalness: 0.45,
      });
      addCellPanel(cell.index, cell.col, cell.row, cw, ch, cd, lx, ly, lz, bodyMat);
    }
  } else {
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.05, 0.5, 8), steelMat);
    plinth.position.y = 0.25;
    group.add(plinth);
    for (const cell of d.cells) {
      const b = getCellWorldBounds(d, cell);
      const cw = (b.maxX - b.minX) * 0.82;
      const ch = (b.maxY - b.minY) * 0.9;
      const cd = (b.maxZ - b.minZ) * 0.82;
      const lx = (b.minX + b.maxX) * 0.5 - d.x;
      const ly = Math.max(0.5 + ch * 0.5, (b.minY + b.maxY) * 0.5 - d.y);
      const lz = (b.minZ + b.maxZ) * 0.5 - d.z;
      const segMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.concreteColor,
        roughness: 0.78,
        metalness: 0.15,
      });
      addCellPanel(cell.index, cell.col, cell.row, cw, ch, cd, lx, ly, lz, segMat);
    }
  }

  group.userData.cellVisuals = cellVisuals;
  updateDestructibleVisuals(group, d);
  return group;
}

export function updateDestructibleVisuals(group: THREE.Group, d: DestructibleStructure): void {
  if (d.destroyed) {
    group.visible = false;
    return;
  }
  group.visible = true;
  const visuals = group.userData.cellVisuals as ModularCellVisual[] | undefined;
  if (!visuals) return;

  for (const cell of d.cells) {
    const vis = visuals[cell.index];
    if (!vis) continue;

    if (cell.breached) {
      vis.mesh.visible = false;
      continue;
    }

    vis.mesh.visible = true;
    const dentSign = cell.index % 2 === 0 ? 1 : -1;
    const pushOffset = cell.dentDepth * 0.45 * dentSign;
    vis.mesh.position.set(
      vis.basePos.x + (vis.spanAlongX ? 0 : pushOffset),
      vis.basePos.y - cell.deformLevel * 0.03,
      vis.basePos.z + (vis.spanAlongX ? pushOffset : 0)
    );

    const tilt = cell.deformLevel * 0.05 * (cell.col % 2 === 0 ? 1 : -1);
    vis.mesh.rotation.set(
      vis.spanAlongX ? tilt * 0.8 : 0,
      tilt * 0.4,
      vis.spanAlongX ? 0 : tilt * 0.8
    );

    const squash = 1 - cell.deformLevel * 0.045;
    vis.mesh.scale.set(
      vis.spanAlongX ? 1 : squash,
      1 - cell.deformLevel * 0.03,
      vis.spanAlongX ? squash : 1
    );

    const mat = vis.mesh.material as THREE.MeshStandardMaterial;
    if (mat && mat.color) {
      const scorch = Math.max(0.35, 1 - cell.deformLevel * 0.22);
      mat.color.copy(vis.baseColor).multiplyScalar(scorch);
    }
  }
}

interface SharedHouseMaterials {
  woodMat: THREE.MeshStandardMaterial;
  plinthMat: THREE.MeshStandardMaterial;
  floorTileMat: THREE.MeshStandardMaterial;
  yardApronMat: THREE.MeshStandardMaterial;
  windowFrameMat: THREE.MeshStandardMaterial;
  windowGlassMat: THREE.MeshStandardMaterial;
  sconceMat: THREE.MeshStandardMaterial;
}

export function buildHouseGroup(
  h: HouseSpec,
  textures: ProceduralTextureSet,
  shared?: SharedHouseMaterials
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(h.x, 0, h.z);

  const totalH = h.stories * h.storyHeight;
  const hw = h.width * 0.5;
  const hd = h.depth * 0.5;
  const doorHalf = 1.7;
  const wingW = Math.max(1.8, hw - 0.7 - doorHalf);
  const wingOffset = doorHalf + wingW * 0.5;
  const sideDepth = h.depth - 1.4;
  const wallH = h.storyHeight - 0.25;

  const wallMat = new THREE.MeshStandardMaterial({
    color: h.wallColor,
    map: textures.brickColor,
    bumpMap: textures.concreteBump,
    bumpScale: 0.02,
    roughness: 0.86,
    metalness: 0.04,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: h.roofColor,
    roughness: 0.78,
    metalness: 0.08,
  });
  const woodMat =
    shared?.woodMat ??
    new THREE.MeshStandardMaterial({
      color: 0x6b4c35,
      map: textures.woodColor,
      roughness: 0.8,
      metalness: 0.04,
    });
  const plinthMat =
    shared?.plinthMat ??
    new THREE.MeshStandardMaterial({
      color: 0x6f7378,
      map: textures.concreteColor,
      roughness: 0.9,
      metalness: 0.05,
    });
  const floorTileMat =
    shared?.floorTileMat ??
    new THREE.MeshStandardMaterial({
      color: 0x7a766d,
      map: textures.concreteColor,
      roughness: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
  const yardApronMat =
    shared?.yardApronMat ??
    new THREE.MeshStandardMaterial({
      color: 0x68655d,
      map: textures.concreteColor,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
  const windowFrameMat =
    shared?.windowFrameMat ??
    new THREE.MeshStandardMaterial({
      color: 0x3b2f26,
      roughness: 0.75,
    });
  const windowGlassMat =
    shared?.windowGlassMat ??
    new THREE.MeshStandardMaterial({
      color: 0x263849,
      roughness: 0.16,
      metalness: 0.72,
    });
  const sconceMat =
    shared?.sconceMat ??
    new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    });

  // Gravel/concrete patio apron around house footprint
  const yardApron = new THREE.Mesh(new THREE.PlaneGeometry(h.width + 5.2, h.depth + 5.2), yardApronMat);
  yardApron.rotation.x = -Math.PI * 0.5;
  yardApron.position.y = 0.014;
  yardApron.receiveShadow = true;
  group.add(yardApron);

  // Ground floor interior tile floor
  const groundFloor = new THREE.Mesh(new THREE.PlaneGeometry(h.width - 0.4, h.depth - 0.4), floorTileMat);
  groundFloor.rotation.x = -Math.PI * 0.5;
  groundFloor.position.y = 0.03;
  groundFloor.receiveShadow = true;
  group.add(groundFloor);

  // Stone foundation plinth trim along perimeter walls
  const plinthH = 0.38;
  for (const sz of [-hd + 0.28, hd - 0.28]) {
    for (const sx of [-wingOffset, wingOffset]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(wingW + 0.06, plinthH, 0.58), plinthMat);
      p.position.set(sx, plinthH * 0.5, sz);
      group.add(p);
    }
  }
  for (const sx of [-hw + 0.28, hw - 0.28]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.58, plinthH, sideDepth + 0.06), plinthMat);
    p.position.set(sx, plinthH * 0.5, 0);
    group.add(p);
  }

  // 4 Corner architectural columns
  const colGeo = new THREE.BoxGeometry(0.7, totalH, 0.7);
  for (const sx of [-hw + 0.35, hw - 0.35]) {
    for (const sz of [-hd + 0.35, hd - 0.35]) {
      const col = new THREE.Mesh(colGeo, plinthMat);
      col.position.set(sx, totalH * 0.5, sz);
      col.castShadow = true;
      col.receiveShadow = true;
      group.add(col);
    }
  }

  // Helper to build a storey's INDESTRUCTIBLE exterior walls + architectural windows
  const addStoreyWalls = (baseY: number, isSecondFloor: boolean) => {
    const cy = baseY + wallH * 0.5;
    // Front & Back wing walls leaving wide 3.4m center doorway
    for (const sz of [-hd + 0.28, hd - 0.28]) {
      for (const sx of [-wingOffset, wingOffset]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(wingW, wallH, 0.5), wallMat);
        wall.position.set(sx, cy, sz);
        wall.castShadow = true;
        wall.receiveShadow = true;
        group.add(wall);

        // Front/Back glazed window frame + tinted glass
        const winFrame = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.35, 0.56), windowFrameMat);
        winFrame.position.set(sx, baseY + wallH * 0.52, sz);
        group.add(winFrame);

        const winPane = new THREE.Mesh(new THREE.BoxGeometry(1.26, 1.12, 0.58), windowGlassMat);
        winPane.position.set(sx, baseY + wallH * 0.52, sz);
        group.add(winPane);
      }

      // Timber doorway lintel beam
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.42, 0.54), woodMat);
      lintel.position.set(0, baseY + h.storyHeight - 0.21, sz);
      group.add(lintel);

      if (isSecondFloor) {
        // Protective balcony railing across 2F center opening
        const railBar = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.9, 0.16), woodMat);
        railBar.position.set(0, baseY + 0.45, sz);
        group.add(railBar);
      }
    }

    // West & East solid walls + twin windows
    for (const sx of [-hw + 0.28, hw - 0.28]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.5, wallH, sideDepth), wallMat);
      sideWall.position.set(sx, cy, 0);
      sideWall.castShadow = true;
      sideWall.receiveShadow = true;
      group.add(sideWall);

      for (const wz of [-sideDepth * 0.26, sideDepth * 0.26]) {
        const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.35, 1.7), windowFrameMat);
        winFrame.position.set(sx, baseY + wallH * 0.52, wz);
        group.add(winFrame);

        const winPane = new THREE.Mesh(new THREE.BoxGeometry(0.58, 1.12, 1.46), windowGlassMat);
        winPane.position.set(sx, baseY + wallH * 0.52, wz);
        group.add(winPane);
      }
    }
  };

  addStoreyWalls(0, false);
  if (h.stories === 2) {
    addStoreyWalls(h.storyHeight, true);

    // 2nd floor wood deck + interior staircase treads + handrails
    const stairW = 2.1;
    const stairD = 6.4;
    const stairZCenter = 0.6;
    const isLeft = h.stairSide !== 'right';
    const stairX = isLeft ? -hw + 0.65 + stairW * 0.5 : hw - 0.65 - stairW * 0.5;

    const mainW = h.width - 0.7 - stairW;
    const mainX = isLeft ? stairW * 0.5 : -stairW * 0.5;
    const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(mainW, 0.25, h.depth - 0.7), woodMat);
    deckMesh.position.set(mainX, h.storyHeight - 0.125, 0);
    deckMesh.castShadow = true;
    deckMesh.receiveShadow = true;
    group.add(deckMesh);

    const stairNorthZ = stairZCenter - stairD * 0.5;
    const northSpan = stairNorthZ - (-hd + 0.35);
    if (northSpan > 0.3) {
      const landing = new THREE.Mesh(new THREE.BoxGeometry(stairW + 0.1, 0.25, northSpan), woodMat);
      landing.position.set(stairX, h.storyHeight - 0.125, -hd + 0.35 + northSpan * 0.5);
      landing.castShadow = true;
      landing.receiveShadow = true;
      group.add(landing);
    }

    const stepCount = 14;
    const stepH = h.storyHeight / stepCount;
    const stepD = stairD / stepCount;
    for (let s = 0; s < stepCount; s++) {
      const tread = new THREE.Mesh(new THREE.BoxGeometry(stairW - 0.14, stepH, stepD * 1.1), woodMat);
      const sz = stairZCenter + stairD * 0.5 - (s + 0.5) * stepD;
      const sy = (s + 0.5) * stepH;
      tread.position.set(stairX, sy, sz);
      tread.castShadow = true;
      tread.receiveShadow = true;
      group.add(tread);
    }

    const railX = isLeft ? stairX + stairW * 0.46 : stairX - stairW * 0.46;
    const railLen = Math.hypot(stairD, h.storyHeight);
    const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, railLen), woodMat);
    handrail.position.set(railX, h.storyHeight * 0.5 + 0.85, stairZCenter);
    handrail.rotation.x = Math.atan2(h.storyHeight, stairD);
    group.add(handrail);
  }

  // Overhanging eaves & gabled pitched roof
  const roofBase = new THREE.Mesh(new THREE.BoxGeometry(h.width + 1.1, 0.28, h.depth + 1.1), woodMat);
  roofBase.position.y = totalH + 0.14;
  roofBase.castShadow = true;
  roofBase.receiveShadow = true;
  group.add(roofBase);

  const gableH = 1.85;
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-(h.width + 1.3) * 0.5, 0);
  roofShape.lineTo((h.width + 1.3) * 0.5, 0);
  roofShape.lineTo(0, gableH);
  roofShape.closePath();

  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: h.depth + 1.2, bevelEnabled: false });
  roofGeo.translate(0, 0, -(h.depth + 1.2) * 0.5);
  const roofGable = new THREE.Mesh(roofGeo, roofMat);
  roofGable.position.y = totalH + 0.28;
  roofGable.castShadow = true;
  roofGable.receiveShadow = true;
  group.add(roofGable);

  // Subtle porch sconces over doorways
  for (const sz of [-hd - 0.04, hd + 0.04]) {
    const sconce = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.12), sconceMat);
    sconce.position.set(0, 3.05, sz);
    group.add(sconce);
  }

  return group;
}

export function buildTreeGroup(t: TreeSpec, textures: ProceduralTextureSet): THREE.Group {
  const group = new THREE.Group();
  group.position.set(t.x, 0, t.z);

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x5c412e,
    map: textures.woodColor,
    roughness: 0.92,
    metalness: 0.02,
  });

  if (t.variant === 'pine') {
    const trunkH = t.height * 0.45;
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(t.trunkRadius * 0.55, t.trunkRadius * 0.95, trunkH, 7),
      barkMat
    );
    trunk.position.y = trunkH * 0.5;
    trunk.castShadow = true;
    group.add(trunk);

    const pineGreens = [0x2a4829, 0x325530, 0x3b6137];
    for (let i = 0; i < 3; i++) {
      const coneMat = new THREE.MeshStandardMaterial({ color: pineGreens[i], roughness: 0.9 });
      const rad = (1.85 - i * 0.38) * t.scale;
      const h = (2.6 - i * 0.35) * t.scale;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 8), coneMat);
      cone.position.y = trunkH + i * 1.15 * t.scale + h * 0.35;
      cone.castShadow = true;
      cone.receiveShadow = true;
      group.add(cone);
    }
    return group;
  }

  const trunkH = t.height * 0.5;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(t.trunkRadius * 0.65, t.trunkRadius * 1.1, trunkH, 7),
    barkMat
  );
  trunk.position.y = trunkH * 0.5;
  trunk.castShadow = true;
  group.add(trunk);

  const leafPalette = [0x35592d, 0x416834, 0x2d4e26, 0x4c733c];
  const crownOffsets: Array<[number, number, number, number]> = [
    [0, trunkH + 1.0 * t.scale, 0, 1.55 * t.scale],
    [-0.9 * t.scale, trunkH + 0.45 * t.scale, 0.5 * t.scale, 1.15 * t.scale],
    [0.88 * t.scale, trunkH + 0.55 * t.scale, -0.45 * t.scale, 1.2 * t.scale],
    [0.12 * t.scale, trunkH + 1.85 * t.scale, 0.1 * t.scale, 1.08 * t.scale],
  ];
  crownOffsets.forEach(([ox, oy, oz, rad], idx) => {
    const foliageMat = new THREE.MeshStandardMaterial({
      color: leafPalette[idx % leafPalette.length],
      roughness: 0.9,
      metalness: 0.02,
    });
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 1), foliageMat);
    puff.position.set(ox, oy, oz);
    puff.castShadow = true;
    puff.receiveShadow = true;
    group.add(puff);
  });

  return group;
}

function addInstancedNaturalTrees(envGroup: THREE.Group, textures: ProceduralTextureSet): void {
  const pines = YARD_TREES.filter((t) => t.variant === 'pine');
  const oaks = YARD_TREES.filter((t) => t.variant !== 'pine');

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x5c412e,
    map: textures.woodColor,
    roughness: 0.94,
    metalness: 0.02,
  });
  const pineLeafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.02,
  });
  const oakLeafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.91,
    metalness: 0.02,
  });

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // Instanced Pine Trunks + 3-Tier Conifer Canopies
  if (pines.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.38, 1, 7);
    const pineTrunks = new THREE.InstancedMesh(trunkGeo, barkMat, pines.length);
    pineTrunks.castShadow = true;
    pineTrunks.receiveShadow = true;

    const coneGeo = new THREE.ConeGeometry(1, 1, 8);
    const pineCones = new THREE.InstancedMesh(coneGeo, pineLeafMat, pines.length * 3);
    pineCones.castShadow = true;
    pineCones.receiveShadow = true;

    const pinePalette = [0x2a4a29, 0x31542e, 0x3b6136, 0x264125];
    let coneIdx = 0;

    pines.forEach((t, i) => {
      const trunkH = t.height * 0.48;
      dummy.position.set(t.x, trunkH * 0.5, t.z);
      dummy.rotation.set(0, i * 0.7, 0);
      dummy.scale.set(t.scale, trunkH, t.scale);
      dummy.updateMatrix();
      pineTrunks.setMatrixAt(i, dummy.matrix);

      for (let tier = 0; tier < 3; tier++) {
        const rad = (1.9 - tier * 0.42) * t.scale;
        const h = (2.7 - tier * 0.35) * t.scale;
        dummy.position.set(t.x, trunkH + tier * 1.15 * t.scale + h * 0.32, t.z);
        dummy.rotation.set(0, i * 0.9 + tier * 0.6, 0);
        dummy.scale.set(rad, h, rad);
        dummy.updateMatrix();
        pineCones.setMatrixAt(coneIdx, dummy.matrix);
        pineCones.setColorAt(coneIdx, color.setHex(pinePalette[(i + tier) % pinePalette.length]));
        coneIdx += 1;
      }
    });

    pineTrunks.instanceMatrix.needsUpdate = true;
    pineCones.instanceMatrix.needsUpdate = true;
    if (pineCones.instanceColor) pineCones.instanceColor.needsUpdate = true;
    envGroup.add(pineTrunks, pineCones);
  }

  // Instanced Oak Trunks + Multi-Lobe Leaf Crowns
  if (oaks.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.42, 1, 7);
    const oakTrunks = new THREE.InstancedMesh(trunkGeo, barkMat, oaks.length);
    oakTrunks.castShadow = true;
    oakTrunks.receiveShadow = true;

    const crownGeo = new THREE.DodecahedronGeometry(1, 1);
    const oakCrowns = new THREE.InstancedMesh(crownGeo, oakLeafMat, oaks.length * 4);
    oakCrowns.castShadow = true;
    oakCrowns.receiveShadow = true;

    const oakPalette = [0x395c2f, 0x456b36, 0x2f5027, 0x52753d];
    let lobeIdx = 0;

    oaks.forEach((t, i) => {
      const trunkH = t.height * 0.5;
      dummy.position.set(t.x, trunkH * 0.5, t.z);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.set(t.scale, trunkH, t.scale);
      dummy.updateMatrix();
      oakTrunks.setMatrixAt(i, dummy.matrix);

      const offsets: Array<[number, number, number, number]> = [
        [0, trunkH + 1.0 * t.scale, 0, 1.58 * t.scale],
        [-0.92 * t.scale, trunkH + 0.48 * t.scale, 0.52 * t.scale, 1.15 * t.scale],
        [0.88 * t.scale, trunkH + 0.55 * t.scale, -0.46 * t.scale, 1.2 * t.scale],
        [0.14 * t.scale, trunkH + 1.85 * t.scale, 0.1 * t.scale, 1.08 * t.scale],
      ];
      offsets.forEach(([ox, oy, oz, rad], tier) => {
        dummy.position.set(t.x + ox, oy, t.z + oz);
        dummy.rotation.set(tier * 0.4, i * 0.7 + tier, 0);
        dummy.scale.set(rad, rad * 0.84, rad);
        dummy.updateMatrix();
        oakCrowns.setMatrixAt(lobeIdx, dummy.matrix);
        oakCrowns.setColorAt(lobeIdx, color.setHex(oakPalette[(i + tier) % oakPalette.length]));
        lobeIdx += 1;
      });
    });

    oakTrunks.instanceMatrix.needsUpdate = true;
    oakCrowns.instanceMatrix.needsUpdate = true;
    if (oakCrowns.instanceColor) oakCrowns.instanceColor.needsUpdate = true;
    envGroup.add(oakTrunks, oakCrowns);
  }
}

export function buildPickupKitMesh(kind: PickupKind): THREE.Group {
  const group = new THREE.Group();

  const isAmmo = kind === 'ammo_kit';
  const accentHex = isAmmo ? 0xf59e0b : 0x10b981;

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.38, 0.5, 18),
    new THREE.MeshBasicMaterial({ color: accentHex, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  );
  ring.rotation.x = -Math.PI * 0.5;
  ring.position.y = 0.035;
  group.add(ring);

  const kitBody = new THREE.Group();
  kitBody.name = 'kitBody';
  kitBody.position.y = 0.38;

  if (isAmmo) {
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x3b4928, roughness: 0.55, metalness: 0.35 });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.55,
      roughness: 0.28,
      metalness: 0.78,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 0.42), crateMat);
    box.castShadow = true;
    kitBody.add(box);

    const band = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.08, 0.44), brassMat);
    band.position.y = 0.04;
    kitBody.add(band);
  } else {
    const caseMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.38, metalness: 0.15 });
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.8,
      roughness: 0.25,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.3, 0.44), caseMat);
    box.castShadow = true;
    kitBody.add(box);

    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.09), crossMat);
    crossH.position.y = 0.17;
    kitBody.add(crossH);

    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.3), crossMat);
    crossV.position.y = 0.17;
    kitBody.add(crossV);
  }

  group.add(kitBody);
  return group;
}

export function buildStaticArenaEnvironment(
  scene: THREE.Scene,
  _obstacles: StaticObstacle[],
  textures: ProceduralTextureSet
): THREE.Group {
  const envGroup = new THREE.Group();

  // 1. Natural Meadow Terrain (extended far beyond playable 270x270 map)
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.groundColor,
    bumpMap: textures.groundBump,
    bumpScale: 0.05,
    roughness: 0.94,
    metalness: 0.02,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(580, 580), floorMat);
  floor.rotation.x = -Math.PI * 0.5;
  floor.receiveShadow = true;
  envGroup.add(floor);

  // 2. Natural Asphalt Road Network & Centerlines
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.asphaltColor,
    roughness: 0.88,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x7c7b75,
    map: textures.concreteColor,
    roughness: 0.9,
  });
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xd4a942 });

  for (const r of ROAD_SEGMENTS) {
    const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(r.width, r.depth), roadMat);
    roadMesh.rotation.x = -Math.PI * 0.5;
    roadMesh.position.set(r.x, 0.02, r.z);
    roadMesh.receiveShadow = true;
    envGroup.add(roadMesh);

    const alongZ = r.depth > r.width;
    const span = alongZ ? r.depth : r.width;
    const dashCount = Math.floor(span / 8);
    const dashGeo = new THREE.PlaneGeometry(alongZ ? 0.22 : 3.2, alongZ ? 3.2 : 0.22);
    const dashes = new THREE.InstancedMesh(dashGeo, lineMat, dashCount);
    const dDummy = new THREE.Object3D();
    for (let i = 0; i < dashCount; i++) {
      const offset = -span * 0.5 + 4 + i * 8;
      dDummy.position.set(alongZ ? r.x : r.x + offset, 0.026, alongZ ? r.z + offset : r.z);
      dDummy.rotation.set(-Math.PI * 0.5, 0, 0);
      dDummy.updateMatrix();
      dashes.setMatrixAt(i, dDummy.matrix);
    }
    dashes.instanceMatrix.needsUpdate = true;
    envGroup.add(dashes);

    // Low concrete curbs along road edges
    const curbOffset = (alongZ ? r.width : r.depth) * 0.5 + 0.16;
    const curbGeo = new THREE.BoxGeometry(alongZ ? 0.32 : r.width, 0.09, alongZ ? r.depth : 0.32);
    for (const sign of [-1, 1]) {
      const curb = new THREE.Mesh(curbGeo, curbMat);
      curb.position.set(alongZ ? r.x + sign * curbOffset : r.x, 0.045, alongZ ? r.z : r.z + sign * curbOffset);
      curb.receiveShadow = true;
      envGroup.add(curb);
    }
  }

  // 3. Low Wooden Boundary Fence around 270x270m perimeter
  const fenceWoodMat = new THREE.MeshStandardMaterial({
    color: 0x624834,
    map: textures.woodColor,
    roughness: 0.88,
  });
  const bound = ARENA_HALF_SIZE + 0.4;
  const postPositions: Array<[number, number]> = [];
  for (let p = -ARENA_HALF_SIZE; p <= ARENA_HALF_SIZE; p += 15) {
    postPositions.push([p, -bound], [p, bound], [-bound, p], [bound, p]);
  }
  const fencePosts = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.24, 1.15, 0.24),
    fenceWoodMat,
    postPositions.length
  );
  const dummy = new THREE.Object3D();
  postPositions.forEach(([px, pz], idx) => {
    dummy.position.set(px, 0.575, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    fencePosts.setMatrixAt(idx, dummy.matrix);
  });
  fencePosts.instanceMatrix.needsUpdate = true;
  envGroup.add(fencePosts);

  const railLen = bound * 2;
  const railNS = new THREE.BoxGeometry(railLen, 0.1, 0.12);
  const railEW = new THREE.BoxGeometry(0.12, 0.1, railLen);
  for (const ry of [0.45, 0.92]) {
    const rN = new THREE.Mesh(railNS, fenceWoodMat);
    rN.position.set(0, ry, -bound);
    const rS = new THREE.Mesh(railNS, fenceWoodMat);
    rS.position.set(0, ry, bound);
    const rW = new THREE.Mesh(railEW, fenceWoodMat);
    rW.position.set(-bound, ry, 0);
    const rE = new THREE.Mesh(railEW, fenceWoodMat);
    rE.position.set(bound, ry, 0);
    envGroup.add(rN, rS, rW, rE);
  }

  // 4. Distant Natural Rolling Foothills Ring (smooth organic horizon beyond playable border)
  const ridgeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0.01,
  });
  const ridgeGeo = new THREE.SphereGeometry(1, 12, 8);
  const ridgeCount = 28;
  const ridges = new THREE.InstancedMesh(ridgeGeo, ridgeMat, ridgeCount);
  const rColor = new THREE.Color();
  const ridgePalette = [0x596e52, 0x627559, 0x556854, 0x6b7c61];
  for (let i = 0; i < ridgeCount; i++) {
    const ang = (i / ridgeCount) * Math.PI * 2;
    const dist = 212 + (i % 3) * 18;
    const sx = 46 + (i % 4) * 10;
    const sy = 16 + (i % 3) * 5;
    const sz = 38 + (i % 3) * 9;
    dummy.position.set(Math.cos(ang) * dist, 1.5, Math.sin(ang) * dist);
    dummy.rotation.set(0, ang + Math.PI * 0.5, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    ridges.setMatrixAt(i, dummy.matrix);
    ridges.setColorAt(i, rColor.setHex(ridgePalette[i % ridgePalette.length]));
  }
  ridges.instanceMatrix.needsUpdate = true;
  if (ridges.instanceColor) ridges.instanceColor.needsUpdate = true;
  envGroup.add(ridges);

  // 5. High-Altitude Soft Fair-Weather Clouds
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xf4f7fb,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const cloudGeo = new THREE.SphereGeometry(1, 7, 5);
  const cloudCount = 36;
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  for (let i = 0; i < cloudCount; i++) {
    const cluster = Math.floor(i / 3);
    const sub = i % 3;
    const ang = (cluster / 12) * Math.PI * 2;
    const dist = 75 + (cluster % 4) * 32;
    dummy.position.set(
      Math.cos(ang) * dist + (sub - 1) * 9,
      94 + (cluster % 3) * 6 + (sub === 1 ? 2 : 0),
      Math.sin(ang) * dist + (sub - 1) * 5
    );
    dummy.rotation.set(0, ang, 0);
    dummy.scale.set(14 - sub * 2, 3.5, 9 - sub);
    dummy.updateMatrix();
    clouds.setMatrixAt(i, dummy.matrix);
  }
  clouds.instanceMatrix.needsUpdate = true;
  envGroup.add(clouds);

  // 6. Natural Meadow Grass Tufts & Field Boulders (InstancedMesh)
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    side: THREE.DoubleSide,
  });
  const grassGeo = new THREE.ConeGeometry(0.18, 0.52, 4);
  const grassCount = 240;
  const grassTufts = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
  const grassPalette = [0x4c6b36, 0x5d783d, 0x3f5b2e, 0x6b7f42];
  let gPlaced = 0;
  for (let i = 0; i < 420 && gPlaced < grassCount; i++) {
    const gx = Math.sin(i * 12.9898) * (ARENA_HALF_SIZE - 8);
    const gz = Math.cos(i * 78.233) * (ARENA_HALF_SIZE - 8);
    if (Math.abs(gx) < 7 || Math.abs(gz) < 7 || Math.abs(Math.abs(gz) - 56) < 6) continue;
    const insideHouse = HOUSES.some(
      (h) => Math.abs(gx - h.x) < h.width * 0.65 && Math.abs(gz - h.z) < h.depth * 0.65
    );
    if (insideHouse) continue;
    dummy.position.set(gx, 0.24, gz);
    dummy.rotation.set((i % 3) * 0.1, i * 0.7, 0);
    dummy.scale.set(1 + (i % 3) * 0.25, 0.8 + (i % 4) * 0.2, 1);
    dummy.updateMatrix();
    grassTufts.setMatrixAt(gPlaced, dummy.matrix);
    grassTufts.setColorAt(gPlaced, rColor.setHex(grassPalette[gPlaced % grassPalette.length]));
    gPlaced += 1;
  }
  grassTufts.count = gPlaced;
  grassTufts.instanceMatrix.needsUpdate = true;
  if (grassTufts.instanceColor) grassTufts.instanceColor.needsUpdate = true;
  envGroup.add(grassTufts);

  // Natural field boulders along roadsides & perimeter woods
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x71726c,
    map: textures.concreteColor,
    roughness: 0.92,
  });
  const rockCoords: Array<[number, number, number]> = [
    [-34, -64, 1.1], [34, -64, 1.3], [-34, 64, 1.2], [34, 64, 1.0],
    [-92, -36, 1.4], [92, 36, 1.35], [-92, 38, 1.15], [92, -38, 1.25],
    [-112, -88, 1.6], [112, -88, 1.5], [-112, 88, 1.55], [112, 88, 1.45],
  ];
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), rockMat, rockCoords.length);
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  rockCoords.forEach(([rx, rz, sc], idx) => {
    dummy.position.set(rx, sc * 0.38, rz);
    dummy.rotation.set(idx * 0.5, idx * 1.3, idx * 0.2);
    dummy.scale.set(sc * 1.25, sc * 0.72, sc);
    dummy.updateMatrix();
    rocks.setMatrixAt(idx, dummy.matrix);
  });
  rocks.instanceMatrix.needsUpdate = true;
  envGroup.add(rocks);

  // 7. Render all 16 Houses (sharing common trim/wood/glass materials)
  const sharedHouseMats: SharedHouseMaterials = {
    woodMat: new THREE.MeshStandardMaterial({
      color: 0x6b4c35,
      map: textures.woodColor,
      roughness: 0.8,
      metalness: 0.04,
    }),
    plinthMat: new THREE.MeshStandardMaterial({
      color: 0x6f7378,
      map: textures.concreteColor,
      roughness: 0.9,
      metalness: 0.05,
    }),
    floorTileMat: new THREE.MeshStandardMaterial({
      color: 0x7a766d,
      map: textures.concreteColor,
      roughness: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    yardApronMat: new THREE.MeshStandardMaterial({
      color: 0x68655d,
      map: textures.concreteColor,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    windowFrameMat: new THREE.MeshStandardMaterial({
      color: 0x3b2f26,
      roughness: 0.75,
    }),
    windowGlassMat: new THREE.MeshStandardMaterial({
      color: 0x263849,
      roughness: 0.16,
      metalness: 0.72,
    }),
    sconceMat: new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    }),
  };

  for (const house of HOUSES) {
    envGroup.add(buildHouseGroup(house, textures, sharedHouseMats));
  }

  // 8. Render all Natural Yard & Grove Trees via InstancedMesh (minimal draw calls!)
  addInstancedNaturalTrees(envGroup, textures);

  scene.add(envGroup);
  return envGroup;
}
