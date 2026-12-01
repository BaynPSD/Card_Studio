/* ==========================================================================================
   🎞 Encodage vidéo IMAGE PAR IMAGE (WebCodecs H.264 + mp4-muxer)
   → durée exacte (8 s demandées = 8 s de vidéo), aucune image sautée même si la page rame,
   indépendant du temps réel. Repli : MediaRecorder (navigateurs sans WebCodecs).
   ========================================================================================== */
window.VEnc = (() => {
  const CODECS = ["avc1.640034", "avc1.640033", "avc1.4d0034", "avc1.640028", "avc1.42003e"];
  async function pick(W, H, fps, bitrate) {
    if (!window.VideoEncoder || !window.VideoFrame || !window.Mp4Muxer) return null;
    for (const codec of CODECS) {
      const cfg = { codec, width: W, height: H, bitrate, framerate: fps, avc: { format: "avc" }, latencyMode: "quality" };
      try { const r = await VideoEncoder.isConfigSupported(cfg); if (r.supported) return r.config || cfg; } catch (e) {}
    }
    return null;
  }
  /* cale les vidéos (calques vidéo) sur l'instant t, et attend que l'image soit prête */
  async function seek(videos, t) {
    await Promise.all(videos.filter((v) => v && v.duration > 0).map((v) => new Promise((res) => {
      const target = (t * (v.playbackRate || 1)) % v.duration;
      if (Math.abs(v.currentTime - target) < 0.0005 && v.readyState >= 2) return res();
      const done = () => { clearTimeout(to); v.removeEventListener("seeked", done); res(); };
      const to = setTimeout(done, 700);
      v.addEventListener("seeked", done);
      v.currentTime = target;
    })));
  }
  async function encode({ W, H, fps, dur, bitrate, canvas, draw, onProgress }) {
    const cfg = await pick(W, H, fps, bitrate);
    if (!cfg) throw new Error("WebCodecs indisponible");
    const target = new Mp4Muxer.ArrayBufferTarget();
    const muxer = new Mp4Muxer.Muxer({ target, video: { codec: "avc", width: W, height: H, frameRate: fps }, fastStart: "in-memory", firstTimestampBehavior: "offset" });
    let err = null;
    const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => (err = e) });
    enc.configure(cfg);
    const N = Math.max(1, Math.round(dur * fps));
    const step = 1e6 / fps;
    for (let i = 0; i < N; i++) {
      if (err) throw err;
      await draw(i / fps, i);
      const fr = new VideoFrame(canvas, { timestamp: Math.round(i * step), duration: Math.round(step) });
      enc.encode(fr, { keyFrame: i % (fps * 2) === 0 });
      fr.close();
      while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
      if (onProgress && (i % 4 === 0 || i === N - 1)) onProgress((i + 1) / N);
      if (i % 8 === 0) await new Promise((r) => setTimeout(r, 0)); /* laisse respirer la page */
    }
    await enc.flush();
    enc.close();
    if (err) throw err;
    muxer.finalize();
    return new Blob([target.buffer], { type: "video/mp4" });
  }
  return { pick, seek, encode };
})();
