// A short, original two-channel cue. The two charges emerge from a low
// fifth, exchanging glass-like overtones until the name resolves into view.
// The score is synthesized locally once, only after audio is available.
export async function renderCue(seconds: number) {
  const rate = 44100
  const audio = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate)
  const bus = audio.createGain()
  bus.gain.setValueAtTime(0, 0)
  bus.gain.linearRampToValueAtTime(1.25, 0.22)
  bus.gain.setValueAtTime(1.25, seconds - 0.92)
  bus.gain.linearRampToValueAtTime(0, seconds - 0.025)
  bus.connect(audio.destination)

  function voice(
    start: number,
    length: number,
    hz: number,
    pan: number,
    level: number,
    rise: number,
    release: number,
    drift = 0,
  ) {
    const tone = audio.createOscillator(),
      amp = audio.createGain(),
      space = audio.createStereoPanner()
    tone.frequency.setValueAtTime(hz * (1 + drift), start)
    tone.frequency.exponentialRampToValueAtTime(hz, start + length * 0.66)
    space.pan.setValueAtTime(pan, start)
    space.pan.linearRampToValueAtTime(-pan * 0.23, start + length)
    amp.gain.setValueAtTime(0, start)
    amp.gain.linearRampToValueAtTime(level, start + rise)
    if (release > 0) amp.gain.linearRampToValueAtTime(level * 0.65, start + length - release)
    amp.gain.exponentialRampToValueAtTime(0.00001, start + length)
    tone.connect(amp).connect(space).connect(bus)
    tone.start(start)
    tone.stop(start + length)
  }
  // Low register and slowly widening upper harmonics.
  voice(0, 6.36, 73.416, 0, 0.168, 0.84, 2.12, -0.024)
  voice(0.03, 5.86, 146.83, -0.28, 0.068, 1.01, 2.5, 0.012)
  voice(0.15, 5.83, 220.0, 0.39, 0.04, 2.8, 1.93, -0.007)
  voice(1.24, 4.9, 294.18, -0.48, 0.03, 2.26, 1.84, 0.006)
  voice(1.98, 4.4, 369.99, 0.35, 0.026, 1.94, 1.5, -0.009)
  voice(2.9, 3.44, 440, -0.2, 0.024, 1.35, 1.65, 0.006)
  voice(3.18, 2.88, 146.83, 0, 0.064, 0.13, 0, 0.52)

  function bell(at: number, hz: number, pan: number, strength: number) {
    voice(at, 2.5, hz, pan, 0.087 * strength, 0.021, 0)
    voice(at, 0.95, hz * 2.006, pan, 0.023 * strength, 0.009, 0)
    voice(at, 0.55, hz * 3.98, pan, 0.009 * strength, 0.008, 0)
    voice(at + 0.29, 2.3, hz * 1.001, -pan, 0.025 * strength, 0.04, 0)
    voice(at + 0.59, 1.85, hz * 0.998, pan, 0.011 * strength, 0.1, 0)
  }
  bell(0.23, 440, 0.46, 0.85)
  bell(0.94, 587.33, -0.52, 0.6)
  bell(1.67, 659.25, 0.32, 0.64)
  bell(2.38, 880, -0.29, 0.5)
  bell(3.14, 587.33, 0.12, 1)
  bell(3.24, 1174.66, -0.14, 0.33)
  bell(4.25, 739.99, 0.43, 0.35)
  bell(4.99, 880, -0.27, 0.22)

  const noise = audio.createBuffer(1, rate * 5, rate)
  const data = noise.getChannelData(0)
  let seed = 706
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = seed / 2147483648 - 1
  }
  const air = audio.createBufferSource(),
    wind = audio.createBiquadFilter(),
    fade = audio.createGain()
  air.buffer = noise
  wind.type = 'bandpass'
  wind.frequency.setValueAtTime(240, 0)
  wind.frequency.exponentialRampToValueAtTime(3400, 3.17)
  wind.frequency.exponentialRampToValueAtTime(440, 4.95)
  fade.gain.setValueAtTime(0, 0)
  fade.gain.linearRampToValueAtTime(0.026, 3.05)
  fade.gain.exponentialRampToValueAtTime(0.0001, 4.9)
  air.connect(wind).connect(fade).connect(bus)
  air.start()
  return audio.startRendering()
}

let score: Promise<AudioBuffer> | undefined
const mutedKey = 'vf-intro-muted'
export function cueEnabled() {
  try {
    return localStorage.getItem(mutedKey) !== '1'
  } catch {
    return true
  }
}
export function rememberCue(enabled: boolean) {
  try {
    localStorage.setItem(mutedKey, enabled ? '0' : '1')
  } catch {
    /* storage may be unavailable */
  }
}

// A suspended context can leave resume() pending indefinitely. Abandon it
// promptly, including the pending source, so a later gesture cannot start
// music after a skip. The caller retries from the explicit sound button.
export function playCue(seconds: number, phase: () => number, onStart: () => void, onBlocked: () => void) {
  const audio = new AudioContext()
  const master = audio.createGain()
  master.gain.value = 0
  master.connect(audio.destination)
  let live = true
  const timeout = window.setTimeout(blocked, 600)
  function blocked() {
    if (!live) return
    stop()
    onBlocked()
  }
  function stop() {
    if (!live) return
    live = false
    window.clearTimeout(timeout)
    if (master.gain.cancelAndHoldAtTime) master.gain.cancelAndHoldAtTime(audio.currentTime)
    else master.gain.cancelScheduledValues(audio.currentTime)
    master.gain.setTargetAtTime(0, audio.currentTime, 0.01)
    window.setTimeout(() => void audio.close().catch(() => {}), 70)
  }
  void audio
    .resume()
    .then(async () => {
      if (!live) return
      if (audio.state !== 'running') return blocked()
      window.clearTimeout(timeout)
      const buffer = await (score ??= renderCue(seconds).catch((err) => {
        score = undefined
        throw err
      }))
      if (!live) return
      const offset = phase() * seconds
      if (offset >= seconds) {
        stop()
        return
      }
      const player = audio.createBufferSource()
      player.buffer = buffer
      player.connect(master)
      master.gain.setValueAtTime(0, audio.currentTime)
      master.gain.linearRampToValueAtTime(1, audio.currentTime + 0.04)
      player.onended = stop
      player.start(0, offset)
      onStart()
    })
    .catch(blocked)
  return stop
}
