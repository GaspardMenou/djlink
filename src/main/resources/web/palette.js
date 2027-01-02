// Display remapping only. The original waveform samples stay intact.
class WavePalette {
  static presets = {
    bands: ['3 bandes', ['#3579ff','#ff993f','#eafaff']],
    original: ['Original', null],
    deck: ['Par deck', null],
    ice: ['Glacier', ['#3256ed','#15bfff','#c8ffff']],
    fire: ['Braise', ['#bc2743','#ff7037','#ffe488']],
    neon: ['Néon', ['#7846e8','#fb52c6','#ffe2fc']],
    mono: ['Blanc', ['#8d9eae','#c6d6e5','#ffffff']],
    custom: ['Personnalisé', null]
  };
  mode = 'bands';
  custom = ['#305cee','#1aeaca','#fff292'];
  revision = 0;
  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem('djlink.palette'));
      if (saved && Object.hasOwn(WavePalette.presets, saved.mode)) this.mode = saved.mode;
      if (Array.isArray(saved?.custom) && saved.custom.length === 3 && saved.custom.every(v => /^#[0-9a-f]{6}$/i.test(v)))
        this.custom = saved.custom;
    } catch { /* Defaults also work when storage is disabled. */ }
  }
  colors(wave, deck) {
    if (this.mode === 'original' || this.mode === 'bands') return wave.samples.map(s => 'rgb(' + s[1] + ',' + s[2] + ',' + s[3] + ')');
    const stops = this.mode === 'custom' ? this.custom : this.mode === 'deck'
      ? ['#28364e',colors[deck-1],'#ffffff'] : WavePalette.presets[this.mode][1];
    const rgb = stops.map(hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)));
    const ramp = Array.from({length:32}, (_,i) => {
      const t = i/31*2, j = t < 1 ? 0 : 1;
      return 'rgb(' + rgb[j].map((v,c) => Math.round(v+(rgb[j+1][c]-v)*(t-j))).join(',') + ')';
    });
    return wave.samples.map(s => ramp[s[0]]);
  }
  bind() {
    const choices = $('palette-choices');
    const pickers = [...document.querySelectorAll('#custom-colors input')];
    const refresh = () => {
      $('band-legend').hidden = this.mode !== 'bands';
      for (const button of choices.children)
        button.setAttribute('aria-pressed',String(button.value === this.mode));
      pickers.forEach((input,i) => { input.value = this.custom[i]; });
    };
    const choose = mode => {
      this.mode = mode; this.revision++;
      try { localStorage.setItem('djlink.palette',JSON.stringify({mode,custom:this.custom})); } catch {}
      refresh();
    };
    for (const [mode,[label,stops]] of Object.entries(WavePalette.presets)) {
      if (mode === 'custom') continue;
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'quiet'; button.value = mode;
      const swatch = document.createElement('span');
      const list = stops || (mode === 'deck' ? colors : ['#3865ff','#00dcf6','#ffce63','#f9458a']);
      for (const color of list) {
        const bar = document.createElement('i'); bar.style.background = color; swatch.append(bar);
      }
      button.append(swatch,label); button.onclick = () => choose(mode);
      choices.append(button);
    }
    $('custom-preset').onclick = () => choose('custom');
    pickers.forEach((input,i) => {
      input.oninput = () => { this.custom[i] = input.value; choose('custom'); };
    });
    $('palette-open').onclick = () => $('palette-dialog').showModal();
    refresh();
  }
}
const wavePalette = new WavePalette();
