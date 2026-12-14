/* Câmara e microfone por WebRTC, com negociação robusta ("perfect negotiation"),
   servidores STUN/TURN fornecidos pelo servidor e recuperação automática da ligação. */
(function () {
  'use strict';
  const RTC = {
    socket: null, seat: 0, pc: null, stream: null, ice: null, makingOffer: false, ignoreOffer: false,
    camOn: false, micOn: false, onStatus: () => {}, remoteVideo: null, localVideo: null, peerHere: false,

    async init(socket, { remoteVideo, localVideo, onStatus }) {
      this.socket = socket; this.remoteVideo = remoteVideo; this.localVideo = localVideo; this.onStatus = onStatus || (() => {});
      try { this.ice = await (await fetch('/api/ice', { cache: 'no-store' })).json(); } catch { this.ice = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }; }
      socket.on('rtc', (m) => this.onSignal(m).catch((e) => console.warn('RTC', e)));
    },
    setSeat(seat) { this.seat = seat; },
    get polite() { return this.seat === 1; },

    peer() {
      if (this.pc) return this.pc;
      const pc = this.pc = new RTCPeerConnection(this.ice);
      pc.onicecandidate = ({ candidate }) => { if (candidate) this.socket.emit('rtc', { kind: 'candidate', candidate }); };
      pc.ontrack = ({ streams }) => { if (streams[0] && this.remoteVideo.srcObject !== streams[0]) this.remoteVideo.srcObject = streams[0]; };
      pc.onnegotiationneeded = async () => {
        try { this.makingOffer = true; await pc.setLocalDescription(); this.socket.emit('rtc', { kind: 'description', description: pc.localDescription }); }
        catch (e) { console.warn(e); } finally { this.makingOffer = false; }
      };
      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        if (st === 'connected') this.onStatus('Ligados por vídeo. ❤️');
        else if (st === 'failed') { this.onStatus('A ligação de vídeo falhou. A tentar outra vez…'); try { pc.restartIce(); } catch { this.reset(); } }
        else if (st === 'disconnected') this.onStatus('A ligação de vídeo está instável…');
      };
      if (this.stream) this.stream.getTracks().forEach((t) => pc.addTrack(t, this.stream));
      return pc;
    },

    reset() {
      if (this.pc) { try { this.pc.close(); } catch { /* */ } }
      this.pc = null;
      this.remoteVideo.srcObject = null;
    },

    async onSignal(m) {
      if (m.kind === 'bye') { this.reset(); this.onStatus('O outro jogador desligou a ligação.'); return; }
      if (m.kind === 'hello') { if (this.stream && this.pc && this.pc.connectionState !== 'connected') { this.reset(); this.peer(); } return; }
      const pc = this.peer();
      if (m.kind === 'description') {
        const d = m.description;
        const collision = d.type === 'offer' && (this.makingOffer || pc.signalingState !== 'stable');
        this.ignoreOffer = !this.polite && collision;
        if (this.ignoreOffer) return;
        await pc.setRemoteDescription(d);
        if (d.type === 'offer') {
          await pc.setLocalDescription();
          this.socket.emit('rtc', { kind: 'description', description: pc.localDescription });
        }
      } else if (m.kind === 'candidate') {
        try { await pc.addIceCandidate(m.candidate); } catch (e) { if (!this.ignoreOffer) console.warn(e); }
      }
    },

    async ensureStream() {
      if (this.stream) return this.stream;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Este navegador não permite câmara nesta página (é preciso HTTPS).');
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }, audio: { echoCancellation: true, noiseSuppression: true } });
      this.stream.getVideoTracks().forEach((t) => { t.enabled = false; });
      this.stream.getAudioTracks().forEach((t) => { t.enabled = false; });
      this.localVideo.srcObject = this.stream;
      const pc = this.peer();
      const senders = pc.getSenders().map((s) => s.track);
      this.stream.getTracks().forEach((t) => { if (!senders.includes(t)) pc.addTrack(t, this.stream); });
      this.socket.emit('rtc', { kind: 'hello' });
      return this.stream;
    },

    async toggle(kind) {
      const s = await this.ensureStream();
      const tracks = kind === 'camera' ? s.getVideoTracks() : s.getAudioTracks();
      const on = !(kind === 'camera' ? this.camOn : this.micOn);
      tracks.forEach((t) => { t.enabled = on; });
      if (kind === 'camera') this.camOn = on; else this.micOn = on;
      return on;
    }
  };
  window.RTC = RTC;
})();
