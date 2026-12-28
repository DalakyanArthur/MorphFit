import { audioSeconds } from "./domain";
export async function record() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true },
  });
  let ctx: AudioContext | undefined;
  try {
    ctx = new AudioContext({ sampleRate: 16000 });
    await ctx.resume();
    if (ctx.sampleRate !== 16000) throw Error("rate");
    const source = ctx.createMediaStreamSource(stream);
    const meter = ctx.createAnalyser();
    meter.fftSize = 256;
    const capture = ctx.createScriptProcessor(4096, 1, 1);
    const samples = new Int16Array(audioSeconds * 16000);
    let offset = 0,
      stopped = false;
    capture.onaudioprocess = (e) => {
      const chunk = e.inputBuffer.getChannelData(0);
      for (let i = 0; i < chunk.length && offset < samples.length; i++) {
        samples[offset++] = Math.round(
          32767 * Math.max(-1, Math.min(1, chunk[i])),
        );
      }
    };
    source.connect(meter);
    meter.connect(capture);
    capture.connect(ctx.destination);
    return {
      meter,
      stop() {
        if (stopped) return samples.slice(0, offset).buffer;
        stopped = true;
        stream.getTracks().forEach((t) => t.stop());
        capture.disconnect();
        source.disconnect();
        meter.disconnect();
        void ctx?.close();
        return samples.slice(0, offset).buffer;
      },
    };
  } catch (error) {
    stream.getTracks().forEach((t) => t.stop());
    void ctx?.close();
    throw error;
  }
}
