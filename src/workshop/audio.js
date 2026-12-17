// No AudioContext until the user explicitly enables sound.
export class MotorSound {
  toggle() {
    if (!this.context) {
      const ctx = this.context = new AudioContext();
      this.gain = ctx.createGain();
      this.gain.gain.value = 0;
      this.gain.connect(ctx.destination);
      this.voices = [1, 2.02, 4.01].map((ratio, i) => {
        const oscillator = ctx.createOscillator(), level = ctx.createGain();
        oscillator.type = i ? 'sine' : 'triangle';
        level.gain.value = [.6, .21, .08][i];
        oscillator.connect(level).connect(this.gain);
        oscillator.start();
        return { oscillator, ratio };
      });
    }
    this.context.resume();
    this.enabled = !this.enabled;
  }
  update(rpm) {
    if (!this.context) return;
    const now = this.context.currentTime;
    for (const { oscillator, ratio } of this.voices) oscillator.frequency.setTargetAtTime((34 + rpm * .075) * ratio, now, .03);
    this.gain.gain.setTargetAtTime(this.enabled && rpm > 0 ? .035 + .00002 * rpm : 0, now, .04);
  }
}
