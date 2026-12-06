import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ARENA_HALF_SIZE,
  CAR_SPAWNS,
  createInitialDestructibles,
  createInitialPickups,
  groundHeightAt,
  PLANE_ALTITUDE,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_EYE_HEIGHT,
  PLAYER_RADIUS,
  PLAYER_VISUAL_SCALE,
  raycastArenaWorld,
  resolveHorizontalCollision,
  STATIC_OBSTACLES,
} from '../shared/mapData.ts';
import type {
  DestructibleStructure,
  DropPhase,
  InputMode,
  MatchStateSnapshot,
  PickupKit,
  PlaneState,
  PlayerSnapshot,
  TeamId,
  Vec3,
  VehicleSnapshot,
  WeaponLoadout,
} from '../shared/types.ts';
import { computeWeaponStats, DEFAULT_LOADOUT } from '../shared/weapons.ts';
import { soundEngine } from './audio.ts';
import {
  buildDestructibleGroup,
  buildDropPlaneGroup,
  buildOperatorGroup,
  buildParachuteGroup,
  buildPickupKitMesh,
  buildStaticArenaEnvironment,
  buildVehicleGroup,
  buildWeaponGroup,
  updateDestructibleVisuals,
  type OperatorRig,
  type PlaneRig,
  type VehicleRig,
} from './models.ts';
import { createProceduralTextures, type ProceduralTextureSet } from './textures.ts';

export type EngineViewMode = 'title' | 'armory' | 'playing' | 'paused' | 'gameover';

export interface HudTelemetry {
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  healthKits: number;
  maxHealthKits: number;
  healing: boolean;
  healStatusText: string | null;
  ammoInMag: number;
  magSize: number;
  reserveAmmo: number;
  reloading: boolean;
  reloadProgress: number;
  grenades: number;
  ads: boolean;
  crouching: boolean;
  alive: boolean;
  dropPhase: DropPhase;
  altitude: number;
  vehicleId: string | null;
  vehicleName: string | null;
  vehicleSpeedKmh: number;
  vehicleHp: number;
  nearbyVehicleName: string | null;
  aliveCobalt: number;
  aliveEmber: number;
  spectatingCallsign: string | null;
  aimTargetName: string | null;
  aimTargetHpPct: number | null;
  crosshairSpreadPx: number;
  hitmarkerKind: 'none' | 'hit' | 'headshot' | 'kill';
  damageFlashAlpha: number;
  pointerLocked: boolean;
}

export interface EngineCallbacks {
  onTelemetry: (t: HudTelemetry) => void;
  onSendPlayerState: (state: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    crouching: boolean;
    ads: boolean;
    dropPhase: DropPhase;
    vehicleId: string | null;
    carYaw?: number;
    carSpeed?: number;
    carSteer?: number;
  }) => void;
  onFireShot: (origin: Vec3, dir: Vec3, reportedRange: number) => void;
  onThrowGrenade: (dir: Vec3) => void;
  onUseMedkit: () => void;
  onEjectPlane: () => void;
  onDeployParachute: () => void;
  onEnterVehicle: () => void;
  onExitVehicle: () => void;
  onQuickAction: (action: 'pause' | 'armory' | 'ptt_down' | 'ptt_up' | 'mute') => void;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _color = new THREE.Color();

interface ParticleItem {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  life: number;
  maxLife: number;
  gravity: number;
  colorHex: number;
}

interface TracerBeam {
  mesh: THREE.Mesh;
  life: number;
}

interface VisualDestructible {
  data: DestructibleStructure;
  group: THREE.Group;
  lastHash: string;
}

interface VisualVehicle {
  data: VehicleSnapshot;
  rig: VehicleRig;
  targetPos: THREE.Vector3;
  targetYaw: number;
}

interface RemoteActorVisual {
  id: string;
  team: TeamId;
  loadoutKey: string;
  rig: OperatorRig;
  targetPos: THREE.Vector3;
  targetYaw: number;
  walkPhase: number;
  animSpeed: number;
  crouchBlend: number;
  crouching: boolean;
  dropPhase: DropPhase;
  pitch: number;
}

