export function playLoginWelcome({ preferences = {}, shopName = '', ownerName = '' } = {}) {
  const audio = preferences || {};
  if (audio.startup_chime !== false) {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) {
        const context = new AudioContext();
        const now = context.currentTime;
        [523.25, 659.25, 783.99].forEach((frequency, index) => {
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          const start = now + index * 0.13;
          oscillator.type = 'sine';
          oscillator.frequency.value = frequency;
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.09, start + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
          oscillator.connect(gain);
          gain.connect(context.destination);
          oscillator.start(start);
          oscillator.stop(start + 0.25);
        });
        window.setTimeout(() => context.close(), 650);
      }
    } catch (_error) {
      // Audio may be unavailable or blocked by browser policy.
    }
  }

  if (audio.login_voice === false || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
  const chosenName = audio.greeting_name === 'owner' ? ownerName : shopName;
  const greeting = chosenName
    ? `Welcome to CyclePro ERP by Tech Vision, ${chosenName}.`
    : 'Welcome to CyclePro ERP by Tech Vision.';
  window.speechSynthesis.cancel();
  const utterance = new window.SpeechSynthesisUtterance(greeting);
  utterance.rate = 0.95;
  utterance.pitch = 1.02;
  window.speechSynthesis.speak(utterance);
}
