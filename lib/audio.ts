import { DURATION } from "./render/assets";

export const DEFAULT_LOOP_URL = "/audio/reel-loop.wav";

let decodeCtx: AudioContext | null = null;
function getDecodeCtx(): AudioContext {
  if (!decodeCtx) decodeCtx = new AudioContext();
  return decodeCtx;
}

export async function decodeAudio(input: string | File): Promise<AudioBuffer> {
  const buf = typeof input === "string" ? await (await fetch(input)).arrayBuffer() : await input.arrayBuffer();
  try {
    return await getDecodeCtx().decodeAudioData(buf);
  } catch {
    throw new Error("Couldn't decode that audio file. Try an MP3, WAV, M4A or OGG.");
  }
}

/** Mixes the source to exactly 25s: loops if short, fades in/out. Same mix is used for preview and export. */
export async function renderMix(src: AudioBuffer, sampleRate = 48000): Promise<AudioBuffer> {
  const length = Math.ceil(DURATION * sampleRate);
  const off = new OfflineAudioContext(2, length, sampleRate);
  const node = off.createBufferSource();
  node.buffer = src;
  node.loop = src.duration < DURATION;
  const gain = off.createGain();
  gain.gain.setValueAtTime(0, 0);
  gain.gain.linearRampToValueAtTime(0.9, 0.4);
  gain.gain.setValueAtTime(0.9, DURATION - 2.2);
  gain.gain.linearRampToValueAtTime(0, DURATION - 0.05);
  node.connect(gain).connect(off.destination);
  node.start(0);
  return off.startRendering();
}
