// 在未自定颜色的样张 index.html 中执行；用同一预设首次选中时的实际图色作基准。
(() => {
  const presets = [...document.querySelectorAll('#pal button[data-k]')];
  const initial = presets.find(button => button.getAttribute('aria-pressed') === 'true');
  if (!initial || presets.length < 2) throw Error('请先打开带预设配色的样张页');
  const accent = document.getElementById('cAcc'), flow = document.getElementById('cFlow');
  function color(name) {
    return getComputedStyle(document.querySelector(`#flow [fill="var(--${name})"]`)).fill;
  }
  function read() {
    for (const [input, name] of [[accent, 'accent'], [flow, 'flow']]) {
      const swatch = document.createElement('span');
      swatch.style.color = input.value;
      if (swatch.style.color !== color(name)) throw Error(`${name} 色值框和图形不一致：${input.value} / ${color(name)}`);
    }
    return [color('accent'), color('ramp'), color('flow'), color('k-d1e2e4')];
  }
  let checks = 0;
  try {
    const expected = presets.map(button => { button.click(); return read(); });
    for (const [i, button] of presets.entries()) {
      for (const inputs of [[flow], [accent], [accent, flow]]) {
        presets[(i + 1) % presets.length].click();
        for (const input of inputs) {
          input.value = input === accent ? '#ad128a' : '#00ff00';
          input.dispatchEvent(new Event('input', {bubbles: true}));
        }
        read();
        button.click();
        if (read().some((value, k) => value !== expected[i][k])) throw Error(`${button.textContent} 的颜色未复原`);
        checks++;
      }
    }
  } finally {
    initial.click();
  }
  return `${checks} 次预设切换通过`;
})();