export class ArenaEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private skyDome: THREE.Mesh;
  private camera: THREE.PerspectiveCamera;
  private keyLight: THREE.DirectionalLight;
  private textures: ProceduralTextureSet;

  private mode: EngineViewMode = 'title';
  private inputMode: InputMode = 'keyboard-mouse';
  private localPlayerId: string | null = null;
  private localTeam: TeamId = 'cobalt';
  private loadout: WeaponLoadout = { ...DEFAULT_LOADOUT };

  // Kinematics & Drop / Vehicle states
  private pos = new THREE.Vector3(-124, PLANE_ALTITUDE, -102);
  private vel = new THREE.Vector3(0, 0, 0);
  private yaw = -Math.PI * 0.75;
  private pitch = -0.25;
  private grounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private crouching = false;
  private ads = false;
  private alive = true;
  private hp = 100;
  private maxHp = 100;
  private armor = 50;
  private maxArmor = 50;
  private healthKits = 1;
  private maxHealthKits = 3;
  private healing = false;
  private healStatusText: string | null = null;
  private healStatusTimer = 0;

  private dropPhase: DropPhase = 'plane';
  private vehicleId: string | null = null;
  private pendingVehicleTransitionUntil = 0;
  private carSpeed = 0;
  private carSteer = 0;
  private carYaw = 0;
  private driveCamPos = new THREE.Vector3();
  private driveCamInitialized = false;
  private nearbyVehicleName: string | null = null;
  private aliveCobalt = 4;
  private aliveEmber = 4;
  private spectatingCallsign: string | null = null;
  private spectatorPos = new THREE.Vector3(0, 4, 0);

  // Local visible third-person parachute avatar for skydiving / parachute view
  private localDropRig: OperatorRig | null = null;
  private localChuteOnly: THREE.Group | null = null;

  // Plane visual
  private planeRig: PlaneRig;
  private planeState: PlaneState = {
    active: false,
    x: -124,
    y: PLANE_ALTITUDE,
    z: -102,
    yaw: -Math.PI * 0.75,
    progress: 0,
  };
  private planeTargetPos = new THREE.Vector3(-124, PLANE_ALTITUDE, -102);

  // Weapon state
  private ammoInMag = 32;
  private reserveAmmo = 160;
  private reloading = false;
  private reloadTimer = 0;
  private fireCooldown = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private recoilKickZ = 0;
  private grenades = 2;
  private footstepAccum = 0;

  // FX
  private hitstopTimer = 0;
  private trauma = 0;
  private hitmarkerKind: 'none' | 'hit' | 'headshot' | 'kill' = 'none';
  private hitmarkerTimer = 0;
  private damageFlashAlpha = 0;

  // Viewmodel & Armory
  private viewmodelAnchor = new THREE.Group();
  private viewmodelGroup: THREE.Group | null = null;
  private muzzleFlashMesh: THREE.Mesh;
  private muzzleFlashTimer = 0;
  private armoryGroup = new THREE.Group();
  private armoryWeapon: THREE.Group | null = null;
  private armoryYaw = 0.45;
  private armoryPitch = 0.12;
  private titlePanTime = 0;

  // World & Remote Entities
  private destructibles = new Map<string, VisualDestructible>();
  private pickups = new Map<string, { data: PickupKit; group: THREE.Group }>();
  private vehicles = new Map<string, VisualVehicle>();
  private remoteActors = new Map<string, RemoteActorVisual>();
  private latestSnapshot: MatchStateSnapshot | null = null;

  // Pooled InstancedMesh Particle Ring Buffer
  private particleCount = 180;
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleItem[] = [];
  private particleCursor = 0;
  private tracers: TracerBeam[] = [];

  // Input tracking
  private heldKeys = new Set<string>();
  private mouseFireHeld = false;
  private touchMoveVec = { x: 0, y: 0 };
  private touchFireHeld = false;
  private touchBraking = false;
  private pointerLocked = false;
  private lastPointerLockExitAt = 0;
  private netSyncAccum = 0;
  private telemetryAccum = 0;

  private frameId = 0;
  private disposed = false;
  private lastTimeMs = performance.now();
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.dataset.testid = 'arena-webgl-canvas';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x6db0e8);
    this.scene.fog = new THREE.FogExp2(0xbed9f0, 0.0014);

    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(75, aspect, 0.1, 1100);
    this.scene.add(this.camera);

    // Natural Atmospheric Sky Dome (crisp Free Fire / Farlight azure daylight sky without HDR blowout)
    const sunVec = new THREE.Vector3();
    const phi = THREE.MathUtils.degToRad(90 - 38); // 38 deg elevation
    const theta = THREE.MathUtils.degToRad(138);
    sunVec.setFromSphericalCoords(1, phi, theta);

    this.skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(520, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          topColor: { value: new THREE.Color(0x2665b5) },
          midColor: { value: new THREE.Color(0x69afe8) },
          horizonColor: { value: new THREE.Color(0xc5dff5) },
          sunDir: { value: sunVec.clone().normalize() },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vec4 worldPosition = modelMatrix * vec4(position, 1.0);
            vWorldPos = worldPosition.xyz;
            gl_Position = projectionMatrix * viewMatrix * worldPosition;
          }
        `,
        fragmentShader: `
          uniform vec3 topColor;
          uniform vec3 midColor;
          uniform vec3 horizonColor;
          uniform vec3 sunDir;
          varying vec3 vWorldPos;
          void main() {
            vec3 dir = normalize(vWorldPos);
            float h = clamp(dir.y, 0.0, 1.0);
            vec3 skyCol = mix(horizonColor, midColor, smoothstep(0.0, 0.22, h));
            skyCol = mix(skyCol, topColor, smoothstep(0.18, 0.78, h));
            float sunDot = max(dot(dir, sunDir), 0.0);
            skyCol += vec3(1.0, 0.94, 0.78) * (pow(sunDot, 22.0) * 0.28 + pow(sunDot, 260.0) * 0.65);
            gl_FragColor = vec4(skyCol, 1.0);
          }
        `,
      })
    );
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Natural outdoor daylight rig
    const hemi = new THREE.HemisphereLight(0xbbe0fc, 0x454f38, 0.95);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xfff2dc, 2.1);
    this.keyLight.position.copy(sunVec).multiplyScalar(140);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.left = -85;
    this.keyLight.shadow.camera.right = 85;
    this.keyLight.shadow.camera.top = 85;
    this.keyLight.shadow.camera.bottom = -85;
    this.keyLight.shadow.camera.near = 15;
    this.keyLight.shadow.camera.far = 260;
    this.keyLight.shadow.bias = -0.0006;
    this.keyLight.shadow.normalBias = 0.025;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
    rimLight.position.set(-70, 38, -65);
    this.scene.add(rimLight);

    // Textures, World Environment, Outdoor Destructibles, House Floor Kits & Cars
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    buildStaticArenaEnvironment(this.scene, STATIC_OBSTACLES, this.textures);
    this.resetDestructiblesFromData(createInitialDestructibles());
    this.resetPickupsFromData(createInitialPickups());
    this.initVehicles();

    // Drop Plane
    this.planeRig = buildDropPlaneGroup();
    this.planeRig.root.visible = false;
    this.scene.add(this.planeRig.root);

    // Local Parachute Avatar (visible in third-person during freefall / parachute)
    this.localChuteOnly = buildParachuteGroup('cobalt');
    this.scene.add(this.localChuteOnly);

    // First-person Viewmodel Anchor attached to camera
    this.viewmodelAnchor.visible = false;
    this.camera.add(this.viewmodelAnchor);
    this.muzzleFlashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.08, 0),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 })
    );
    this.muzzleFlashMesh.visible = false;
    this.viewmodelAnchor.add(this.muzzleFlashMesh);
    this.rebuildViewmodel();

    this.setupArmoryStage();

    // Pooled InstancedMesh Particle Ring Buffer
    const pGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    const pMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, metalness: 0.2 });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, this.particleCount);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < this.particleCount; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 0,
        life: 0,
        maxLife: 1,
        gravity: 12,
        colorHex: 0xffffff,
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _color.setHex(0xffffff));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.particleMesh);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.scheduleNextFrame();
  }

  private initVehicles(): void {
    for (const sp of CAR_SPAWNS) {
      const rig = buildVehicleGroup(sp.color, this.textures.contactShadow);
      rig.root.position.set(sp.x, 0, sp.z);
      rig.root.rotation.y = sp.yaw;
      this.scene.add(rig.root);
      this.vehicles.set(sp.id, {
        data: {
          id: sp.id,
          name: sp.name,
          x: sp.x,
          y: 0,
          z: sp.z,
          yaw: sp.yaw,
          speed: 0,
          steer: 0,
          color: sp.color,
          driverId: null,
          hp: 300,
          maxHp: 300,
        },
        rig,
        targetPos: new THREE.Vector3(sp.x, 0, sp.z),
        targetYaw: sp.yaw,
      });
    }
  }

  private setupArmoryStage(): void {
    this.armoryGroup.position.set(0, 120, 0);
    this.armoryGroup.visible = false;
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.35, 0.25, 24),
      new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.35, metalness: 0.85 })
    );
    base.position.y = -0.45;
    this.armoryGroup.add(base);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.025, 8, 32),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 1.8,
      })
    );
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = -0.32;
    this.armoryGroup.add(ring);

    const benchLight = new THREE.PointLight(0x93c5fd, 3.2, 12, 1.5);
    benchLight.position.set(1.5, 1.8, 2.0);
    this.armoryGroup.add(benchLight);

    this.scene.add(this.armoryGroup);
    this.rebuildArmoryModel();
  }

  private rebuildViewmodel(): void {
    if (this.viewmodelGroup) {
      this.viewmodelAnchor.remove(this.viewmodelGroup);
    }
    this.viewmodelGroup = buildWeaponGroup(this.loadout);
    this.viewmodelAnchor.add(this.viewmodelGroup);
    this.muzzleFlashMesh.position.set(0, 0.02, -0.78);
    const stats = computeWeaponStats(this.loadout);
    this.ammoInMag = Math.min(this.ammoInMag, stats.magSize);
    if (this.ammoInMag <= 0) this.ammoInMag = stats.magSize;
    this.reserveAmmo = stats.reserveAmmo;
  }

  private rebuildArmoryModel(): void {
    if (this.armoryWeapon) {
      this.armoryGroup.remove(this.armoryWeapon);
    }
    this.armoryWeapon = buildWeaponGroup(this.loadout);
    this.armoryWeapon.scale.setScalar(2.2);
    this.armoryWeapon.position.set(0, 0.08, 0);
    this.armoryGroup.add(this.armoryWeapon);
  }

  private syncLocalDropAvatar(): void {
    if (this.localDropRig) {
      this.scene.remove(this.localDropRig.root);
    }
    this.localDropRig = buildOperatorGroup(this.localTeam, this.loadout, this.textures.contactShadow);
    this.localDropRig.root.visible = false;
    this.scene.add(this.localDropRig.root);
  }

  public setMode(nextMode: EngineViewMode): void {
    this.mode = nextMode;
    this.heldKeys.clear();
    this.mouseFireHeld = false;
    this.touchFireHeld = false;

    if (nextMode !== 'playing' && document.pointerLockElement === this.renderer.domElement) {
      this.lastPointerLockExitAt = performance.now();
      document.exitPointerLock?.();
    }

    this.updateViewmodelVisibility();
    this.armoryGroup.visible = nextMode === 'armory';

    if (nextMode === 'playing') {
      this.camera.fov = 75;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateViewmodelVisibility(): void {
    const showFpsGun =
      this.mode === 'playing' &&
      this.alive &&
      this.dropPhase === 'landed' &&
      this.vehicleId === null;
    this.viewmodelAnchor.visible = showFpsGun;
  }

  public setInputMode(mode: InputMode): void {
    this.inputMode = mode;
  }

  public setLoadout(loadout: WeaponLoadout): void {
    this.loadout = { ...loadout };
    const stats = computeWeaponStats(this.loadout);
    this.ammoInMag = stats.magSize;
    this.reserveAmmo = stats.reserveAmmo;
    this.reloading = false;
    this.rebuildViewmodel();
    this.rebuildArmoryModel();
    this.syncLocalDropAvatar();
  }

  public rotateArmory(deltaYaw: number, deltaPitch: number): void {
    this.armoryYaw += deltaYaw;
    this.armoryPitch = Math.max(-0.5, Math.min(0.6, this.armoryPitch + deltaPitch));
  }

  public requestPointerLock(): void {
    if (this.mode !== 'playing' || this.inputMode !== 'keyboard-mouse') return;
    if (document.pointerLockElement === this.renderer.domElement) return;
    // Respect Chromium's pointer lock re-entry cooldown after Esc / exitPointerLock
    if (performance.now() - this.lastPointerLockExitAt < 1350) return;
    try {
      const result = this.renderer.domElement.requestPointerLock?.() as unknown;
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        (result as Promise<unknown>).catch(() => {
          // Ignore browser pointer-lock cooldown or iframe gesture rejections safely
        });
      }
    } catch {
      // Ignore in headless environments
    }
  }

  public setLocalIdentity(playerId: string, team: TeamId, initialPlane?: PlaneState): void {
    this.localPlayerId = playerId;
    this.localTeam = team;

    // Cleanly reset actors, vehicles, destructibles, pickups, tracers & input for fresh match / replay
    for (const actor of this.remoteActors.values()) {
      this.scene.remove(actor.rig.root);
    }
    this.remoteActors.clear();
    for (const tr of this.tracers) {
      this.scene.remove(tr.mesh);
      tr.mesh.geometry.dispose();
      (tr.mesh.material as THREE.Material).dispose();
    }
    this.tracers = [];
    this.latestSnapshot = null;

    this.resetDestructiblesFromData(createInitialDestructibles());
    this.resetPickupsFromData(createInitialPickups());
    for (const sp of CAR_SPAWNS) {
      const entry = this.vehicles.get(sp.id);
      if (entry) {
        entry.data = {
          id: sp.id,
          name: sp.name,
          x: sp.x,
          y: 0,
          z: sp.z,
          yaw: sp.yaw,
          speed: 0,
          steer: 0,
          color: sp.color,
          driverId: null,
          hp: 300,
          maxHp: 300,
        };
        entry.targetPos.set(sp.x, 0, sp.z);
        entry.targetYaw = sp.yaw;
        entry.rig.root.position.set(sp.x, 0, sp.z);
        entry.rig.root.rotation.y = sp.yaw;
      }
    }

    if (initialPlane) {
      this.planeState = { ...initialPlane };
      this.planeTargetPos.set(initialPlane.x, initialPlane.y, initialPlane.z);
      this.planeRig.root.position.set(initialPlane.x, initialPlane.y, initialPlane.z);
      this.planeRig.root.rotation.y = initialPlane.yaw;
      this.planeRig.root.visible = initialPlane.active;
      this.pos.set(initialPlane.x, initialPlane.y, initialPlane.z);
      this.yaw = initialPlane.yaw;
    } else {
      this.pos.set(-124, PLANE_ALTITUDE, -102);
      this.yaw = -Math.PI * 0.75;
    }
    this.pitch = -0.35;
    this.vel.set(0, 0, 0);
    this.dropPhase = 'plane';
    this.vehicleId = null;
    this.pendingVehicleTransitionUntil = 0;
    this.driveCamInitialized = false;
    this.carSpeed = 0;
    this.carSteer = 0;
    this.carYaw = 0;
    this.nearbyVehicleName = null;
    this.spectatingCallsign = null;
    this.alive = true;
    this.aliveCobalt = 4;
    this.aliveEmber = 4;
    this.hp = 100;
    this.armor = 50;
    this.healthKits = 1;
    this.healing = false;
    this.healStatusText = null;
    this.healStatusTimer = 0;
    this.grenades = 2;
    this.reloading = false;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.recoilKickZ = 0;
    this.trauma = 0;
    this.hitstopTimer = 0;
    this.damageFlashAlpha = 0;
    this.hitmarkerKind = 'none';
    this.hitmarkerTimer = 0;
    this.ads = false;
    this.crouching = false;
    this.heldKeys.clear();
    this.mouseFireHeld = false;
    this.touchFireHeld = false;
    const stats = computeWeaponStats(this.loadout);
    this.ammoInMag = stats.magSize;
    this.reserveAmmo = stats.reserveAmmo;
    this.syncLocalDropAvatar();
    this.updateViewmodelVisibility();
  }

  public triggerEjectFromPlane(): void {
    if (this.mode !== 'playing' || !this.alive || this.dropPhase !== 'plane') return;
    this.dropPhase = 'freefall';
    const tailX = Math.sin(this.planeState.yaw) * 10.5;
    const tailZ = Math.cos(this.planeState.yaw) * 10.5;
    this.pos.set(this.planeState.x + tailX, this.planeState.y - 4.5, this.planeState.z + tailZ);
    this.vel.set(0, -9, 0);
    this.pitch = -0.35;
    this.callbacks.onEjectPlane();
    this.emitTelemetry();
  }

  public triggerDeployParachute(): void {
    if (this.mode !== 'playing' || !this.alive || this.dropPhase !== 'freefall') return;
    this.dropPhase = 'parachute';
    this.vel.y = Math.max(-5.8, this.vel.y);
    this.callbacks.onDeployParachute();
    this.emitTelemetry();
  }

  public applyServerDropPhase(phase: DropPhase, x?: number, y?: number, z?: number): void {
    this.dropPhase = phase;
    if (typeof x === 'number' && typeof y === 'number' && typeof z === 'number') {
      this.pos.set(x, y, z);
    }
    this.updateViewmodelVisibility();
  }

  public triggerToggleVehicle(): void {
    if (this.mode !== 'playing' || !this.alive || this.dropPhase !== 'landed') return;
    if (performance.now() < this.pendingVehicleTransitionUntil) return;
    if (this.vehicleId) {
      this.pendingVehicleTransitionUntil = performance.now() + 450;
      this.callbacks.onExitVehicle();
    } else if (this.nearbyVehicleName) {
      this.pendingVehicleTransitionUntil = performance.now() + 450;
      this.callbacks.onEnterVehicle();
    }
  }

  public applyVehicleEntered(vehicleId: string, x: number, y: number, z: number, yaw: number): void {
    this.pendingVehicleTransitionUntil = 0;
    this.vehicleId = vehicleId;
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.carYaw = yaw;
    this.yaw = yaw;
    this.carSpeed = 0;
    this.carSteer = 0;
    this.healing = false;
    this.ads = false;
    this.crouching = false;
    this.trauma = 0;
    this.hitstopTimer = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.recoilKickZ = 0;
    this.camera.fov = 75;
    this.camera.updateProjectionMatrix();
    this.healStatusText = 'DRIVING VEHICLE — [E] EXIT';
    this.healStatusTimer = 2.4;

    const veh = this.vehicles.get(vehicleId);
    if (veh) {
      veh.rig.root.position.set(x, y, z);
      veh.rig.root.rotation.y = yaw;
      veh.targetPos.set(x, y, z);
      veh.targetYaw = yaw;
    }

    const dist = 7.2;
    this.driveCamPos.set(
      THREE.MathUtils.clamp(x + Math.sin(yaw) * dist, -ARENA_HALF_SIZE + 1, ARENA_HALF_SIZE - 1),
      3.15,
      THREE.MathUtils.clamp(z + Math.cos(yaw) * dist, -ARENA_HALF_SIZE + 1, ARENA_HALF_SIZE - 1)
    );
    this.driveCamInitialized = true;
    this.updateViewmodelVisibility();
  }

  public applyVehicleExited(x: number, y: number, z: number): void {
    this.pendingVehicleTransitionUntil = 0;
    this.vehicleId = null;
    this.driveCamInitialized = false;
    this.carSpeed = 0;
    this.carSteer = 0;
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.updateViewmodelVisibility();
  }

  public setTouchMove(moveX: number, moveY: number): void {
    this.touchMoveVec.x = moveX;
    this.touchMoveVec.y = moveY;
  }

  public setTouchLook(lookDx: number, lookDy: number): void {
    const sens = this.ads ? 0.0032 : 0.0055;
    this.yaw -= lookDx * sens;
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - lookDy * sens));
  }

  public setTouchFiring(firing: boolean): void {
    this.touchFireHeld = firing;
  }

  public setTouchBraking(braking: boolean): void {
    this.touchBraking = braking;
  }

  public triggerTouchAds(): void {
    if (this.mode !== 'playing' || !this.alive || this.dropPhase !== 'landed' || this.vehicleId) {
      this.ads = false;
      return;
    }
    this.ads = !this.ads;
  }

  public triggerTouchCrouch(): void {
    if (this.mode !== 'playing' || !this.alive || this.dropPhase !== 'landed' || this.vehicleId) {
      return;
    }
    this.crouching = !this.crouching;
  }

  public triggerTouchJump(): void {
    if (this.dropPhase === 'plane') {
      this.triggerEjectFromPlane();
      return;
    }
    if (this.dropPhase === 'freefall') {
      this.triggerDeployParachute();
      return;
    }
    this.jumpBufferTimer = 0.14;
  }

  public triggerTouchReload(): void {
    this.ads = false;
    this.startReload();
  }

  public triggerTouchGrenade(): void {
    this.throwGrenade();
  }

  public triggerUseMedkit(): void {
    if (this.mode !== 'playing' || !this.alive || this.healing || this.dropPhase !== 'landed' || this.vehicleId) {
      return;
    }
    if (this.healthKits <= 0) {
      this.healStatusText = 'NO HEALTH KITS — SEARCH HOUSES';
      this.healStatusTimer = 2.0;
      return;
    }
    if (this.hp >= this.maxHp) {
      this.healStatusText = 'HP ALREADY FULL';
      this.healStatusTimer = 1.6;
      return;
    }
    this.healing = true;
    this.healStatusText = 'REGENERATING HP — STAND STILL';
    this.healStatusTimer = 0;
    soundEngine.playHealState(true);
    this.callbacks.onUseMedkit();
  }

  public applyPickupState(id: string, available: boolean): void {
    const entry = this.pickups.get(id);
    if (!entry) return;
    entry.data.available = available;
    entry.group.visible = available;
  }

  public applyAmmoRefilled(magsAdded = 2): void {
    const stats = computeWeaponStats(this.loadout);
    this.reserveAmmo = Math.min(stats.reserveAmmo, this.reserveAmmo + stats.magSize * magsAdded);
    if (this.ammoInMag === 0 && this.reserveAmmo > 0) {
      const fill = Math.min(stats.magSize, this.reserveAmmo);
      this.ammoInMag = fill;
      this.reserveAmmo -= fill;
      this.reloading = false;
    }
    soundEngine.playPickup('ammo_kit');
    this.healStatusText = '+AMMO KIT COLLECTED';
    this.healStatusTimer = 2.0;
  }

  public applyHealEvent(
    status: 'started' | 'stopped' | 'completed' | 'kit_picked',
    extra?: { healthKits?: number; hp?: number }
  ): void {
    if (typeof extra?.healthKits === 'number') {
      this.healthKits = extra.healthKits;
    }
    if (status === 'started') {
      this.healing = true;
      this.healStatusText = 'REGENERATING HP — STAND STILL';
      this.healStatusTimer = 0;
    } else if (status === 'stopped') {
      this.healing = false;
      this.healStatusText = 'HEAL STOPPED — MOVED';
      this.healStatusTimer = 2.2;
      soundEngine.playHealState(false);
    } else if (status === 'completed') {
      this.healing = false;
      if (typeof extra?.hp === 'number') this.hp = extra.hp;
      this.healStatusText = 'HP RECOVERED';
      this.healStatusTimer = 1.8;
    } else if (status === 'kit_picked') {
      soundEngine.playPickup('health_kit');
      this.healStatusText = '+1 HEALTH RECOVER KIT';
      this.healStatusTimer = 2.0;
    }
  }

  public applyServerPositionCorrection(x: number, y: number, z: number, yaw?: number): void {
    const dist = Math.hypot(x - this.pos.x, z - this.pos.z);
    const threshold = this.vehicleId ? 10.0 : 4.0;
    if (dist > threshold) {
      this.pos.set(x, y, z);
      if (typeof yaw === 'number') this.yaw = yaw;
      this.vel.set(0, 0, 0);
    }
  }

  public applyHitConfirm(headshot: boolean, killed: boolean): void {
    this.hitmarkerKind = killed ? 'kill' : headshot ? 'headshot' : 'hit';
    this.hitmarkerTimer = killed ? 0.28 : 0.16;
    soundEngine.playHitmarker(headshot || killed);
    if (killed) {
      this.hitstopTimer = 0.038;
      this.trauma = Math.min(1, this.trauma + 0.25);
    }
  }

  public applyDamaged(hp: number, armor: number): void {
    this.hp = hp;
    this.armor = armor;
    this.damageFlashAlpha = 0.65;
    this.trauma = Math.min(1, this.trauma + 0.35);
    if (hp <= 0) {
      this.alive = false;
      this.healing = false;
      this.vehicleId = null;
      this.healStatusText = null;
      this.healStatusTimer = 0;
      this.updateViewmodelVisibility();
      this.hitstopTimer = 0.05;
    }
  }

  public applyWorldExplosion(x: number, y: number, z: number, radius: number): void {
    soundEngine.playExplosion();
    const dist = Math.hypot(x - this.pos.x, y - this.pos.y, z - this.pos.z);
    if (dist < radius * 2.5) {
      const strength = Math.max(0.2, 1 - dist / (radius * 2.5));
      this.trauma = Math.min(1, this.trauma + strength * 0.75);
      this.hitstopTimer = 0.045;
    }
    this.spawnBurst(x, y + 0.5, z, 28, 0xf97316, 13);
    this.spawnBurst(x, y + 0.5, z, 18, 0x374151, 9);
  }

  public applyModuleDeformed(msg: {
    id: string;
    cellIndex: number;
    hp: number;
    deformLevel: 0 | 1 | 2 | 3;
    breached: boolean;
    dentDepth: number;
    structureHp: number;
    structureDestroyed: boolean;
    impactPoint?: Vec3;
  }): void {
    const entry = this.destructibles.get(msg.id);
    if (!entry) return;
    entry.data.hp = msg.structureHp;
    const cell = entry.data.cells[msg.cellIndex];
    const wasBreached = cell?.breached ?? false;
    if (cell) {
      cell.hp = msg.hp;
      cell.deformLevel = msg.deformLevel;
      cell.breached = msg.breached;
      cell.dentDepth = msg.dentDepth;
    }

    const pt = msg.impactPoint ?? {
      x: entry.data.x,
      y: entry.data.y + entry.data.height * 0.5,
      z: entry.data.z,
    };

    if (msg.structureDestroyed) {
      this.applyDestructibleDestroyed(msg.id);
    } else {
      updateDestructibleVisuals(entry.group, entry.data);
      entry.lastHash = `${entry.data.hp}-${entry.data.destroyed}`;
      if (msg.breached && !wasBreached) {
        soundEngine.playDestructibleCrack();
        this.spawnBurst(pt.x, pt.y, pt.z, 14, 0x9ca3af, 7.5);
        this.spawnBurst(pt.x, pt.y, pt.z, 6, 0xf59e0b, 5.5);
      } else {
        this.spawnBurst(pt.x, pt.y, pt.z, 5, 0x9ca3af, 4.2);
      }
    }
  }

  public applyDestructibleHit(id: string, hp: number, _maxHp: number): void {
    const entry = this.destructibles.get(id);
    if (!entry) return;
    entry.data.hp = hp;
    updateDestructibleVisuals(entry.group, entry.data);
    entry.lastHash = `${entry.data.hp}-${entry.data.destroyed}`;
  }

  public applyDestructibleDestroyed(id: string): void {
    const entry = this.destructibles.get(id);
    if (!entry || entry.data.destroyed) return;
    entry.data.destroyed = true;
    entry.data.hp = 0;
    for (const c of entry.data.cells) {
      c.hp = 0;
      c.breached = true;
      c.deformLevel = 3;
    }
    updateDestructibleVisuals(entry.group, entry.data);
    entry.lastHash = `${entry.data.hp}-${entry.data.destroyed}`;
    soundEngine.playDestructibleCrack();
    this.spawnBurst(
      entry.data.x,
      entry.data.y + entry.data.height * 0.5,
      entry.data.z,
      22,
      entry.data.explosive ? 0xef4444 : 0x6b7280,
      9
    );
  }

  public spawnTracer(from: Vec3, to: Vec3, team: TeamId): void {
    const start = _v1.set(from.x, from.y, from.z);
    const end = _v2.set(to.x, to.y, to.z);
    const dist = start.distanceTo(end);
    if (dist < 0.2) return;

    const geo = new THREE.CylinderGeometry(0.022, 0.022, dist, 5);
    geo.rotateX(Math.PI * 0.5);
    const mat = new THREE.MeshBasicMaterial({
      color: team === 'cobalt' ? 0x60a5fa : 0xfb7185,
      transparent: true,
      opacity: 0.78,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(start).lerp(end, 0.5);
    mesh.lookAt(end);
    this.scene.add(mesh);
    this.tracers.push({ mesh, life: 0.09 });

    this.spawnBurst(to.x, to.y, to.z, 5, 0xfbbf24, 4);
  }

  public syncMatchSnapshot(snapshot: MatchStateSnapshot): void {
    this.latestSnapshot = snapshot;
    this.aliveCobalt = snapshot.aliveCobalt;
    this.aliveEmber = snapshot.aliveEmber;

    // Sync Plane
    if (snapshot.plane) {
      this.planeState = snapshot.plane;
      this.planeTargetPos.set(snapshot.plane.x, snapshot.plane.y, snapshot.plane.z);
      this.planeRig.root.visible = snapshot.plane.active;
      this.planeRig.root.rotation.y = snapshot.plane.yaw;
    }

    // Sync Vehicles
    if (Array.isArray(snapshot.vehicles)) {
      for (const vs of snapshot.vehicles) {
        const existing = this.vehicles.get(vs.id);
        if (existing) {
          existing.data = vs;
          // If locally driving this car, client is authoritative for immediate smooth driving
          if (this.vehicleId !== vs.id) {
            existing.targetPos.set(vs.x, vs.y, vs.z);
            existing.targetYaw = vs.yaw;
          }
        }
      }
    }

    // Sync outdoor tactical destructibles (only re-apply visuals if hash changed!)
    for (const d of snapshot.destructibles) {
      const existing = this.destructibles.get(d.id);
      if (existing) {
        const nextHash = `${d.hp}-${d.destroyed}`;
        if (existing.lastHash === nextHash) continue;
        existing.lastHash = nextHash;
        existing.data.hp = d.hp;
        if (Array.isArray(d.cells)) {
          for (const cd of d.cells) {
            const cell = existing.data.cells[cd.index];
            if (cell) {
              cell.hp = cd.hp;
              cell.deformLevel = cd.deformLevel;
              cell.breached = cd.breached;
              cell.dentDepth = cd.dentDepth;
            }
          }
        }
        if (d.destroyed && !existing.data.destroyed) {
          this.applyDestructibleDestroyed(d.id);
        } else {
          updateDestructibleVisuals(existing.group, existing.data);
        }
      }
    }

    // Sync house floor pickup availability
    if (Array.isArray(snapshot.pickups)) {
      for (const kp of snapshot.pickups) {
        const entry = this.pickups.get(kp.id);
        if (entry && entry.data.available !== kp.available) {
          entry.data.available = kp.available;
          entry.group.visible = kp.available;
        }
      }
    }

    // Sync remote players & local vitals
    const activeIds = new Set<string>();
    for (const p of snapshot.players) {
      if (p.id === this.localPlayerId) {
        this.hp = p.hp;
        this.armor = p.armor;
        this.healthKits = p.healthKits;
        this.maxHealthKits = p.maxHealthKits;
        this.healing = p.healing;

        if (this.dropPhase === 'plane' && p.dropPhase !== 'plane') {
          this.dropPhase = p.dropPhase;
          this.pos.set(p.x, p.y, p.z);
        }
        if (p.vehicleId !== this.vehicleId && performance.now() >= this.pendingVehicleTransitionUntil) {
          if (p.vehicleId) {
            const veh = this.vehicles.get(p.vehicleId);
            this.applyVehicleEntered(
              p.vehicleId,
              veh?.data.x ?? p.x,
              veh?.data.y ?? 0,
              veh?.data.z ?? p.z,
              veh?.data.yaw ?? p.yaw
            );
          } else {
            this.applyVehicleExited(p.x, p.y, p.z);
          }
        }
        if (!p.alive && this.alive) {
          this.alive = false;
          this.healing = false;
          this.vehicleId = null;
          this.driveCamInitialized = false;
          this.updateViewmodelVisibility();
        }
        continue;
      }
      activeIds.add(p.id);
      this.upsertRemoteActor(p);
    }

    for (const [id, actor] of this.remoteActors.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(actor.rig.root);
        this.remoteActors.delete(id);
      }
    }
  }

  public getMinimapSnapshot(): {
    localPos: { x: number; z: number; yaw: number };
    destructibles: DestructibleStructure[];
    pickups: PickupKit[];
    vehicles: VehicleSnapshot[];
    plane: PlaneState;
    players: PlayerSnapshot[];
    localPlayerId: string | null;
    localTeam: TeamId;
  } {
    const destList: DestructibleStructure[] = [];
    for (const entry of this.destructibles.values()) destList.push(entry.data);
    const pickupList: PickupKit[] = [];
    for (const entry of this.pickups.values()) pickupList.push(entry.data);
    const vehicleList: VehicleSnapshot[] = [];
    for (const entry of this.vehicles.values()) vehicleList.push(entry.data);

    return {
      localPos: { x: this.pos.x, z: this.pos.z, yaw: this.yaw },
      destructibles: destList,
      pickups: pickupList,
      vehicles: vehicleList,
      plane: this.planeState,
      players: this.latestSnapshot?.players ?? [],
      localPlayerId: this.localPlayerId,
      localTeam: this.localTeam,
    };
  }

  private upsertRemoteActor(p: PlayerSnapshot): void {
    const key = `${p.team}-${p.loadout.chassis}-${p.loadout.finishColor}`;
    let actor = this.remoteActors.get(p.id);
    if (!actor || actor.loadoutKey !== key) {
      if (actor) this.scene.remove(actor.rig.root);
      const rig = buildOperatorGroup(p.team, p.loadout, this.textures.contactShadow);
      rig.root.position.set(p.x, p.y, p.z);
      this.scene.add(rig.root);
      actor = {
        id: p.id,
        team: p.team,
        loadoutKey: key,
        rig,
        targetPos: new THREE.Vector3(p.x, p.y, p.z),
        targetYaw: p.yaw,
        walkPhase: 0,
        animSpeed: 0,
        crouchBlend: p.crouching ? 1 : 0,
        crouching: p.crouching,
        dropPhase: p.dropPhase,
        pitch: p.pitch,
      };
      this.remoteActors.set(p.id, actor);
    }

    actor.targetPos.set(p.x, p.y, p.z);
    actor.targetYaw = p.yaw;
    actor.crouching = p.crouching;
    actor.dropPhase = p.dropPhase;
    actor.pitch = p.pitch;
    // Hide inside plane or inside vehicles
    actor.rig.root.visible = p.alive && p.dropPhase !== 'plane' && !p.vehicleId;
    actor.rig.parachute.visible = p.alive && p.dropPhase === 'parachute';
    actor.rig.telegraphBeam.visible = p.alive && p.dropPhase === 'landed' && p.telegraphing;
    actor.rig.root.scale.setScalar(PLAYER_VISUAL_SCALE);
  }

  private resetDestructiblesFromData(list: DestructibleStructure[]): void {
    for (const entry of this.destructibles.values()) {
      this.scene.remove(entry.group);
    }
    this.destructibles.clear();
    for (const item of list) {
      const group = buildDestructibleGroup(item, this.textures);
      this.scene.add(group);
      this.destructibles.set(item.id, {
        data: item,
        group,
        lastHash: `${item.hp}-${item.destroyed}`,
      });
    }
  }

  private resetPickupsFromData(list: PickupKit[]): void {
    for (const entry of this.pickups.values()) {
      this.scene.remove(entry.group);
    }
    this.pickups.clear();
    for (const item of list) {
      const group = buildPickupKitMesh(item.kind);
      group.position.set(item.x, item.y, item.z);
      group.visible = item.available;
      this.scene.add(group);
      this.pickups.set(item.id, { data: item, group });
    }
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    window.addEventListener('mousemove', this.onMouseMove);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenu);
  }

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onPointerLockChange = () => {
    const wasLocked = this.pointerLocked;
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    if (wasLocked && !this.pointerLocked) {
      this.lastPointerLockExitAt = performance.now();
    }
  };

  private onPointerLockError = () => {
    this.pointerLocked = false;
    this.lastPointerLockExitAt = performance.now();
  };

  private onWindowBlur = () => {
    this.heldKeys.clear();
    this.mouseFireHeld = false;
    this.touchFireHeld = false;
    this.ads = false;
  };

  private onVisibilityChange = () => {
    if (document.hidden) {
      this.heldKeys.clear();
      this.mouseFireHeld = false;
      this.touchFireHeld = false;
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (this.mode !== 'playing') return;

    if (e.code === 'KeyB') {
      e.preventDefault();
      this.callbacks.onQuickAction('armory');
      return;
    }
    if (e.code === 'KeyM') {
      this.callbacks.onQuickAction('mute');
      return;
    }
    if (e.code === 'KeyV' && !e.repeat) {
      this.callbacks.onQuickAction('ptt_down');
      return;
    }
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      if (this.dropPhase === 'plane') {
        this.triggerEjectFromPlane();
        return;
      }
      if (this.dropPhase === 'freefall') {
        this.triggerDeployParachute();
        return;
      }
      if (!this.vehicleId) {
        this.jumpBufferTimer = 0.14;
      }
    }
    if (e.code === 'KeyE' && !e.repeat) {
      if (this.dropPhase === 'landed') {
        this.triggerToggleVehicle();
      }
    }
    if (e.code === 'KeyF' && !e.repeat) {
      if (this.dropPhase === 'plane') {
        this.triggerEjectFromPlane();
        return;
      }
    }
    if (e.code === 'KeyR' && !e.repeat) {
      this.startReload();
    }
    if (e.code === 'KeyG' && !e.repeat) {
      this.throwGrenade();
    }
    if (e.code === 'KeyH' && !e.repeat) {
      this.triggerUseMedkit();
    }
    if (e.code === 'KeyC' && !this.vehicleId && this.dropPhase === 'landed') {
      this.crouching = !this.crouching;
    }

    this.heldKeys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.heldKeys.delete(e.code);
    if (e.code === 'KeyV') {
      this.callbacks.onQuickAction('ptt_up');
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.mode !== 'playing' || this.inputMode === 'touch') return;
    if (e.button === 0) {
      if (!this.pointerLocked && this.inputMode === 'keyboard-mouse') {
        this.requestPointerLock();
      }
      this.mouseFireHeld = true;
    } else if (e.button === 2 && this.dropPhase === 'landed' && !this.vehicleId) {
      this.ads = true;
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseFireHeld = false;
    else if (e.button === 2) this.ads = false;
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.mode === 'armory' && e.buttons === 1) {
      this.rotateArmory(e.movementX * 0.01, e.movementY * 0.008);
      return;
    }
    if (this.mode !== 'playing') return;
    if (this.pointerLocked) {
      const sens = this.ads ? 0.0014 : 0.0022;
      this.yaw -= e.movementX * sens;
      this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - e.movementY * sens));
    }
  };

  private startReload(): void {
    if (this.dropPhase !== 'landed' || this.vehicleId) return;
    const stats = computeWeaponStats(this.loadout);
    if (this.reloading || this.ammoInMag >= stats.magSize || this.reserveAmmo <= 0) return;
    this.reloading = true;
    this.reloadTimer = stats.reloadTimeSec;
    soundEngine.playReload();
  }

  private throwGrenade(): void {
    if (!this.alive || this.dropPhase !== 'landed' || this.vehicleId || this.grenades <= 0) return;
    this.grenades -= 1;
    _euler.set(this.pitch, this.yaw, 0, 'YXZ');
    _v1.set(0, 0, -1).applyEuler(_euler).normalize();
    this.callbacks.onThrowGrenade({ x: _v1.x, y: _v1.y, z: _v1.z });
    soundEngine.playReload();
  }

  private tryFireWeapon(): void {
    if (!this.alive || this.dropPhase !== 'landed' || this.vehicleId || this.reloading || this.fireCooldown > 0) {
      return;
    }
    if (this.ammoInMag <= 0) {
      this.startReload();
      return;
    }

    const stats = computeWeaponStats(this.loadout);
    this.ammoInMag -= 1;
    this.fireCooldown = stats.fireIntervalSec;
    this.recoilPitch = Math.min(0.16, this.recoilPitch + stats.recoilPerShot);
    this.recoilYaw = THREE.MathUtils.clamp(
      this.recoilYaw + (Math.random() - 0.5) * 2 * stats.recoilHorizontal,
      -0.06,
      0.06
    );
    this.recoilKickZ = 0.085;
    this.trauma = Math.min(1, this.trauma + 0.12);
    this.muzzleFlashMesh.visible = true;
    this.muzzleFlashMesh.rotation.z = Math.random() * Math.PI;
    this.muzzleFlashTimer = 0.04;

    soundEngine.playShot(this.loadout.chassis, stats.suppressed);

    const spread = stats.spreadRad * (this.ads ? stats.adsSpreadMultiplier : 1);
    _euler.set(
      this.pitch + this.recoilPitch + (Math.random() - 0.5) * spread,
      this.yaw + this.recoilYaw + (Math.random() - 0.5) * spread,
      0,
      'YXZ'
    );
    _v1.set(0, 0, -1).applyEuler(_euler).normalize();

    const eyeY = this.pos.y + (this.crouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT);
    const origin: Vec3 = { x: this.pos.x, y: eyeY, z: this.pos.z };
    const dir: Vec3 = { x: _v1.x, y: _v1.y, z: _v1.z };

    const destList = Array.from(this.destructibles.values()).map((e) => e.data);
    const localWorldHit = raycastArenaWorld(origin, dir, stats.maxRange, destList);
    const reportedRange = localWorldHit ? localWorldHit.distance : stats.maxRange * 0.7;

    if (localWorldHit) {
      const impactX = origin.x + dir.x * localWorldHit.distance;
      const impactY = origin.y + dir.y * localWorldHit.distance;
      const impactZ = origin.z + dir.z * localWorldHit.distance;
      this.spawnBurst(impactX, impactY, impactZ, 4, 0xf59e0b, 3.5);
    }

    this.callbacks.onFireShot(origin, dir, reportedRange);

    if (this.ammoInMag === 0 && this.reserveAmmo > 0) {
      this.startReload();
    }
  }

  private spawnBurst(x: number, y: number, z: number, count: number, colorHex: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particleCount;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = (Math.random() - 0.5) * speed * 1.6;
      p.vy = Math.random() * speed + 1.5;
      p.vz = (Math.random() - 0.5) * speed * 1.6;
      p.scale = 0.7 + Math.random() * 1.1;
      p.maxLife = 0.45 + Math.random() * 0.45;
      p.life = p.maxLife;
      p.gravity = 16;
      p.colorHex = colorHex;
    }
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTimeMs) / 1000;
    this.lastTimeMs = now;
    const dt = Math.min(rawDt, this.isSoftwareGl ? 0.12 : 0.05);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
    } else {
      this.stepSimulation(dt);
    }

    this.stepEffects(dt);
    this.stepWorldActors(dt);
    this.renderModeCamera(dt);
    this.skyDome.position.copy(this.camera.position);

    // Keep shadow frustum centered near camera focus
    if (!this.isSoftwareGl) {
      const snapX = Math.round(this.pos.x / 4) * 4;
      const snapZ = Math.round(this.pos.z / 4) * 4;
      this.keyLight.target.position.set(snapX, 0, snapZ);
      this.keyLight.position.set(snapX + 75, 110, snapZ + 52);
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  }

  private stepSimulation(dt: number): void {
    if (this.mode !== 'playing') return;

    // Arrow look fallback works in every phase (plane, chute, driving, spectating)
    const turnSpeed = 2.1;
    if (this.heldKeys.has('ArrowLeft')) this.yaw += turnSpeed * dt;
    if (this.heldKeys.has('ArrowRight')) this.yaw -= turnSpeed * dt;
    if (this.heldKeys.has('ArrowUp')) this.pitch = Math.min(1.42, this.pitch + 1.5 * dt);
    if (this.heldKeys.has('ArrowDown')) this.pitch = Math.max(-1.42, this.pitch - 1.5 * dt);

    // Eliminated Spectator Mode (No Respawn!)
    if (!this.alive) {
      const teammates = (this.latestSnapshot?.players ?? []).filter(
        (p) => p.alive && p.team === this.localTeam && p.id !== this.localPlayerId
      );
      const target = teammates[0];
      if (target) {
        this.spectatingCallsign = target.callsign;
        this.spectatorPos.lerp(_v1.set(target.x, target.y, target.z), 1 - Math.exp(-8 * dt));
      } else {
        this.spectatingCallsign = null;
      }
      return;
    }

    // Poll Gamepad
    let gpMoveX = 0;
    let gpMoveY = 0;
    let gpFire = false;
    const pads = navigator.getGamepads?.() ?? [];
    for (const pad of pads) {
      if (!pad) continue;
      if (Math.abs(pad.axes[0] ?? 0) > 0.15) gpMoveX = pad.axes[0];
      if (Math.abs(pad.axes[1] ?? 0) > 0.15) gpMoveY = pad.axes[1];
      if (Math.abs(pad.axes[2] ?? 0) > 0.15) this.yaw -= pad.axes[2] * 2.4 * dt;
      if (Math.abs(pad.axes[3] ?? 0) > 0.15) {
        this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - pad.axes[3] * 1.9 * dt));
      }
      if (pad.buttons[7]?.pressed) gpFire = true;
      if (pad.buttons[6]?.pressed) this.ads = true;
      if (pad.buttons[0]?.pressed) this.triggerTouchJump();
      break;
    }

    // Read directional input
    let forward = 0;
    let strafe = 0;
    if (this.heldKeys.has('KeyW')) forward += 1;
    if (this.heldKeys.has('KeyS')) forward -= 1;
    if (this.heldKeys.has('KeyD')) strafe += 1;
    if (this.heldKeys.has('KeyA')) strafe -= 1;

    forward -= this.touchMoveVec.y + gpMoveY;
    strafe += this.touchMoveVec.x + gpMoveX;
    const inLen = Math.hypot(forward, strafe);
    if (inLen > 1) {
      forward /= inLen;
      strafe /= inLen;
    }

    // PHASE 1: Aboard Drop Plane
    if (this.dropPhase === 'plane') {
      this.pos.lerp(this.planeTargetPos, 1 - Math.exp(-12 * dt));
      this.vel.set(0, 0, 0);
      this.syncToServer(dt);
      return;
    }

    // PHASE 2 & 3: Skydiving Freefall & Parachute Glide
    if (this.dropPhase === 'freefall' || this.dropPhase === 'parachute') {
      if (this.dropPhase === 'freefall' && this.pos.y <= 24) {
        this.dropPhase = 'parachute';
        this.callbacks.onDeployParachute();
      }
      const maxFall = this.dropPhase === 'freefall' ? 26.0 : 10.5;
      const fallAccel = this.dropPhase === 'freefall' ? 24.0 : 26.0;
      this.vel.y = Math.max(-maxFall, this.vel.y - fallAccel * dt);

      const glideSpeed = this.dropPhase === 'freefall' ? 11.5 : 13.0;
      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);
      const wishX = (-sinY * forward + cosY * strafe) * glideSpeed;
      const wishZ = (-cosY * forward - sinY * strafe) * glideSpeed;
      const accel = 1 - Math.exp(-5.5 * dt);
      this.vel.x = THREE.MathUtils.lerp(this.vel.x, wishX, accel);
      this.vel.z = THREE.MathUtils.lerp(this.vel.z, wishZ, accel);

      this.pos.x = THREE.MathUtils.clamp(this.pos.x + this.vel.x * dt, -ARENA_HALF_SIZE + 2, ARENA_HALF_SIZE - 2);
      this.pos.z = THREE.MathUtils.clamp(this.pos.z + this.vel.z * dt, -ARENA_HALF_SIZE + 2, ARENA_HALF_SIZE - 2);
      this.pos.y += this.vel.y * dt;

      const groundH = groundHeightAt(this.pos.x, this.pos.z, STATIC_OBSTACLES, this.pos.y);
      if (this.pos.y <= groundH) {
        this.pos.y = groundH;
        this.vel.set(0, 0, 0);
        this.grounded = true;
        this.dropPhase = 'landed';
        this.pitch = 0;
        this.updateViewmodelVisibility();
        soundEngine.playFootstep();
      }
      this.syncToServer(dt);
      return;
    }

    // PHASE 4A: Driving a Vehicle
    if (this.vehicleId) {
      const veh = this.vehicles.get(this.vehicleId);
      const maxForward = 23.0;
      const maxReverse = -10.5;
      const braking = this.heldKeys.has('Space') || this.touchBraking;

      if (braking) {
        this.carSpeed = THREE.MathUtils.damp(this.carSpeed, 0, 7.5, dt);
      } else if (Math.abs(forward) > 0.08) {
        const accelRate = forward > 0 ? 15.5 : 18.0;
        this.carSpeed = THREE.MathUtils.clamp(this.carSpeed + forward * accelRate * dt, maxReverse, maxForward);
      } else {
        this.carSpeed = THREE.MathUtils.damp(this.carSpeed, 0, 2.2, dt);
      }

      const targetSteer = -strafe * 0.45;
      this.carSteer = THREE.MathUtils.damp(this.carSteer, targetSteer, 9, dt);
      if (Math.abs(this.carSpeed) > 0.4) {
        const dirSign = this.carSpeed >= 0 ? 1 : -1;
        const turnFactor = Math.min(1, Math.abs(this.carSpeed) / 7.5);
        this.carYaw += this.carSteer * dirSign * turnFactor * 3.4 * dt;
      }

      const nextX = this.pos.x - Math.sin(this.carYaw) * this.carSpeed * dt;
      const nextZ = this.pos.z - Math.cos(this.carYaw) * this.carSpeed * dt;
      const destList = Array.from(this.destructibles.values()).map((e) => e.data);
      const resolved = resolveHorizontalCollision(nextX, 0, nextZ, 1.35, destList);
      if (Math.hypot(resolved.x - nextX, resolved.z - nextZ) > 0.22) {
        this.carSpeed *= 0.35; // Bump impact slows vehicle smoothly
      }

      this.pos.x = THREE.MathUtils.clamp(resolved.x, -ARENA_HALF_SIZE + 2, ARENA_HALF_SIZE - 2);
      this.pos.z = THREE.MathUtils.clamp(resolved.z, -ARENA_HALF_SIZE + 2, ARENA_HALF_SIZE - 2);
      this.pos.y = 0;

      if (veh) {
        veh.rig.root.position.copy(this.pos);
        veh.rig.root.rotation.y = this.carYaw;
        const wheelSpin = (this.carSpeed * dt) / 0.4;
        for (let w = 0; w < veh.rig.wheels.length; w++) {
          veh.rig.wheels[w].rotation.x -= wheelSpin;
          if (w < 2) veh.rig.wheels[w].rotation.y = this.carSteer * 0.7;
        }
      }

      this.nearbyVehicleName = null;
      this.syncToServer(dt);
      return;
    }

    // PHASE 4B: On-Foot Tactical Combat
    const stats = computeWeaponStats(this.loadout);
    const sprinting =
      (this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight')) && forward > 0.2 && !this.ads;
    const baseSpeed = this.crouching ? 4.3 : sprinting ? 9.4 : this.ads ? 4.9 : 7.0;
    const speed = baseSpeed * stats.moveSpeedMultiplier;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const wishX = (-sinY * forward + cosY * strafe) * speed;
    const wishZ = (-cosY * forward - sinY * strafe) * speed;

    const accel = 1 - Math.exp(-15 * dt);
    this.vel.x = THREE.MathUtils.lerp(this.vel.x, wishX, accel);
    this.vel.z = THREE.MathUtils.lerp(this.vel.z, wishZ, accel);

    if (this.grounded) this.coyoteTimer = 0.1;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
      if (this.coyoteTimer > 0) {
        this.vel.y = 7.2;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
      }
    }

    if (!this.heldKeys.has('Space') && this.vel.y > 2.8) {
      this.vel.y *= Math.pow(0.45, dt * 8);
    }

    this.vel.y -= 21.0 * dt;
    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.pos.z += this.vel.z * dt;

    const destList = Array.from(this.destructibles.values()).map((e) => e.data);
    const resolved = resolveHorizontalCollision(this.pos.x, this.pos.y, this.pos.z, PLAYER_RADIUS, destList);
    this.pos.x = THREE.MathUtils.clamp(resolved.x, -ARENA_HALF_SIZE + 1, ARENA_HALF_SIZE - 1);
    this.pos.z = THREE.MathUtils.clamp(resolved.z, -ARENA_HALF_SIZE + 1, ARENA_HALF_SIZE - 1);

    const groundH = groundHeightAt(this.pos.x, this.pos.z, STATIC_OBSTACLES, this.pos.y);
    if (this.pos.y <= groundH) {
      this.pos.y = groundH;
      this.vel.y = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // Detect nearby unmanned vehicle for [E] prompt
    let closestCar: string | null = null;
    let bestCarDist = 4.6;
    for (const v of this.vehicles.values()) {
      if (v.data.driverId !== null || v.data.hp <= 0) continue;
      const d = Math.hypot(v.data.x - this.pos.x, v.data.z - this.pos.z);
      if (d < bestCarDist) {
        bestCarDist = d;
        closestCar = v.data.name;
      }
    }
    this.nearbyVehicleName = closestCar;

    // Health Recover Kit interruption on movement
    const moveKeyHeld =
      this.heldKeys.has('KeyW') ||
      this.heldKeys.has('KeyA') ||
      this.heldKeys.has('KeyS') ||
      this.heldKeys.has('KeyD') ||
      this.heldKeys.has('Space');
    const stickMoving =
      Math.hypot(this.touchMoveVec.x, this.touchMoveVec.y) > 0.1 ||
      Math.hypot(gpMoveX, gpMoveY) > 0.15;
    const bodyMoving = Math.hypot(this.vel.x, this.vel.z) > 0.35 || !this.grounded;
    if (this.healing && (moveKeyHeld || stickMoving || bodyMoving)) {
      this.healing = false;
      this.healStatusText = 'HEAL STOPPED — MOVED';
      this.healStatusTimer = 2.2;
      soundEngine.playHealState(false);
    } else if (this.healing) {
      this.hp = Math.min(this.maxHp, this.hp + 25 * dt);
      if (this.hp >= this.maxHp) {
        this.hp = this.maxHp;
        this.healing = false;
        this.healStatusText = 'HP RECOVERED';
        this.healStatusTimer = 1.8;
      }
    }

    // Distance-synced footsteps
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && horizSpeed > 1.2) {
      this.footstepAccum += horizSpeed * dt;
      if (this.footstepAccum >= 2.0) {
        this.footstepAccum = 0;
        soundEngine.playFootstep();
      }
    }

    // Reload & firing
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        const needed = stats.magSize - this.ammoInMag;
        const transfer = Math.min(needed, this.reserveAmmo);
        this.ammoInMag += transfer;
        this.reserveAmmo -= transfer;
      }
    }

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.recoilPitch = THREE.MathUtils.damp(this.recoilPitch, 0, 12, dt);
    this.recoilYaw = THREE.MathUtils.damp(this.recoilYaw, 0, 14, dt);
    this.recoilKickZ = THREE.MathUtils.damp(this.recoilKickZ, 0, 16, dt);

    if (this.mouseFireHeld || this.touchFireHeld || gpFire || this.heldKeys.has('KeyF')) {
      this.tryFireWeapon();
    }

    this.syncToServer(dt);
  }

  private syncToServer(dt: number): void {
    this.netSyncAccum += dt;
    if (this.netSyncAccum >= 0.05) {
      this.netSyncAccum = 0;
      this.callbacks.onSendPlayerState({
        x: this.pos.x,
        y: this.pos.y,
        z: this.pos.z,
        yaw: this.yaw,
        pitch: this.pitch,
        crouching: this.crouching,
        ads: this.ads,
        dropPhase: this.dropPhase,
        vehicleId: this.vehicleId,
        carYaw: this.vehicleId ? this.carYaw : undefined,
        carSpeed: this.vehicleId ? this.carSpeed : undefined,
        carSteer: this.vehicleId ? this.carSteer : undefined,
      });
    }
  }

  private stepEffects(dt: number): void {
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - dt * 1.6);
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.hitmarkerKind = 'none';
    }
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) this.muzzleFlashMesh.visible = false;
    }

    let dirty = false;
    for (let i = 0; i < this.particleCount; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.08) {
        p.y = 0.08;
        p.vy *= -0.3;
      }
      const s = p.scale * (p.life / p.maxLife);
      _mat4.makeScale(s, s, s);
      _mat4.setPosition(p.x, p.y, p.z);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _color.setHex(p.colorHex));
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.mesh);
        tr.mesh.geometry.dispose();
        (tr.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      }
    }

    if (this.healStatusTimer > 0) {
      this.healStatusTimer = Math.max(0, this.healStatusTimer - dt);
      if (this.healStatusTimer === 0 && !this.healing) {
        this.healStatusText = null;
      }
    }
    const nowSec = this.lastTimeMs * 0.001;
    for (const entry of this.pickups.values()) {
      if (!entry.data.available) continue;
      const body = entry.group.getObjectByName('kitBody');
      if (body) {
        body.rotation.y += dt * 1.4;
        body.position.y = 0.38 + Math.sin(nowSec * 3.0 + entry.data.x) * 0.07;
      }
    }

    this.telemetryAccum += dt;
    if (this.telemetryAccum >= 0.065) {
      this.telemetryAccum = 0;
      this.emitTelemetry();
    }
  }

  private emitTelemetry(): void {
    const stats = computeWeaponStats(this.loadout);
    let aimTargetName: string | null = null;
    let aimTargetHpPct: number | null = null;

    if (this.mode === 'playing' && this.alive && this.dropPhase === 'landed' && !this.vehicleId) {
      _euler.set(this.pitch, this.yaw, 0, 'YXZ');
      _v1.set(0, 0, -1).applyEuler(_euler).normalize();
      const eyeY = this.pos.y + (this.crouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT);
      const destList = Array.from(this.destructibles.values()).map((e) => e.data);
      const hit = raycastArenaWorld(
        { x: this.pos.x, y: eyeY, z: this.pos.z },
        { x: _v1.x, y: _v1.y, z: _v1.z },
        65,
        destList
      );
      if (hit?.hitType === 'destructible' && hit.destructibleId) {
        const entry = this.destructibles.get(hit.destructibleId);
        if (entry) {
          const cell = hit.cellIndex !== undefined ? entry.data.cells[hit.cellIndex] : undefined;
          const segSuffix = entry.data.cells.length > 1 && cell ? ` [SEG ${cell.index + 1}]` : '';
          aimTargetName = `${entry.data.zone} // ${entry.data.kind.replace('_', ' ').toUpperCase()}${segSuffix}`;
          aimTargetHpPct = cell
            ? Math.round((cell.hp / cell.maxHp) * 100)
            : Math.round((entry.data.hp / entry.data.maxHp) * 100);
        }
      }
    }

    const moveFactor = Math.min(1, Math.hypot(this.vel.x, this.vel.z) / 8);
    const spreadPx = Math.round((this.ads ? 6 : 12) + moveFactor * 10 + this.recoilKickZ * 180);
    const activeVeh = this.vehicleId ? this.vehicles.get(this.vehicleId)?.data : null;

    this.callbacks.onTelemetry({
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      armor: Math.round(this.armor),
      maxArmor: this.maxArmor,
      healthKits: this.healthKits,
      maxHealthKits: this.maxHealthKits,
      healing: this.healing,
      healStatusText: this.healing ? 'REGENERATING HP — STAND STILL' : this.healStatusText,
      ammoInMag: this.ammoInMag,
      magSize: stats.magSize,
      reserveAmmo: this.reserveAmmo,
      reloading: this.reloading,
      reloadProgress: this.reloading ? 1 - Math.max(0, this.reloadTimer) / stats.reloadTimeSec : 0,
      grenades: this.grenades,
      ads: this.ads,
      crouching: this.crouching,
      alive: this.alive,
      dropPhase: this.dropPhase,
      altitude: Math.max(0, Math.round(this.pos.y)),
      vehicleId: this.vehicleId,
      vehicleName: activeVeh?.name ?? null,
      vehicleSpeedKmh: Math.round(Math.abs(this.carSpeed) * 3.6),
      vehicleHp: activeVeh?.hp ?? 0,
      nearbyVehicleName: this.nearbyVehicleName,
      aliveCobalt: this.aliveCobalt,
      aliveEmber: this.aliveEmber,
      spectatingCallsign: this.spectatingCallsign,
      aimTargetName,
      aimTargetHpPct,
      crosshairSpreadPx: spreadPx,
      hitmarkerKind: this.hitmarkerKind,
      damageFlashAlpha: this.damageFlashAlpha,
      pointerLocked: this.pointerLocked,
    });
  }

  private stepWorldActors(dt: number): void {
    const smooth = 1 - Math.exp(-14 * dt);

    // Smooth plane glide + spin 4 propellers
    if (this.planeRig.root.visible) {
      this.planeRig.root.position.lerp(this.planeTargetPos, smooth);
      for (const prop of this.planeRig.propellers) {
        prop.rotation.z += dt * 36;
      }
    }

    // Remote vehicles interpolation
    for (const v of this.vehicles.values()) {
      if (this.vehicleId === v.data.id) continue;
      v.rig.root.position.lerp(v.targetPos, smooth);
      let diff = v.targetYaw - v.rig.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      v.rig.root.rotation.y += diff * smooth;
      if (Math.abs(v.data.speed) > 0.3) {
        const spin = (v.data.speed * dt) / 0.4;
        for (const w of v.rig.wheels) w.rotation.x -= spin;
      }
    }

    // Remote operators with flexible joint articulation
    const timeSec = this.lastTimeMs * 0.001;
    const safeDt = Math.max(0.001, dt);
    for (const actor of this.remoteActors.values()) {
      const prevX = actor.rig.root.position.x;
      const prevZ = actor.rig.root.position.z;
      actor.rig.root.position.lerp(actor.targetPos, smooth);
      const moved = Math.hypot(actor.rig.root.position.x - prevX, actor.rig.root.position.z - prevZ);
      const instSpeed = Math.min(12, moved / safeDt);
      actor.animSpeed = THREE.MathUtils.damp(actor.animSpeed, instSpeed, 11, dt);
      actor.crouchBlend = THREE.MathUtils.damp(actor.crouchBlend, actor.crouching ? 1 : 0, 12, dt);

      if (actor.animSpeed > 0.22) {
        actor.walkPhase += Math.max(moved * 3.1, actor.animSpeed * dt * 1.85);
      }

      this.animateOperatorRig(actor.rig, {
        speed: actor.animSpeed,
        walkPhase: actor.walkPhase,
        crouchBlend: actor.crouchBlend,
        pitch: actor.pitch,
        dropPhase: actor.dropPhase,
        timeSec,
      });

      let diff = actor.targetYaw - actor.rig.root.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      actor.rig.root.rotation.y += diff * smooth;
    }

    // Local skydiving/parachute third-person avatar
    if (this.localDropRig) {
      const showLocalDrop =
        this.mode === 'playing' &&
        this.alive &&
        (this.dropPhase === 'freefall' || this.dropPhase === 'parachute');
      this.localDropRig.root.visible = showLocalDrop;
      if (showLocalDrop) {
        this.localDropRig.root.position.copy(this.pos);
        this.localDropRig.root.rotation.set(0, this.yaw, 0);
        this.localDropRig.parachute.visible = this.dropPhase === 'parachute';
        this.animateOperatorRig(this.localDropRig, {
          speed: Math.hypot(this.vel.x, this.vel.z),
          walkPhase: 0,
          crouchBlend: 0,
          pitch: this.pitch,
          dropPhase: this.dropPhase,
          timeSec,
        });
      }
    }
  }

  private animateOperatorRig(
    rig: OperatorRig,
    params: {
      speed: number;
      walkPhase: number;
      crouchBlend: number;
      pitch: number;
      dropPhase: DropPhase;
      timeSec: number;
    }
  ): void {
    const { speed, walkPhase, crouchBlend, pitch, dropPhase, timeSec } = params;

    if (dropPhase === 'freefall') {
      rig.weaponMount.visible = false;
      rig.pelvisPivot.position.set(0, 0.92, 0);
      rig.pelvisPivot.rotation.set(-1.26, 0, Math.sin(timeSec * 2.8) * 0.08);
      rig.torsoPivot.rotation.set(0.28, Math.sin(timeSec * 2.1) * 0.06, 0);
      rig.head.rotation.set(0.46, 0, 0);

      // Spread-eagle skydiving limbs with flexible aerodynamic knee & elbow bend
      const flutter = Math.sin(timeSec * 8.5) * 0.08;
      rig.leftShoulderPivot.rotation.set(0.28, 0.15, -1.18 + flutter);
      rig.leftElbowPivot.rotation.set(0.72, 0, 0);
      rig.rightShoulderPivot.rotation.set(0.28, -0.15, 1.18 - flutter);
      rig.rightElbowPivot.rotation.set(0.72, 0, 0);

      rig.leftHipPivot.rotation.set(-0.34 + flutter * 0.6, 0, -0.16);
      rig.leftKneePivot.rotation.set(-0.76, 0, 0);
      rig.leftAnklePivot.rotation.set(-0.35, 0, 0);

      rig.rightHipPivot.rotation.set(-0.34 - flutter * 0.6, 0, 0.16);
      rig.rightKneePivot.rotation.set(-0.76, 0, 0);
      rig.rightAnklePivot.rotation.set(-0.35, 0, 0);
      return;
    }

    if (dropPhase === 'parachute') {
      rig.weaponMount.visible = false;
      const swayX = Math.sin(timeSec * 1.9) * 0.05;
      const swayZ = Math.cos(timeSec * 1.4) * 0.06;
      rig.pelvisPivot.position.set(0, 0.88, 0);
      rig.pelvisPivot.rotation.set(0.08 + swayX, 0, swayZ);
      rig.torsoPivot.rotation.set(-0.08, 0, 0);
      rig.head.rotation.set(-0.18 + pitch * 0.35, 0, 0);

      // Arms raised gripping front parachute risers
      rig.leftShoulderPivot.rotation.set(2.12, 0.18, -0.28);
      rig.leftElbowPivot.rotation.set(0.68, 0, 0);
      rig.rightShoulderPivot.rotation.set(2.12, -0.18, 0.28);
      rig.rightElbowPivot.rotation.set(0.68, 0, 0);

      // Suspended legs dangling flexibly
      const legSway = Math.sin(timeSec * 2.2) * 0.09;
      rig.leftHipPivot.rotation.set(0.22 + legSway, 0, -0.05);
      rig.leftKneePivot.rotation.set(-0.48, 0, 0);
      rig.leftAnklePivot.rotation.set(-0.22, 0, 0);

      rig.rightHipPivot.rotation.set(0.14 - legSway, 0, 0.05);
      rig.rightKneePivot.rotation.set(-0.36, 0, 0);
      rig.rightAnklePivot.rotation.set(-0.18, 0, 0);
      return;
    }

    // Landed tactical locomotion (idle, walk, sprint, crouch, aim)
    rig.weaponMount.visible = true;
    const speedNorm = THREE.MathUtils.clamp(speed / 7.8, 0, 1.15);
    const sprintBlend = THREE.MathUtils.clamp((speed - 5.4) / 3.0, 0, 1);
    const crouch = THREE.MathUtils.clamp(crouchBlend, 0, 1);
    const breath = Math.sin(timeSec * 2.3) * 0.014;
    const strideBob = Math.abs(Math.cos(walkPhase)) * 0.048 * speedNorm;

    rig.pelvisPivot.position.set(
      0,
      0.88 - 0.31 * crouch - strideBob + breath * 0.25,
      0
    );
    rig.pelvisPivot.rotation.set(
      0,
      Math.sin(walkPhase) * 0.09 * speedNorm,
      Math.cos(walkPhase) * 0.03 * speedNorm
    );

    const torsoLean =
      -0.06 - 0.19 * sprintBlend - 0.24 * crouch + THREE.MathUtils.clamp(pitch, -0.7, 0.7) * 0.38 + breath;
    rig.torsoPivot.rotation.set(
      torsoLean,
      -Math.sin(walkPhase) * 0.14 * speedNorm - 0.12 * (1 - sprintBlend),
      0
    );
    rig.head.rotation.set(
      THREE.MathUtils.clamp(pitch, -0.7, 0.7) * 0.52 + 0.16 * crouch + 0.12 * sprintBlend,
      Math.sin(walkPhase) * 0.04 * speedNorm,
      0
    );

    // Weapon follows slight stride bounce and sprint cant
    rig.weaponMount.position.set(
      0.16 - 0.06 * sprintBlend,
      0.23 - 0.02 * crouch + Math.sin(walkPhase * 2) * 0.012 * speedNorm,
      -0.22
    );
    rig.weaponMount.rotation.set(
      THREE.MathUtils.clamp(pitch, -0.7, 0.7) * 0.45 - 0.22 * sprintBlend,
      0.28 * sprintBlend,
      -0.24 * sprintBlend
    );

    // Articulated Hip -> Knee -> Ankle locomotion cycle
    const applyLegPose = (
      hip: THREE.Group,
      knee: THREE.Group,
      ankle: THREE.Group,
      phase: number,
      side: -1 | 1
    ) => {
      const swing = Math.sin(phase);
      const strideHip = swing * (0.66 * speedNorm);
      const hipX = strideHip + crouch * 0.86 + (speedNorm < 0.05 ? side * 0.04 : 0);

      // Knee bends ONLY backward (negative rotation.x) during swing recovery & crouch
      const swingKnee = Math.max(0, Math.sin(phase + 0.78)) * (0.94 * speedNorm);
      const stanceFlex = 0.08 + Math.max(0, -Math.cos(phase)) * 0.12 * speedNorm;
      const kneeX = -(swingKnee + stanceFlex + crouch * 1.46);

      // Ankle keeps boot sole natural on ground & flexes on push-off
      const ankleX = -hipX * 0.36 - kneeX * 0.56 - crouch * 0.16;

      hip.rotation.set(hipX, 0, side * 0.035);
      knee.rotation.set(kneeX, 0, 0);
      ankle.rotation.set(ankleX, 0, 0);
    };

    applyLegPose(rig.leftHipPivot, rig.leftKneePivot, rig.leftAnklePivot, walkPhase, -1);
    applyLegPose(rig.rightHipPivot, rig.rightKneePivot, rig.rightAnklePivot, walkPhase + Math.PI, 1);

    // Articulated Shoulders & Elbows gripping rifle or pumping during sprint
    const armSwing = Math.sin(walkPhase) * 0.34 * sprintBlend;
    const aimTilt = THREE.MathUtils.clamp(pitch, -0.7, 0.7) * 0.36;

    rig.rightShoulderPivot.rotation.set(
      0.58 + aimTilt - armSwing * 0.65,
      -0.08,
      0.08
    );
    rig.rightElbowPivot.rotation.set(
      1.18 - 0.15 * sprintBlend + Math.sin(walkPhase * 2) * 0.05 * speedNorm,
      0,
      0
    );

    rig.leftShoulderPivot.rotation.set(
      0.76 + aimTilt + armSwing,
      -0.34 + 0.18 * sprintBlend,
      -0.16
    );
    rig.leftElbowPivot.rotation.set(
      1.04 + 0.25 * sprintBlend - Math.sin(walkPhase * 2) * 0.05 * speedNorm,
      0,
      0
    );
  }

  private renderModeCamera(dt: number): void {
    if (this.mode === 'title') {
      this.titlePanTime += dt * 0.14;
      const radius = 64;
      const angle = 0.55 + this.titlePanTime;
      this.camera.position.set(
        Math.cos(angle) * radius,
        24 + Math.sin(this.titlePanTime * 0.7) * 2.5,
        Math.sin(angle) * radius
      );
      this.camera.lookAt(-12, 5, 6);
      return;
    }

    if (this.mode === 'armory') {
      this.armoryYaw += dt * 0.32;
      if (this.armoryWeapon) {
        this.armoryWeapon.rotation.y = this.armoryYaw;
        this.armoryWeapon.rotation.x = this.armoryPitch;
      }
      this.camera.position.set(0.15, 120.45, 2.25);
      this.camera.lookAt(0, 120.05, 0);
      return;
    }

    // Eliminated Spectator Camera
    if (!this.alive) {
      const camDist = 4.9;
      const lookYaw = this.yaw;
      const camX = this.spectatorPos.x + Math.sin(lookYaw) * camDist;
      const camZ = this.spectatorPos.z + Math.cos(lookYaw) * camDist;
      this.camera.position.set(camX, this.spectatorPos.y + 2.35, camZ);
      this.camera.lookAt(this.spectatorPos.x, this.spectatorPos.y + 0.85, this.spectatorPos.z);
      return;
    }

    // Plane Drop Camera (cinematic follow behind/above cargo plane)
    if (this.dropPhase === 'plane') {
      const pPos = this.planeRig.root.position;
      const followYaw = this.planeState.yaw;
      const bx = Math.sin(followYaw) * 22;
      const bz = Math.cos(followYaw) * 22;
      this.camera.position.set(pPos.x + bx, pPos.y + 7.5, pPos.z + bz);
      this.camera.lookAt(pPos.x - bx * 0.4, pPos.y - 12, pPos.z - bz * 0.4);
      return;
    }

    // Freefall / Parachute Third-Person Camera
    if (this.dropPhase === 'freefall' || this.dropPhase === 'parachute') {
      const dist = this.dropPhase === 'parachute' ? 3.9 : 3.1;
      const heightOff = this.dropPhase === 'parachute' ? 2.15 : 1.25;
      const camX = this.pos.x + Math.sin(this.yaw) * dist;
      const camZ = this.pos.z + Math.cos(this.yaw) * dist;
      this.camera.position.set(camX, this.pos.y + heightOff, camZ);
      this.camera.lookAt(
        this.pos.x - Math.sin(this.yaw) * 3.5,
        this.pos.y + 0.65 + Math.sin(this.pitch) * 3.5,
        this.pos.z - Math.cos(this.yaw) * 3.5
      );
      return;
    }

    // Driving Vehicle Third-Person Chase Camera (smooth damped follow, never inside cabin)
    if (this.vehicleId) {
      const chaseYaw = this.carYaw;
      const dist = 7.2;
      const desiredX = THREE.MathUtils.clamp(
        this.pos.x + Math.sin(chaseYaw) * dist,
        -ARENA_HALF_SIZE + 1,
        ARENA_HALF_SIZE - 1
      );
      const desiredZ = THREE.MathUtils.clamp(
        this.pos.z + Math.cos(chaseYaw) * dist,
        -ARENA_HALF_SIZE + 1,
        ARENA_HALF_SIZE - 1
      );
      const desiredY = 3.15;
      if (!this.driveCamInitialized) {
        this.driveCamPos.set(desiredX, desiredY, desiredZ);
        this.driveCamInitialized = true;
      } else {
        const camFollow = 1 - Math.exp(-14 * dt);
        this.driveCamPos.lerp(_v1.set(desiredX, desiredY, desiredZ), camFollow);
      }
      this.camera.position.copy(this.driveCamPos);
      this.camera.lookAt(
        this.pos.x - Math.sin(chaseYaw) * 4.5,
        this.pos.y + 1.15,
        this.pos.z - Math.cos(chaseYaw) * 4.5
      );
      return;
    }

    // First-person Tactical Combat Camera
    const stats = computeWeaponStats(this.loadout);
    const adsLambda = Math.max(5, 2.5 / Math.max(0.08, stats.adsTimeSec));
    const targetFov = this.ads ? stats.adsFov : 75;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, adsLambda, dt);
      this.camera.updateProjectionMatrix();
    }

    const eyeH = this.crouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
    const bob =
      this.grounded && Math.hypot(this.vel.x, this.vel.z) > 1.2
        ? Math.sin(this.footstepAccum * 2.8) * 0.04
        : 0;
    const shake = this.trauma * this.trauma * 0.04;
    const shakeX = (Math.random() - 0.5) * shake;
    const shakeY = (Math.random() - 0.5) * shake;

    this.camera.position.set(this.pos.x, this.pos.y + eyeH + bob, this.pos.z);
    _euler.set(this.pitch + this.recoilPitch + shakeY, this.yaw + this.recoilYaw + shakeX, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(_euler);

    const targetVx = this.ads ? 0 : 0.24;
    const targetVy = this.reloading ? -0.34 : this.ads ? -0.13 : -0.2;
    const targetVz = (this.ads ? -0.36 : -0.44) + this.recoilKickZ;
    this.viewmodelAnchor.position.x = THREE.MathUtils.damp(this.viewmodelAnchor.position.x, targetVx, adsLambda, dt);
    this.viewmodelAnchor.position.y = THREE.MathUtils.damp(this.viewmodelAnchor.position.y, targetVy, adsLambda, dt);
    this.viewmodelAnchor.position.z = THREE.MathUtils.damp(this.viewmodelAnchor.position.z, targetVz, adsLambda + 2, dt);
    this.viewmodelAnchor.rotation.x = this.reloading ? -0.45 : this.recoilKickZ * 1.6;
  }

  private handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('pointerlockerror', this.onPointerLockError);
    window.removeEventListener('mousemove', this.onMouseMove);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu);
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
