'use client';

let audioContext: AudioContext | null = null;
const activeIntervals: Map<string, NodeJS.Timeout> = new Map();

// Initialize AudioContext on the client side
function getAudioContext() {
  if (typeof window !== 'undefined' && !audioContext) {
    try {
      audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    } catch (e) {
      console.error('Web Audio API is not supported in this browser.');
    }
  }
  return audioContext;
}

function playSingleBeep(ctx: AudioContext) {
    if (ctx.state === 'suspended') {
        ctx.resume();
    }
    const oscillator1 = ctx.createOscillator();
    const oscillator2 = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator1.frequency.setValueAtTime(880, ctx.currentTime);
    oscillator2.frequency.setValueAtTime(1046.50, ctx.currentTime);
    oscillator1.type = 'sine';
    oscillator2.type = 'sine';

    oscillator1.connect(gainNode);
    oscillator2.connect(gainNode);
    gainNode.connect(ctx.destination);

    gainNode.gain.setValueAtTime(0, ctx.currentTime);
    gainNode.gain.linearRampToValueAtTime(0.8, ctx.currentTime + 0.01);
    gainNode.gain.setValueAtTime(0.8, ctx.currentTime + 0.3);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);

    oscillator1.start(ctx.currentTime);
    oscillator2.start(ctx.currentTime);
    oscillator1.stop(ctx.currentTime + 0.6);
    oscillator2.stop(ctx.currentTime + 0.6);
}

/**
 * Plays a notification sound in a loop and returns a function to stop it.
 * @param count The number of times to play the sound.
 * @param interval The delay in milliseconds between sounds.
 * @param toastId A unique ID for the toast to manage its sound loop.
 * @returns An object with a `stop` method.
 */
export function playNotificationSoundLoop(count: number, interval: number, toastId: string) {
  const ctx = getAudioContext();
  if (!ctx) return { stop: () => {} };

  // Stop any existing loop for this toastId before starting a new one
  if (activeIntervals.has(toastId)) {
    clearInterval(activeIntervals.get(toastId));
    activeIntervals.delete(toastId);
  }

  let timesPlayed = 0;

  const play = () => {
    if (timesPlayed < count) {
      playSingleBeep(ctx);
      timesPlayed++;
    } else {
      stop();
    }
  };

  play(); // Play the first time immediately
  const intervalId = setInterval(play, interval);
  activeIntervals.set(toastId, intervalId);

  const stop = () => {
    if (activeIntervals.has(toastId)) {
      clearInterval(activeIntervals.get(toastId));
      activeIntervals.delete(toastId);
    }
  };

  return { stop };
}
