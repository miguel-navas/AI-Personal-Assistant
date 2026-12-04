const backdrop = document.querySelector('#backdrop');
const backdropContext = backdrop.getContext('2d');
let backdropScene;
let backdropTime = 0;

function resizeBackdrop() {
  const { clientWidth: width, clientHeight: height } = backdrop;
  if (!width || !height) return;

  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(width * scale);
  const pixelHeight = Math.round(height * scale);
  if (backdropScene && backdrop.width === pixelWidth && backdrop.height === pixelHeight) return;

  backdrop.width = pixelWidth;
  backdrop.height = pixelHeight;
  const pen = backdropContext;
  pen.setTransform(scale, 0, 0, scale, 0, 0);

  const atmosphere = pen.createRadialGradient(width * .49, height * .47, 0, width * .49, height * .47, Math.max(width, height) * .67);
  atmosphere.addColorStop(0, '#10101c');
  atmosphere.addColorStop(1, '#08080c');

  // Keep the network in place each time the same viewport is drawn.
  let seed = 7623;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  const density = Math.min(115, Math.max(48, Math.round(width * height / 10000)));
  const range = Math.min(164, Math.max(79, width * .16));
  const layers = [
    { count: Math.round(density * .43), line: '109, 120, 183', dot: '131, 140, 204', opacity: .25, size: 3, drift: 20, reach: range * 1.22 },
    { count: density, line: '112, 135, 201', dot: '145, 173, 248', opacity: .44, size: 1.72, drift: 28, reach: range },
  ];

  for (const layer of layers) {
    const points = Array.from({ length: layer.count }, (_, index) => {
      const x = random() * width;
      const y = random() * height;
      const light = random();
      const phase = index * 2.4;
      const radius = layer.size * (.38 + light * light);
      const opacity = Math.min(.84, layer.opacity * (.36 + light * 1.25));
      return { anchorX: x, anchorY: y, x, y, phase, radius, opacity, speed: .44 + light * .43 };
    });
    const links = [];

    for (const [index, point] of points.entries()) {
      let connections = 0;
      for (let next = index + 1; next < points.length && connections < 3; next += 1) {
        const neighbor = points[next];
        const distance = Math.hypot(neighbor.x - point.x, neighbor.y - point.y);
        if (distance > layer.reach + layer.drift) continue;

        links.push([point, neighbor]);
        connections += 1;
      }
    }
    layer.points = points;
    layer.links = links;
  }

  backdropScene = { width, height, atmosphere, layers };
  renderBackdrop(backdropTime);
}

function renderBackdrop(time) {
  if (!backdropScene) return;
  backdropTime = time;
  const { width, height, atmosphere, layers } = backdropScene;
  const pen = backdropContext;
  pen.fillStyle = atmosphere;
  pen.fillRect(0, 0, width, height);
  const seconds = time / 1000;

  for (const layer of layers) {
    for (const point of layer.points) {
      const phase = point.phase;
      const turn = seconds * point.speed;
      point.x = point.anchorX + layer.drift * (Math.sin(phase + turn) - Math.sin(phase)) * .55;
      point.y = point.anchorY + layer.drift * (Math.cos(phase * 1.3 + turn * .82) - Math.cos(phase * 1.3)) * .55;
    }

    pen.lineWidth = layer.size > 2 ? 2.4 : .85;
    pen.strokeStyle = `rgb(${layer.line})`;
    for (const [point, neighbor] of layer.links) {
      const distance = Math.hypot(neighbor.x - point.x, neighbor.y - point.y);
      if (distance >= layer.reach) continue;

      pen.globalAlpha = (1 - distance / layer.reach) * layer.opacity;
      pen.beginPath();
      pen.moveTo(point.x, point.y);
      pen.lineTo(neighbor.x, neighbor.y);
      pen.stroke();
    }

    pen.fillStyle = `rgb(${layer.dot})`;
    for (const { x, y, radius, opacity } of layer.points) {
      pen.globalAlpha = opacity * .13;
      pen.beginPath();
      pen.arc(x, y, radius * 2.3, 0, Math.PI * 2);
      pen.fill();
      pen.globalAlpha = opacity;
      pen.beginPath();
      pen.arc(x, y, radius, 0, Math.PI * 2);
      pen.fill();
    }
  }
  pen.globalAlpha = 1;
}

if (backdropContext) {
  window.addEventListener('resize', resizeBackdrop);
  resizeBackdrop();
}
