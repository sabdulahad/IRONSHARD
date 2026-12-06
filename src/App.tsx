import { useCallback, useEffect, useRef, useState } from 'react';
import { ArmoryModal } from './components/ArmoryModal.tsx';
import { HudOverlay } from './components/HudOverlay.tsx';
import { GameOverModal, MatchmakingModal, PauseModal } from './components/Modals.tsx';
import { TitleOverlay } from './components/TitleOverlay.tsx';
import { ArenaEngine, type HudTelemetry } from './game/ArenaEngine.ts';
import { soundEngine } from './game/audio.ts';
import { VoiceChatManager } from './game/voiceChat.ts';
import { PLANE_ALTITUDE } from './shared/mapData.ts';
import type {
  AntiCheatReport,
  ComputedWeaponStats,
  GameMode,
  InputMode,
  KillFeedItem,
  MatchmakingLobbyUpdate,
  MatchStateSnapshot,
  PlatformKind,
  RegionId,
  TeamId,
  WeaponLoadout,
} from './shared/types.ts';
import { detectBrowserPlatform } from './shared/platform.ts';
import { DEFAULT_LOADOUT } from './shared/weapons.ts';

type AppState = 'title' | 'playing' | 'paused' | 'gameover';

const INITIAL_TELEMETRY: HudTelemetry = {
  hp: 100,
  maxHp: 100,
  armor: 50,
  maxArmor: 50,
  healthKits: 1,
  maxHealthKits: 3,
  healing: false,
  healStatusText: null,
  ammoInMag: 32,
  magSize: 32,
  reserveAmmo: 160,
  reloading: false,
  reloadProgress: 0,
  grenades: 2,
  ads: false,
  crouching: false,
  alive: true,
  dropPhase: 'plane',
  altitude: PLANE_ALTITUDE,
  vehicleId: null,
  vehicleName: null,
  vehicleSpeedKmh: 0,
  vehicleHp: 300,
  nearbyVehicleName: null,
  aliveCobalt: 4,
  aliveEmber: 4,
  spectatingCallsign: null,
  aimTargetName: null,
  aimTargetHpPct: null,
  crosshairSpreadPx: 12,
  hitmarkerKind: 'none',
  damageFlashAlpha: 0,
  pointerLocked: false,
};

