/** 轻量音效模块：Web Audio 实时合成，无需额外音频文件。 */
export class AudioManager {
  constructor() { this.context = null; this.enabled = true; this.master = null; }
  async unlock() {
    if (!this.context) {
      this.context = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.context.createGain();
      this.master.gain.value = .22;
      this.master.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') await this.context.resume();
  }
  setEnabled(enabled) { this.enabled = enabled; if (this.master) this.master.gain.value = enabled ? .22 : 0; }
  tone(from, to, duration, type = 'sine', volume = .18) {
    if (!this.enabled || !this.context) return;
    const t = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, t);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + duration);
    gain.gain.setValueAtTime(.001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + .025);
    gain.gain.exponentialRampToValueAtTime(.001, t + duration);
    oscillator.connect(gain).connect(this.master);
    oscillator.start(t); oscillator.stop(t + duration + .02);
  }
  play(name) {
    if (!this.enabled || !this.context) return;
    if (name === 'pet') {
      // 低音量、短促的柔和噪声模拟抚摸。
      const length = Math.floor(this.context.sampleRate * .14);
      const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / length);
      const source = this.context.createBufferSource(); source.buffer = buffer;
      const filter = this.context.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 650;
      const gain = this.context.createGain(); gain.gain.value = .12;
      source.connect(filter).connect(gain).connect(this.master); source.start();
      this.tone(58, 52, .18, 'sine', .12);
    } else if (name === 'startled') this.tone(420, 850, .22, 'triangle', .22);
    else if (name === 'pinch') { this.tone(520, 690, .14, 'sine', .16); setTimeout(() => this.tone(680, 540, .18, 'sine', .13), 110); }
    else if (name === 'purr') {
      // 低沉的呼噜：两个低频音叠加，模拟持续的喉音
      this.tone(46, 40, .55, 'sine', .2);
      setTimeout(() => this.tone(44, 38, .5, 'sine', .14), 120);
    }
  }
}
