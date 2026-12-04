const avatarFace = (() => {
  const layer = document.querySelector('#avatar-face');
  const portrait = document.querySelector('#iris-avatar img');
  const pen = layer.getContext('2d');
  const vowelPoses = {
    a: { open: 1, width: 1 },
    e: { open: .55, width: 1.07 },
    i: { open: .33, width: 1.09 },
    o: { open: .78, width: .77 },
    u: { open: .47, width: .72 },
  };
  let timeline;
  let nextBlink = 0;

  function beginSpeech(text, rate) {
    const words = [];
    const cues = [];
    let offset = 0;

    for (const { 0: part, index } of text.matchAll(/[\p{L}\p{N}]+|[.,;:!?…]/gu)) {
      if (/^[.,;:!?…]$/.test(part)) {
        offset += /[.,;:]$/.test(part) ? 145 : 245;
        continue;
      }
      const letters = part.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
      const vowels = letters.match(/[aeiou]/g) ?? ['e'];
      const duration = Math.min(620, 110 + 36 * letters.length) / rate;
      const beat = duration / vowels.length;
      words.push({ index, offset });
      for (const [syllable, vowel] of vowels.entries()) {
        cues.push({ start: offset + syllable * beat, beat, pose: vowelPoses[vowel] });
      }
      offset += duration + 30;
    }

    timeline = { words, cues, anchor: performance.now(), offset: 0 };
  }

  function alignSpeech(charIndex) {
    const word = timeline?.words.find((entry) => entry.index === charIndex);
    if (!word) return;
    timeline.anchor = performance.now();
    timeline.offset = word.offset;
  }

  function getPose(now) {
    if (!timeline) return null;
    const time = now - timeline.anchor + timeline.offset;
    const cue = timeline.cues.find(({ start, beat }) => time >= start && time < start + beat);
    if (!cue) return null;
    const progress = (time - cue.start) / cue.beat;
    const envelope = Math.sin(Math.PI * progress) ** 1.2;
    return { open: cue.pose.open * envelope, width: 1 + (cue.pose.width - 1) * envelope };
  }

  // The landmarks are measured in pixels in the supplied 736 × 1304 portrait.
  function drawMouth({ open, width }) {
    const x = 376;
    const y = 160.8;
    const shift = open * 6;
    const half = 14.4 * width;

    pen.save();
    pen.beginPath();
    pen.ellipse(x, y + 4, 22, 16, 0, 0, Math.PI * 2);
    pen.clip();
    pen.drawImage(portrait, x - 24, y, 48, 12, x - 24, y + shift, 48, 12);
    pen.drawImage(portrait, x - 24, y + 12, 48, 15, x - 24, y + 12 + shift, 48, 15 - shift);

    pen.beginPath();
    pen.moveTo(x - half, y + .6);
    pen.quadraticCurveTo(x, y - 3.3, x + half, y + 1.1);
    pen.quadraticCurveTo(x, y + shift * 1.55, x - half, y + .6);
    pen.fillStyle = '#2c1719';
    pen.fill();
    pen.restore();
  }

  function drawBlink(x, y, close) {
    const left = x - 15;
    const top = y - 9;
    const squeeze = close * 3.6;
    pen.save();
    pen.beginPath();
    pen.ellipse(x, y, 13, 7.5, .12, 0, Math.PI * 2);
    pen.clip();
    pen.drawImage(portrait, left, top, 30, 5, left, top, 30, 5 + squeeze);
    pen.drawImage(portrait, left, y - 4, 30, 8, left, y - 4 + squeeze, 30, 8 - 2 * squeeze);
    pen.drawImage(portrait, left, y + 4, 30, 5, left, y + 4 - squeeze, 30, 5 + squeeze);
    pen.restore();
  }

  function reset() {
    if (!pen) return;
    pen.resetTransform();
    pen.clearRect(0, 0, layer.width, layer.height);
  }

  function draw(now) {
    if (!pen || !portrait.naturalWidth) return;
    const width = layer.clientWidth;
    const height = layer.clientHeight;
    if (!width || !height) return;
    const quality = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * quality);
    const pixelHeight = Math.round(height * quality);
    if (layer.width !== pixelWidth || layer.height !== pixelHeight) {
      layer.width = pixelWidth;
      layer.height = pixelHeight;
    }

    const fit = Math.max(width / portrait.naturalWidth, height / portrait.naturalHeight);
    const horizontal = (width - portrait.naturalWidth * fit) / 2;
    reset();
    pen.setTransform(fit * quality, 0, 0, fit * quality, horizontal * quality, 0);

    if (!nextBlink || now > nextBlink + 165) nextBlink = now + 1800 + Math.random() * 3000;
    const blinkProgress = (now - nextBlink) / 165;
    if (blinkProgress >= 0 && blinkProgress <= 1) {
      const close = Math.sin(blinkProgress * Math.PI);
      drawBlink(361, 114, close);
      drawBlink(405, 120, close);
    }

    const pose = getPose(now);
    if (pose && pose.open > .08) drawMouth(pose);
  }

  function endSpeech() {
    timeline = undefined;
    reset();
  }

  return { beginSpeech, alignSpeech, draw, endSpeech, reset };
})();
