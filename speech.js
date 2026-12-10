import { AUDIO_CLIPS } from './audio-manifest.js';

const LANGUAGE = 'ko-KR';
const SLOW_RATE = 0.72;

export function pronunciationUrl(text, provider) {
  const korean = text.normalize('NFC').trim();
  if (!korean || !/\p{Script=Hangul}/u.test(korean)) return null;
  if (provider === 'dictionary') {
    const url = new URL('https://krdict.korean.go.kr/chn/dicMarinerSearch/search');
    url.search = new URLSearchParams({ mainSearchWord: korean, nation: 'chn', nationCode: '11' });
    return url.href;
  }
  if (provider !== 'google') return null;
  const url = new URL('https://translate.google.com/');
  url.search = new URLSearchParams({ sl: 'ko', tl: 'zh-CN', text: korean, op: 'translate' });
  return url.href;
}

export class KoreanSpeech {
  constructor({
    synth = globalThis.speechSynthesis,
    Utterance = globalThis.SpeechSynthesisUtterance,
    Audio = globalThis.Audio,
    show = () => {},
  } = {}) {
    this.synth = synth;
    this.Utterance = Utterance;
    this.Audio = Audio;
    this.show = show;
    this.current = null;
  }

  voice() {
    const voices = this.synth?.getVoices() ?? [];
    return voices.find(voice => voice.localService && /^ko[-_]kr$/iu.test(voice.lang))
      ?? voices.find(voice => voice.localService && /^ko$/iu.test(voice.lang));
  }

  stop() {
    const current = this.current;
    if (!current) return;
    this.current = null;
    clearTimeout(current.timer);
    current.playing(false);
    if (current.audio) {
      current.audio.onended = null;
      current.audio.onerror = null;
      current.audio.onplaying = null;
      current.audio.pause();
    } else {
      this.synth?.cancel();
    }
  }

  play(text, slow = false, failure = this.show, playing = () => {}) {
    this.stop();
    text = text.normalize('NFC').trim();
    const clip = AUDIO_CLIPS.get(text);
    if (clip && this.Audio) {
      try {
        const file = new URL(`./audio/${clip}${slow ? '-slow' : ''}.wav`, import.meta.url).href;
        const audio = new this.Audio(file);
        const playback = { audio, playing };
        this.current = playback;
        const fallback = () => {
          if (this.current !== playback) return;
          this.stop();
          this.playNative(text, slow, failure, playing);
        };
        audio.onended = () => {
          if (this.current === playback) this.stop();
        };
        audio.onerror = fallback;
        audio.onplaying = () => {
          if (this.current !== playback) return;
          clearTimeout(playback.timer);
          playing(true);
        };
        playback.timer = setTimeout(fallback, 5000);
        // Start the file directly inside the click handler, including in Safari.
        Promise.resolve(audio.play()).catch(fallback);
        return true;
      } catch {
        this.stop();
      }
    }
    return this.playNative(text, slow, failure, playing);
  }

  playNative(text, slow, failure, playing) {
    const voice = this.voice();
    if (!voice || !this.Utterance || !this.synth) {
      failure('未找到本机韩语语音。');
      return false;
    }
    const utterance = new this.Utterance(text);
    utterance.lang = LANGUAGE;
    utterance.voice = voice;
    utterance.rate = slow ? SLOW_RATE : 1;
    const playback = { utterance, playing };
    this.current = playback;
    const fail = () => {
      if (this.current !== playback) return;
      this.stop();
      failure('韩语朗读播放失败。');
    };
    playback.timer = setTimeout(fail, 5000);
    utterance.onstart = () => {
      if (this.current !== playback) return;
      clearTimeout(playback.timer);
      playback.started = true;
      playing(true);
    };
    utterance.onend = () => {
      if (this.current !== playback) return;
      if (!playback.started) return fail();
      clearTimeout(playback.timer);
      this.current = null;
      playing(false);
    };
    utterance.onerror = fail;
    try {
      if (this.synth.paused) this.synth.resume();
      this.synth.speak(utterance);
      return true;
    } catch {
      fail();
      return false;
    }
  }
}
