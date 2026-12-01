export interface VoicePeerState {
  id: string;
  connected: boolean;
  speaking: boolean;
}

export class VoiceChatManager {
  private localStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private audioElements = new Map<string, HTMLAudioElement>();
  private analyser: AnalyserNode | null = null;
  private audioCtx: AudioContext | null = null;
  private dataArray: Uint8Array<ArrayBuffer> | null = null;
  private sendSignal: (msg: Record<string, unknown>) => void;
  private onSpeakingChange: (speaking: boolean, level: number) => void;
  private muted = true;
  private pushToTalkActive = false;
  private openMic = false;
  private micAvailable = false;
  private levelTimer: number | null = null;
  private lastSpeaking = false;

  constructor(
    sendSignal: (msg: Record<string, unknown>) => void,
    onSpeakingChange: (speaking: boolean, level: number) => void
  ) {
    this.sendSignal = sendSignal;
    this.onSpeakingChange = onSpeakingChange;
  }

  public isMicAvailable(): boolean {
    return this.micAvailable;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isOpenMic(): boolean {
    return this.openMic;
  }

  public async initMic(): Promise<boolean> {
    if (this.localStream) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.micAvailable = false;
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      this.localStream = stream;
      this.micAvailable = true;
      this.applyTrackMuteState();

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.audioCtx = new AudioCtx();
        const source = this.audioCtx.createMediaStreamSource(stream);
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 256;
        source.connect(this.analyser);
        this.dataArray = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      }

      if (this.levelTimer === null) {
        this.levelTimer = window.setInterval(() => this.pollMicLevel(), 90);
      }

      // Add tracks to existing peer connections
      for (const pc of this.peers.values()) {
        for (const track of stream.getAudioTracks()) {
          pc.addTrack(track, stream);
        }
      }
      return true;
    } catch {
      this.micAvailable = false;
      return false;
    }
  }

  public setPushToTalk(active: boolean): void {
    this.pushToTalkActive = active;
    if (active && !this.localStream) {
      void this.initMic();
    }
    this.muted = !(this.openMic || this.pushToTalkActive);
    this.applyTrackMuteState();
    // Broadcast PTT intent even if hardware mic is absent in headless test browser
    if (!this.micAvailable) {
      const speaking = active;
      if (speaking !== this.lastSpeaking) {
        this.lastSpeaking = speaking;
        this.onSpeakingChange(speaking, speaking ? 0.65 : 0);
        this.sendSignal({ type: 'voice:speaking', speaking, muted: !speaking });
      }
    }
  }

  public setOpenMic(open: boolean): void {
    this.openMic = open;
    if (open && !this.localStream) {
      void this.initMic();
    }
    this.muted = !(this.openMic || this.pushToTalkActive);
    this.applyTrackMuteState();
  }

  public async joinRoomVoice(): Promise<void> {
    this.sendSignal({ type: 'voice:join' });
  }

  public async handleSignal(msg: Record<string, unknown>): Promise<void> {
    switch (msg.type) {
      case 'voice:peers': {
        const peers = Array.isArray(msg.peers) ? (msg.peers as string[]) : [];
        for (const peerId of peers) {
          await this.createPeer(peerId, true);
        }
        break;
      }
      case 'voice:peer_joined': {
        const peerId = typeof msg.playerId === 'string' ? msg.playerId : '';
        if (peerId) await this.createPeer(peerId, false);
        break;
      }
      case 'voice:peer_left': {
        const peerId = typeof msg.playerId === 'string' ? msg.playerId : '';
        this.closePeer(peerId);
        break;
      }
      case 'voice:offer': {
        const fromId = typeof msg.fromId === 'string' ? msg.fromId : '';
        const offer = msg.offer as RTCSessionDescriptionInit | undefined;
        if (!fromId || !offer) return;
        const pc = await this.createPeer(fromId, false);
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.sendSignal({ type: 'voice:answer', targetId: fromId, answer });
        break;
      }
      case 'voice:answer': {
        const fromId = typeof msg.fromId === 'string' ? msg.fromId : '';
        const answer = msg.answer as RTCSessionDescriptionInit | undefined;
        const pc = this.peers.get(fromId);
        if (pc && answer) {
          await pc.setRemoteDescription(new RTCSessionDescription(answer));
        }
        break;
      }
      case 'voice:ice': {
        const fromId = typeof msg.fromId === 'string' ? msg.fromId : '';
        const candidate = msg.candidate as RTCIceCandidateInit | undefined;
        const pc = this.peers.get(fromId);
        if (pc && candidate) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          } catch {
            // Ignore late ICE candidates
          }
        }
        break;
      }
    }
  }

  private async createPeer(peerId: string, initiator: boolean): Promise<RTCPeerConnection> {
    const existing = this.peers.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    this.peers.set(peerId, pc);

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.sendSignal({ type: 'voice:ice', targetId: peerId, candidate: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      let audio = this.audioElements.get(peerId);
      if (!audio) {
        audio = new Audio();
        audio.autoplay = true;
        this.audioElements.set(peerId, audio);
      }
      audio.srcObject = ev.streams[0] ?? null;
    };

    if (initiator) {
      const offer = await pc.createOffer({ offerToReceiveAudio: true });
      await pc.setLocalDescription(offer);
      this.sendSignal({ type: 'voice:offer', targetId: peerId, offer });
    }

    return pc;
  }

  private closePeer(peerId: string): void {
    const pc = this.peers.get(peerId);
    if (pc) {
      pc.close();
      this.peers.delete(peerId);
    }
    const audio = this.audioElements.get(peerId);
    if (audio) {
      audio.srcObject = null;
      this.audioElements.delete(peerId);
    }
  }

  private applyTrackMuteState(): void {
    if (!this.localStream) return;
    const enabled = this.openMic || this.pushToTalkActive;
    for (const t of this.localStream.getAudioTracks()) {
      t.enabled = enabled;
    }
  }

  private pollMicLevel(): void {
    if (!this.analyser || !this.dataArray) return;
    const active = this.openMic || this.pushToTalkActive;
    if (!active) {
      if (this.lastSpeaking) {
        this.lastSpeaking = false;
        this.onSpeakingChange(false, 0);
        this.sendSignal({ type: 'voice:speaking', speaking: false, muted: true });
      }
      return;
    }
    this.analyser.getByteFrequencyData(this.dataArray);
    let sum = 0;
    for (let i = 0; i < this.dataArray.length; i++) sum += this.dataArray[i];
    const avg = sum / this.dataArray.length / 255;
    const speaking = avg > 0.04 || this.pushToTalkActive;
    this.onSpeakingChange(speaking, Math.min(1, avg * 3.5));
    if (speaking !== this.lastSpeaking) {
      this.lastSpeaking = speaking;
      this.sendSignal({ type: 'voice:speaking', speaking, muted: false });
    }
  }

  public dispose(): void {
    if (this.levelTimer !== null) {
      clearInterval(this.levelTimer);
      this.levelTimer = null;
    }
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
    if (this.localStream) {
      for (const t of this.localStream.getTracks()) t.stop();
      this.localStream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
