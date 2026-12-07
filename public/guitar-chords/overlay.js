// 演出模式的画面叠加：标题、当前镜头、和弦名、段落、节拍点与进度。
const SECTIONS = ['低音引子', '主题进入', '第二声部模仿'];
const BASE_SUBTITLE = '帕赫贝尔 · 指弹改编 · 76 BPM';

export function makeOverlay(view) {
  const root = document.createElement('div');
  root.className = 'stage-overlay';
  root.hidden = true;
  root.innerHTML = `
    <div class="ov-head">
      <div class="ov-title"><b>CANON IN D</b><span>${BASE_SUBTITLE}</span></div>
      <div class="ov-shot"><i></i><span></span></div>
    </div>
    <div class="ov-chord"><b></b><span></span></div>
    <div class="ov-foot">
      <div class="ov-dots">${'<i></i>'.repeat(8)}</div>
      <div class="ov-bar"><i></i></div>
      <div class="ov-sections">${SECTIONS.map(name => `<span>${name}</span>`).join('')}</div>
    </div>`;
  view.append(root);

  const chordName = root.querySelector('.ov-chord b');
  const section = root.querySelector('.ov-chord span');
  const subtitle = root.querySelector('.ov-title span');
  const shot = root.querySelector('.ov-shot span');
  const shotIndex = root.querySelector('.ov-shot i');
  const dots = [...root.querySelectorAll('.ov-dots i')];
  const bar = root.querySelector('.ov-bar i');
  const sectionLabels = [...root.querySelectorAll('.ov-sections span')];
  let lastChord = null;
  let lastShot = null;
  let lastCycle = null;

  return {
    root,
    show(on) { root.hidden = !on; },
    update({ chord, pass, index, shotLabel, shotNumber, progress, fade, cycle = 0, loop = false }) {
      if (chord !== lastChord) {
        chordName.textContent = chord ?? '';
        chordName.classList.remove('is-new');
        void chordName.offsetWidth;
        chordName.classList.add('is-new');
        lastChord = chord;
      }
      section.textContent = SECTIONS[Math.min(pass ?? 0, 2)];
      sectionLabels.forEach((label, i) => label.classList.toggle('is-on', i === Math.min(pass ?? 0, 2)));
      if (shotLabel !== lastShot) {
        shot.textContent = shotLabel;
        shotIndex.textContent = String(shotNumber).padStart(2, '0');
        lastShot = shotLabel;
      }
      // 循环时在副标题里标出圈数，首圈不显示。
      const cycleText = loop && cycle > 0 ? ` · 循环第 ${cycle + 1} 圈` : '';
      if (cycleText !== lastCycle) {
        subtitle.textContent = BASE_SUBTITLE + cycleText;
        lastCycle = cycleText;
      }
      dots.forEach((dot, i) => dot.classList.toggle('is-on', i === index));
      bar.style.transform = `scaleX(${progress})`;
      root.style.opacity = String(1 - fade);
    },
  };
}