export default function App() {
  const initialPlat = detectBrowserPlatform();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ArenaEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const voiceRef = useRef<VoiceChatManager | null>(null);
  const pingMsRef = useRef<number>(18);
  const lastReactSnapMsRef = useRef<number>(0);
  const lastReactSnapKeyRef = useRef<string>('');
  const autoStartPendingRef = useRef<boolean>(
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('autostart') === '1'
  );

  const [appState, setAppState] = useState<AppState>('title');
  const [armoryOpen, setArmoryOpen] = useState<boolean>(false);
  const [armoryReturnState, setArmoryReturnState] = useState<AppState>('title');
  const [queueStatus, setQueueStatus] = useState<MatchmakingLobbyUpdate | null>(null);

  const [callsign, setCallsign] = useState<string>('VANGUARD-7');
  const [mode, setMode] = useState<GameMode>('tdm');
  const [region, setRegion] = useState<RegionId>('na-west');
  const [isMobile, setIsMobile] = useState<boolean>(initialPlat.isMobile);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [platform, setPlatform] = useState<PlatformKind>(initialPlat.platform);
  const [inputMode, setInputMode] = useState<InputMode>(initialPlat.inputMode);
  const [crossplayEnabled, setCrossplayEnabled] = useState<boolean>(true);
  const [loadout, setLoadout] = useState<WeaponLoadout>({ ...DEFAULT_LOADOUT });
  const [serverWeaponStats, setServerWeaponStats] = useState<ComputedWeaponStats | null>(null);
  const [armorySaveState, setArmorySaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  const [serverConnected, setServerConnected] = useState<boolean>(false);
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [localTeam, setLocalTeam] = useState<TeamId>('cobalt');
  const [matchSnapshot, setMatchSnapshot] = useState<MatchStateSnapshot | null>(null);
  const [killFeed, setKillFeed] = useState<KillFeedItem[]>([]);
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [winner, setWinner] = useState<TeamId | 'draw'>('cobalt');
  const [antiCheatReport, setAntiCheatReport] = useState<AntiCheatReport | null>(null);

  const [audioMuted, setAudioMuted] = useState<boolean>(false);
  const [voiceOpenMic, setVoiceOpenMic] = useState<boolean>(false);
  const [voiceSpeaking, setVoiceSpeaking] = useState<boolean>(false);
  const [voiceLevel, setVoiceLevel] = useState<number>(0);

  const appStateRef = useRef<AppState>(appState);
  appStateRef.current = appState;
  const armoryOpenRef = useRef<boolean>(armoryOpen);
  armoryOpenRef.current = armoryOpen;
  const inputModeRef = useRef<InputMode>(inputMode);
  inputModeRef.current = inputMode;
  const manualInputOverrideRef = useRef<boolean>(false);

  useEffect(() => {
    const syncResponsiveTouch = (fromTouch = false) => {
      const detected = detectBrowserPlatform();
      if (detected.isMobile || fromTouch) {
        setIsMobile(true);
      }
      if (manualInputOverrideRef.current) return;
      if (detected.isMobile || fromTouch) {
        setPlatform('mobile');
        setInputMode('touch');
      }
    };
    const onResize = () => syncResponsiveTouch(false);
    const onFirstTouch = () => syncResponsiveTouch(true);
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') syncResponsiveTouch(true);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.addEventListener('touchstart', onFirstTouch, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.removeEventListener('touchstart', onFirstTouch);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);

  useEffect(() => {
    const syncFs = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    syncFs();
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  useEffect(() => {
    document.body.dataset.state = appState;
    if (armoryOpen) {
      engineRef.current?.setMode('armory');
    } else {
      engineRef.current?.setMode(appState);
    }
  }, [appState, armoryOpen]);

  useEffect(() => {
    engineRef.current?.setLoadout(loadout);
    engineRef.current?.setInputMode(inputMode);
    sendWs({
      type: 'profile:update',
      callsign,
      platform,
      inputMode,
      region,
      loadout,
    });
  }, [callsign, platform, inputMode, region, loadout, sendWs]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new ArenaEngine(container, {
      onTelemetry: (t) => setTelemetry(t),
      onSendPlayerState: (st) => {
        sendWs({ type: 'player:state', ...st, pingMs: pingMsRef.current });
      },
      onFireShot: (origin, dir, reportedRange) => {
        sendWs({ type: 'weapon:fire', origin, dir, reportedRange });
      },
      onThrowGrenade: (dir) => {
        sendWs({ type: 'weapon:grenade', dir });
      },
      onUseMedkit: () => {
        sendWs({ type: 'player:use_medkit' });
      },
      onEjectPlane: () => {
        sendWs({ type: 'player:eject' });
      },
      onDeployParachute: () => {
        sendWs({ type: 'player:deploy_parachute' });
      },
      onEnterVehicle: () => {
        sendWs({ type: 'vehicle:enter' });
      },
      onExitVehicle: () => {
        sendWs({ type: 'vehicle:exit' });
      },
      onQuickAction: (action) => {
        if (action === 'pause') {
          setAppState((prev) => (prev === 'playing' ? 'paused' : prev === 'paused' ? 'playing' : prev));
        } else if (action === 'armory') {
          setArmoryReturnState(appStateRef.current);
          setArmoryOpen(true);
        } else if (action === 'mute') {
          const muted = soundEngine.toggleMute();
          setAudioMuted(muted);
        } else if (action === 'ptt_down') {
          soundEngine.playRadioSquelch(true);
          voiceRef.current?.setPushToTalk(true);
        } else if (action === 'ptt_up') {
          soundEngine.playRadioSquelch(false);
          voiceRef.current?.setPushToTalk(false);
        }
      },
    });
    engineRef.current = engine;
    engine.setInputMode(inputModeRef.current);
    engine.setMode(armoryOpenRef.current ? 'armory' : appStateRef.current);

    const voice = new VoiceChatManager(
      (msg) => sendWs(msg),
      (speaking, level) => {
        setVoiceSpeaking(speaking);
        setVoiceLevel(level);
      }
    );
    voiceRef.current = voice;

    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let unmounted = false;

    const connectWs = () => {
      if (unmounted) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setServerConnected(true);
        ws.send(
          JSON.stringify({
            type: 'profile:update',
            callsign,
            platform,
            inputMode,
            region,
            loadout,
          })
        );
        if (autoStartPendingRef.current) {
          autoStartPendingRef.current = false;
          ws.send(JSON.stringify({ type: 'match:quick_deploy', mode, region }));
        }
      };

      ws.onclose = () => {
        setServerConnected(false);
        if (!unmounted) {
          reconnectTimer = window.setTimeout(connectWs, 1500);
        }
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          switch (msg.type) {
            case 'session:welcome':
              setLocalPlayerId(msg.playerId);
              break;
            case 'queue:status':
              setQueueStatus(msg as MatchmakingLobbyUpdate);
              break;
            case 'queue:cancelled':
              setQueueStatus(null);
              break;
            case 'match:ready':
              setQueueStatus(null);
              setArmoryOpen(false);
              setKillFeed([]);
              lastReactSnapMsRef.current = 0;
              lastReactSnapKeyRef.current = '';
              setLocalPlayerId(msg.playerId);
              setLocalTeam(msg.team);
              engine.setLocalIdentity(msg.playerId, msg.team, msg.plane);
              setAppState('playing');
              void voice.joinRoomVoice();
              break;
            case 'match:state': {
              const snap = msg.snapshot as MatchStateSnapshot;
              engine.syncMatchSnapshot(snap);
              // Throttle React state updates to ~4Hz or immediate on important state changes to prevent UI lag
              const nowMs = performance.now();
              const importantKey = `${snap.aliveCobalt}-${snap.aliveEmber}-${snap.scoreCobalt}-${snap.scoreEmber}-${snap.phase}`;
              if (
                importantKey !== lastReactSnapKeyRef.current ||
                nowMs - lastReactSnapMsRef.current >= 240
              ) {
                lastReactSnapKeyRef.current = importantKey;
                lastReactSnapMsRef.current = nowMs;
                setMatchSnapshot(snap);
              }
              break;
            }
            case 'combat:tracer':
              engine.spawnTracer(msg.from, msg.to, msg.team);
              break;
            case 'combat:hit_confirm':
              engine.applyHitConfirm(Boolean(msg.headshot), Boolean(msg.killed));
              break;
            case 'combat:damaged':
              engine.applyDamaged(msg.hp, msg.armor);
              break;
            case 'combat:kill':
              setKillFeed((prev) => [msg.feed as KillFeedItem, ...prev].slice(0, 5));
              break;
            case 'world:module_deformed':
              engine.applyModuleDeformed(msg);
              break;
            case 'world:destructible_hit':
              engine.applyDestructibleHit(msg.id, msg.hp, msg.maxHp);
              break;
            case 'world:destructible_destroyed':
              engine.applyDestructibleDestroyed(msg.id);
              break;
            case 'world:explosion':
              engine.applyWorldExplosion(msg.x, msg.y, msg.z, msg.radius);
              break;
            case 'world:pickup_state':
              engine.applyPickupState(msg.id, Boolean(msg.available));
              break;
            case 'player:ammo_refilled':
              engine.applyAmmoRefilled(typeof msg.magsAdded === 'number' ? msg.magsAdded : 2);
              break;
            case 'player:kit_picked':
              engine.applyHealEvent('kit_picked', { healthKits: msg.healthKits });
              break;
            case 'player:heal_started':
              engine.applyHealEvent('started', { healthKits: msg.healthKits });
              break;
            case 'player:heal_stopped':
              engine.applyHealEvent('stopped');
              break;
            case 'player:heal_completed':
              engine.applyHealEvent('completed', { hp: msg.hp });
              break;
            case 'player:drop_phase':
              engine.applyServerDropPhase(msg.dropPhase, msg.x, msg.y, msg.z);
              break;
            case 'vehicle:entered':
              engine.applyVehicleEntered(msg.vehicleId, msg.x, msg.y, msg.z, msg.yaw);
              break;
            case 'vehicle:exited':
              engine.applyVehicleExited(msg.x, msg.y, msg.z);
              break;
            case 'anticheat:correction':
              engine.applyServerPositionCorrection(msg.x, msg.y, msg.z);
              break;
            case 'match:ended':
              setWinner(msg.winner);
              setAntiCheatReport(msg.antiCheatReport);
              setAppState('gameover');
              break;
            case 'pong':
              if (typeof msg.clientTs === 'number') {
                pingMsRef.current = Math.max(8, Math.round(performance.now() - msg.clientTs));
              }
              break;
            case 'voice:peers':
            case 'voice:peer_joined':
            case 'voice:peer_left':
            case 'voice:offer':
            case 'voice:answer':
            case 'voice:ice':
              void voice.handleSignal(msg);
              break;
          }
        } catch {
          // Ignore malformed message
        }
      };
    };

    connectWs();
    pingTimer = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping', clientTs: performance.now() }));
      }
    }, 2500);

    return () => {
      unmounted = true;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      if (pingTimer !== null) clearInterval(pingTimer);
      wsRef.current?.close();
      voice.dispose();
      engine.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleQuickDeploy = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setKillFeed([]);
    setMatchSnapshot(null);
    setTelemetry(INITIAL_TELEMETRY);
    sendWs({ type: 'match:quick_deploy', mode, region });
  }, [mode, region, sendWs]);

  const handleJoinMatchmaking = useCallback(() => {
    sendWs({
      type: 'queue:join',
      mode,
      region,
      crossplayEnabled,
    });
  }, [mode, region, crossplayEnabled, sendWs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (appStateRef.current === 'title' && !armoryOpenRef.current && !queueStatus) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleQuickDeploy();
        }
      } else if ((e.code === 'Escape' || e.code === 'KeyP') && !armoryOpenRef.current) {
        if (appStateRef.current === 'playing') {
          e.preventDefault();
          fetch('/api/anticheat/report')
            .then((r) => r.json())
            .then((rep) => setAntiCheatReport(rep))
            .catch(() => {});
          setAppState('paused');
        } else if (appStateRef.current === 'paused') {
          e.preventDefault();
          setAppState('playing');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleQuickDeploy, queueStatus]);

  const handleInputModeChange = (nextInput: InputMode) => {
    manualInputOverrideRef.current = true;
    setInputMode(nextInput);
    setPlatform(nextInput === 'touch' ? 'mobile' : nextInput === 'gamepad' ? 'console' : 'pc');
  };

  const handleOpenPause = () => {
    fetch('/api/anticheat/report')
      .then((r) => r.json())
      .then((rep) => setAntiCheatReport(rep))
      .catch(() => {});
    setAppState('paused');
  };

  const handleToggleVoiceMode = () => {
    const next = !voiceOpenMic;
    setVoiceOpenMic(next);
    voiceRef.current?.setOpenMic(next);
    soundEngine.playRadioSquelch(next);
  };

  const handleToggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const active = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
    try {
      if (active) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else {
        if (root.requestFullscreen) {
          try {
            await root.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
          } catch {
            await root.requestFullscreen();
          }
        } else if (root.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen();
        }
        const ori = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
        await ori?.lock?.('landscape').catch(() => {});
      }
    } catch {
      // Safe fallback when fullscreen API is restricted (e.g. iOS Safari or sandboxed iframe)
      window.scrollTo(0, 1);
    }
  }, []);

  const handleLoadoutChange = useCallback(
    (nextLoadout: WeaponLoadout) => {
      setLoadout(nextLoadout);
      setArmorySaveState('saving');
      const targetId = localPlayerId ?? 'guest';
      fetch(`/api/weapons/loadout/${encodeURIComponent(targetId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextLoadout),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.stats) {
            setServerWeaponStats(data.stats as ComputedWeaponStats);
            setArmorySaveState('saved');
          } else {
            setArmorySaveState('idle');
          }
        })
        .catch(() => {
          setArmorySaveState('idle');
        });
    },
    [localPlayerId]
  );

  const getMinimapSnapshot = useCallback(() => {
    return (
      engineRef.current?.getMinimapSnapshot() ?? {
        localPos: { x: 0, z: 0, yaw: 0 },
        destructibles: [],
        pickups: [],
        vehicles: [],
        plane: { active: false, x: 0, y: PLANE_ALTITUDE, z: 0, yaw: 0, progress: 0 },
        players: [],
        localPlayerId: null,
        localTeam: 'cobalt' as TeamId,
      }
    );
  }, []);

  return (
    <div className="relative w-screen h-[100dvh] overflow-hidden bg-[#0b0e13]">
      <div ref={mountRef} className="fixed inset-0 w-screen h-[100dvh]" />

      {appState === 'title' && !armoryOpen && (
        <TitleOverlay
          callsign={callsign}
          onCallsignChange={setCallsign}
          mode={mode}
          onModeChange={setMode}
          region={region}
          onRegionChange={setRegion}
          platform={platform}
          inputMode={inputMode}
          onInputModeChange={handleInputModeChange}
          crossplayEnabled={crossplayEnabled}
          onCrossplayToggle={() => setCrossplayEnabled((c) => !c)}
          onQuickDeploy={handleQuickDeploy}
          onJoinMatchmaking={handleJoinMatchmaking}
          onOpenArmory={() => {
            setArmoryReturnState('title');
            setArmoryOpen(true);
          }}
          serverConnected={serverConnected}
          isMobile={isMobile}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
        />
      )}

      {appState === 'playing' && !armoryOpen && (
        <HudOverlay
          telemetry={telemetry}
          matchSnapshot={matchSnapshot}
          localPlayerId={localPlayerId}
          localTeam={localTeam}
          loadout={loadout}
          killFeed={killFeed}
          inputMode={inputMode}
          isMobile={isMobile}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          audioMuted={audioMuted}
          voiceMuted={!voiceOpenMic && !voiceSpeaking}
          voiceSpeaking={voiceSpeaking}
          voiceLevel={voiceLevel}
          voiceOpenMic={voiceOpenMic}
          getMinimapSnapshot={getMinimapSnapshot}
          onToggleAudioMute={() => setAudioMuted(soundEngine.toggleMute())}
          onToggleVoiceMode={handleToggleVoiceMode}
          onOpenArmory={() => {
            setArmoryReturnState('playing');
            setArmoryOpen(true);
          }}
          onPause={handleOpenPause}
          onUseMedkit={() => engineRef.current?.triggerUseMedkit()}
          onEjectPlane={() => engineRef.current?.triggerEjectFromPlane()}
          onDeployParachute={() => engineRef.current?.triggerDeployParachute()}
          onToggleVehicle={() => engineRef.current?.triggerToggleVehicle()}
          onReturnTitle={() => {
            sendWs({ type: 'match:leave' });
            setMatchSnapshot(null);
            setAppState('title');
          }}
          onTouchMove={(mx, my) => engineRef.current?.setTouchMove(mx, my)}
          onTouchLook={(dx, dy) => engineRef.current?.setTouchLook(dx, dy)}
          onTouchFire={(firing) => engineRef.current?.setTouchFiring(firing)}
          onTouchBrake={(braking) => engineRef.current?.setTouchBraking(braking)}
          onTouchAds={() => engineRef.current?.triggerTouchAds()}
          onTouchCrouch={() => engineRef.current?.triggerTouchCrouch()}
          onTouchJump={() => engineRef.current?.triggerTouchJump()}
          onTouchReload={() => engineRef.current?.triggerTouchReload()}
          onTouchGrenade={() => engineRef.current?.triggerTouchGrenade()}
        />
      )}

      {armoryOpen && (
        <ArmoryModal
          loadout={loadout}
          serverStats={serverWeaponStats}
          saveState={armorySaveState}
          onChange={handleLoadoutChange}
          onClose={() => {
            setArmoryOpen(false);
            setAppState(armoryReturnState);
          }}
        />
      )}

      {queueStatus && (
        <MatchmakingModal
          status={queueStatus}
          onCancel={() => sendWs({ type: 'queue:leave' })}
          onInstantDeploy={handleQuickDeploy}
        />
      )}

      {appState === 'paused' && !armoryOpen && (
        <PauseModal
          inputMode={inputMode}
          onInputModeChange={handleInputModeChange}
          antiCheatReport={antiCheatReport}
          isMobile={isMobile}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          onResume={() => {
            setAppState('playing');
            engineRef.current?.setMode('playing');
            engineRef.current?.requestPointerLock();
          }}
          onOpenArmory={() => {
            setArmoryReturnState('paused');
            setArmoryOpen(true);
          }}
          onLeaveToTitle={() => {
            sendWs({ type: 'match:leave' });
            setMatchSnapshot(null);
            setAppState('title');
          }}
        />
      )}

      {appState === 'gameover' && (
        <GameOverModal
          winner={winner}
          localTeam={localTeam}
          snapshot={matchSnapshot}
          localPlayerId={localPlayerId}
          antiCheatReport={antiCheatReport}
          onPlayAgain={handleQuickDeploy}
          onReturnTitle={() => {
            sendWs({ type: 'match:leave' });
            setMatchSnapshot(null);
            setAppState('title');
          }}
        />
      )}
    </div>
  );
}
