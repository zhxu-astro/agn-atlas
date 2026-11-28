// Original ambient score. All notes are synthesized locally after a user gesture.
const toggle = document.querySelector('#musicToggle');
const chords = [[50,57,64,69],[46,53,60,65],[53,60,67,72],[48,55,62,67]];
let context;
let timer;

function playChord(index) {
  const start = context.currentTime;
  chords[index].forEach((note, voice) => {
    const osc = context.createOscillator();
    const gain = context.createGain();
    const t = start + voice * 0.32;
    osc.frequency.value = 440 * 2 ** ((note - 69) / 12);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.035, t + 1.7);
    gain.gain.linearRampToValueAtTime(0, t + 6.6);
    osc.connect(gain).connect(context.destination);
    osc.onended = () => {osc.disconnect(); gain.disconnect();};
    osc.start(t); osc.stop(t + 6.7);
  });
  timer = setTimeout(() => playChord((index + 1) % chords.length), 6800);
}

toggle.onclick = async () => {
  toggle.disabled = true;
  try {
    if (context) {
      clearTimeout(timer);
      await context.close();
      context = null;
    } else {
      context = new AudioContext();
      await context.resume();
      playChord(0);
    }
    toggle.setAttribute('aria-pressed', String(Boolean(context)));
    toggle.textContent = context ? 'Music: on' : 'Music: off';
  } catch {
    clearTimeout(timer);
    if (context && context.state !== 'closed') await context.close().catch(() => {});
    context = null;
    toggle.textContent = 'Music unavailable';
    toggle.setAttribute('aria-pressed','false');
  } finally { toggle.disabled = false; }
};
