(() => {
  "use strict";

  const canvas = document.getElementById("stage");
  let context = canvas.getContext("2d");
  const phase = document.getElementById("phase");
  const segments = [...document.querySelectorAll(".progress i")];
  const smallScreen = matchMedia("(max-width: 720px)");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const palette = getComputedStyle(document.documentElement);
  const color = Object.fromEntries(
    ["paper", "stage", "line", "muted", "ink", "accent", "blush", "skin", "brown", "sand", "sage", "green", "shadow"]
      .map(name => [name, palette.getPropertyValue("--" + name).trim()])
  );

  const duration = 18200;
  const delivery = 15150;
  const positions = [98, 305, 512, 719, 926];
  const roles = ["Пользователь", "Проверяющий", "Офицер", "Мастер", "Форматировщик"];
  const phases = [
    [0, "Загрузка сценария"],
    [2200, "Распознаём сценарий"],
    [4700, "Офицер изучает сюжет"],
    [7630, "Мастер дорабатывает текст"],
    [11020, "Добавляем таймкоды"],
    [delivery, "Две версии готовы"]
  ];
  const exampleScenes = [
    ["00:00", "НАТ. УЛИЦА"],
    ["00:18", "ИНТ. МАСТЕРСКАЯ"],
    ["00:42", "ИНТ. ЗАЛ"]
  ];
  const scenes = exampleScenes.slice();

  const clamp = value => Math.max(0, Math.min(1, value));
  const mix = (from, to, p) => from + (to - from) * p;
  const linear = (t, start, length) => clamp((t - start) / length);
  const smooth = (t, start, length) => {
    const p = linear(t, start, length);
    return p * p * (3 - 2 * p);
  };
  const envelope = (t, start, end, fade = 240) => smooth(t, start, fade) * (1 - smooth(t, end - fade, fade));

  function path(draw, fill, stroke, weight = 1.8) {
    context.beginPath();
    draw(context);
    if (fill) {
      context.fillStyle = color[fill];
      context.fill();
    }
    if (stroke) {
      context.strokeStyle = color[stroke];
      context.lineWidth = weight;
      context.stroke();
    }
  }
  function rect(x, y, width, height, radius, fill, stroke, weight) {
    path(c => c.roundRect(x, y, width, height, radius), fill, stroke, weight);
  }
  function oval(x, y, rx, ry, fill, stroke, weight) {
    path(c => c.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI), fill, stroke, weight);
  }
  function line(points, stroke = "ink", weight = 1.8) {
    path(c => {
      c.moveTo(...points[0]);
      for (const point of points.slice(1)) c.lineTo(...point);
    }, null, stroke, weight);
  }
  function label(value, x, y, size, { fill = "ink", weight = 600, align = "left", mono = false } = {}) {
    context.font = weight + " " + size + "px " + (mono ? "Consolas, monospace" : "'Segoe UI', system-ui, sans-serif");
    context.fillStyle = color[fill];
    context.textAlign = align;
    context.textBaseline = "alphabetic";
    context.fillText(value, x, y);
  }
  function at(x, y, draw, angle = 0, scale = 1, opacity = 1) {
    if (opacity <= 0) return;
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.scale(scale, scale);
    context.globalAlpha *= opacity;
    draw();
    context.restore();
  }
  function tick(x, y, scale = 1, shade = "green") {
    at(x, y, () => line([[-5, 0], [-1, 4], [6, -4]], shade, 2), 0, scale);
  }

  function documentIcon(kind) {
    if (kind === "case") {
      path(c => {
        c.moveTo(-20, -13); c.lineTo(-7, -13); c.lineTo(-3, -18);
        c.lineTo(17, -18); c.quadraticCurveTo(20, -18, 20, -14);
        c.lineTo(20, 13); c.quadraticCurveTo(20, 16, 16, 16);
        c.lineTo(-16, 16); c.quadraticCurveTo(-20, 16, -20, 12);
        c.closePath();
      }, "blush", "accent", 1.6);
      line([[-19, -8], [19, -8]], "accent", 1.2);
      label("ДЕЛО", 0, 7, 9, { fill: "accent", weight: 750, align: "center" });
      return;
    }
    path(c => {
      c.moveTo(-14, -20); c.lineTo(5, -20); c.lineTo(14, -11);
      c.lineTo(14, 17); c.quadraticCurveTo(14, 20, 11, 20);
      c.lineTo(-11, 20); c.quadraticCurveTo(-14, 20, -14, 17);
      c.closePath();
    }, "paper", kind === "timed" ? "accent" : "ink", 1.5);
    line([[5, -19], [5, -11], [13, -11]], kind === "timed" ? "accent" : "ink", 1.3);
    [-5, 1, 7, 13].slice(0, kind === "draft" ? 3 : 4).forEach((y, index) => {
      if (kind === "timed") oval(-7, y, 1.4, 1.4, "accent");
      line([[kind === "timed" ? -3 : -8, y], [index % 2 === 0 ? 8 : 4, y]], index === 0 ? "accent" : "muted", 1.15);
    });
  }

  function head(index, gaze, blink, smile) {
    path(c => {
      c.moveTo(-20, -8);
      c.bezierCurveTo(-22, -24, -10, -31, 3, -28);
      c.bezierCurveTo(16, -27, 21, -18, 21, -7);
      c.quadraticCurveTo(21, -2, 25, 4);
      c.quadraticCurveTo(27, 7, 21, 8);
      c.bezierCurveTo(20, 20, 13, 25, 4, 25);
      c.quadraticCurveTo(-10, 25, -16, 11);
      c.bezierCurveTo(-24, 13, -29, 2, -24, -1);
      c.quadraticCurveTo(-21, -3, -18, 0);
      c.closePath();
    }, "skin", "ink", 1.45);

    if (index === 2) {
      path(c => {
        c.moveTo(-24, -10); c.lineTo(-27, -23);
        c.quadraticCurveTo(-6, -38, 18, -28); c.lineTo(25, -17);
        c.quadraticCurveTo(33, -16, 35, -10);
        c.quadraticCurveTo(9, -6, -24, -10); c.closePath();
      }, "ink", "ink");
      line([[-24, -15], [21, -17]], "sand", 1.6);
      oval(3, -21, 2.5, 2.5, "sand");
    } else {
      path(c => {
        c.moveTo(-22, 3);
        if (index === 3) {
          c.bezierCurveTo(-44, -30, -17, -40, 4, -31);
          c.bezierCurveTo(25, -36, 27, -23, 19, -16);
          c.quadraticCurveTo(4, -11, -7, -19);
        } else if (index === 1) {
          c.bezierCurveTo(-31, -15, -28, -34, -8, -33);
          c.quadraticCurveTo(14, -35, 22, -16);
          c.quadraticCurveTo(16, -10, 8, -20);
          c.quadraticCurveTo(3, -12, -9, -17);
        } else if (index === 4) {
          c.bezierCurveTo(-26, -6, -34, -23, -14, -29);
          c.quadraticCurveTo(-10, -38, 1, -31);
          c.quadraticCurveTo(15, -35, 20, -20);
          c.quadraticCurveTo(6, -17, -5, -20);
        } else {
          c.bezierCurveTo(-38, -18, -20, -34, -9, -32);
          c.quadraticCurveTo(5, -40, 19, -24);
          c.quadraticCurveTo(25, -17, 15, -15);
          c.quadraticCurveTo(3, -14, -6, -19);
        }
        c.quadraticCurveTo(-12, -7, -17, -5); c.closePath();
      }, index === 3 ? "brown" : "ink", "ink", 1.25);
    }

    const eyeY = -1 + gaze;
    if (index === 1 || index === 2 || index === 3) {
      path(c => {
        c.moveTo(1, eyeY - 5.3);
        c.quadraticCurveTo(4, eyeY - (index === 2 ? 6 : 8), 7, eyeY - 6);
      }, null, index === 3 ? "brown" : "ink", 1.25);
    }
    if (index === 4) {
      oval(3, 0, 8, 7, null, "ink", 1.5);
      oval(20, 0, 7, 7, null, "ink", 1.5);
      line([[11, -1], [13, -1]], "ink", 1.3);
    }
    for (const eyeX of [5, 18]) {
      if (blink) line([[eyeX - 2, eyeY], [eyeX + 2, eyeY]], "ink", 1.45);
      else oval(eyeX + gaze * .35, eyeY, 1.45, 2.15, "ink");
    }
    path(c => {
      c.moveTo(9, 13);
      c.quadraticCurveTo(14, smile ? 20 : 15, 18, smile ? 11 : 13);
    }, null, "ink", 1.45);
  }

  function sleeveShape(shoulder, hand, lift) {
    const [sx, sy] = shoulder;
    const [hx, hy] = hand;
    const ex = mix(sx, hx, .40) - 5;
    const ey = Math.max(sy + 22, hy + lift);
    const upper = Math.hypot(ex - sx, ey - sy);
    const lower = Math.hypot(hx - ex, hy - ey);
    const ux = (ex - sx) / upper, uy = (ey - sy) / upper;
    const vx = (hx - ex) / lower, vy = (hy - ey) / lower;
    const wx = hx - vx * 5, wy = hy - vy * 5;
    const sleeve = new Path2D();
    sleeve.moveTo(sx - uy * 9, sy + ux * 9);
    sleeve.quadraticCurveTo(ex - uy * 8, ey + ux * 8, ex - vy * 7, ey + vx * 7);
    sleeve.quadraticCurveTo(mix(ex, wx, .55) - vy * 6, mix(ey, wy, .55) + vx * 6, wx - vy * 4.7, wy + vx * 4.7);
    sleeve.lineTo(wx + vy * 4.7, wy - vx * 4.7);
    sleeve.quadraticCurveTo(ex + vy * 6, ey - vx * 6, ex + uy * 6, ey - ux * 6);
    sleeve.lineTo(sx + uy * 9, sy - ux * 9);
    sleeve.quadraticCurveTo(sx - ux * 13, sy - uy * 13, sx - uy * 9, sy + ux * 9);
    sleeve.closePath();
    const fold = new Path2D();
    fold.moveTo(ex - ux * 10 + uy * 7, ey - uy * 10 - ux * 7);
    fold.quadraticCurveTo(ex + uy * 6, ey - ux * 6, ex + vx * 10 + vy * 6, ey + vy * 10 - vx * 6);
    return { sleeve, fold, hx, hy, angle: Math.atan2(vy, vx) };
  }

  function handAt(arm) {
    at(arm.hx, arm.hy, () => {
      path(c => {
        c.moveTo(-8, -3.2);
        c.quadraticCurveTo(-4, -3, -1.5, -5.3);
        c.quadraticCurveTo(2, -7.5, 2.8, -4.1);
        c.bezierCurveTo(8, -4, 8, .8, 4.4, 2.9);
        c.quadraticCurveTo(1, 5.3, -7.5, 3.2);
        c.closePath();
      }, "skin", "ink", 1.25);
    }, arm.angle);
  }

  function clothing(pieces, shade) {
    context.strokeStyle = color.ink;
    context.lineWidth = 2.5;
    for (const piece of pieces) context.stroke(piece);
    context.fillStyle = color[shade];
    for (const piece of pieces) context.fill(piece);
  }

  function seatedLeg(hip, knee, foot, shade) {
    path(c => {
      c.moveTo(hip - 7, -48);
      c.quadraticCurveTo(hip + 4, -45, knee + 1, -35);
      c.quadraticCurveTo(knee + 8, -33, knee + 8, -26);
      c.lineTo(foot + 5.5, -4);
      c.lineTo(foot - 5.5, -4);
      c.lineTo(knee - 6, -23);
      c.quadraticCurveTo(hip - 11, -25, hip - 11, -35);
      c.closePath();
    }, shade, "ink", 1.35);
    path(c => {
      c.moveTo(foot - 6, -8);
      c.quadraticCurveTo(foot, -6, foot + 5, -8);
      c.quadraticCurveTo(foot + 8, -4, foot + 13, -3.8);
      c.quadraticCurveTo(foot + 17, -3, foot + 16, .5);
      c.quadraticCurveTo(foot + 3, 2, foot - 7, .5);
      c.quadraticCurveTo(foot - 8, -3, foot - 6, -8);
    }, "ink");
  }

  function checker(t) {
    at(34, -67, () => {
      rect(-15, -22, 31, 42, 4, "paper", "ink", 1.55);
      rect(-6, -25, 13, 6, 2, "sage", "ink", 1.3);
      [-10, 0, 10].forEach((y, index) => {
        rect(-9, y - 2.5, 5, 5, 1, null, "line", 1);
        line([[1, y], [10, y]], "muted", 1.35);
        const progress = smooth(t, 2510 + index * 350, 190);
        at(-6, y, () => tick(0, 0, .56), 0, mix(.6, 1, progress), progress);
      });
    }, -.09);

    const approval = envelope(t, 3490, 4560, 190);
    at(50, -117 + (1 - approval) * 7, () => {
      oval(0, 0, 12, 12, "paper", "green", 1.65);
      tick(0, 0, .85);
    }, 0, 1, approval);
  }

  function plot() {
    at(33, -62, () => {
      rect(-22, -18, 44, 37, 4, "paper", "ink", 1.5);
      line([[-15, 10], [-7, -1], [3, 3], [13, -10]], "accent", 1.3);
      for (const [x, y] of [[-15, 10], [-7, -1], [3, 3], [13, -10]]) {
        oval(x, y, 2.1, 2.1, "paper", "accent", 1);
      }
    }, -.12);
  }

  function lens(x, y) {
    at(x, y, () => {
      line([[-9, 9], [-23, 23]], "ink", 7);
      line([[-9, 9], [-23, 23]], "sand", 4);
      context.save();
      context.globalAlpha *= .36;
      oval(0, 0, 15, 15, "paper");
      context.restore();
      oval(0, 0, 15, 15, null, "ink", 2.45);
      path(c => c.arc(0, 0, 10, 3.5, 4.8), null, "paper", 1.8);
    });
  }

  function manuscript(t) {
    rect(-48, -44, 19, 5, 1.5, "paper", "line", 1);
    rect(-45, -49, 18, 5, 1.5, "paper", "line", 1);
    path(c => {
      c.moveTo(5, -64); c.quadraticCurveTo(17, -69, 30, -64);
      c.quadraticCurveTo(44, -69, 57, -64);
      c.lineTo(61, -41); c.quadraticCurveTo(46, -44, 31, -40);
      c.quadraticCurveTo(16, -44, 0, -40); c.closePath();
    }, "paper", "ink", 1.65);
    line([[30, -64], [31, -40]], "line", 1.35);
    for (let index = 0; index < 3; index++) {
      const y = -60 + index * 5.3;
      line([[8, y], [24 - (index % 2) * 4, y]], "line", 1.15);
      const progress = linear(t, 8020 + index * 700, 590);
      if (progress > 0) line([[34, y], [mix(34, 52 - (index % 2) * 3, progress), y]], "accent", 1.15);
    }
  }

  function monitor(t) {
    line([[35, -54], [35, -43]], "ink", 2);
    line([[26, -42], [44, -42]], "ink", 2);
    rect(7, -96, 58, 42, 4, "ink", "ink");
    rect(10, -93, 52, 34, 2, "paper");
    line([[15, -87], [57, -87]], "line", 1);
    scenes.forEach(([time], index) => {
      const progress = smooth(t, 11490 + index * 535, 245);
      const y = -80 + index * 8;
      line([[37, y - 1], [55 - index * 3, y - 1]], "line", 1.6);
      at(15, y, () => label(time, 0, 0, 6.8, { fill: "accent", mono: true }), 0, 1, progress);
    });
    rect(0, -42, 31, 4, 1, "paper", "ink", 1.35);
  }

  function uploadTray(t) {
    rect(16, -45, 39, 8, 3, "sage", "ink", 1.65);
    line([[27, -41], [45, -41]], "muted", 1.15);
    const rise = envelope(t, 440, 1590, 250);
    at(37, -67 - 5 * rise, () => {
      oval(0, 0, 11, 11, "paper", "accent", 1.4);
      line([[0, 5], [0, -5], [-4, -1], [0, -5], [4, -1]], "accent", 1.5);
    }, 0, 1, rise);
  }

  function character(index, t, receiving = false) {
    const [shirt, pants] = [
      ["accent", "ink"], ["sage", "muted"], ["ink", "ink"], ["sand", "brown"], ["blush", "ink"]
    ][index];
    const review = index === 2 ? envelope(t, 4750, 6780, 290) : 0;
    const scan = review * Math.sin((t - 4800) / 252);
    const write = index === 3 ? envelope(t, 7900, 10175, 180) : 0;
    const typing = index === 4 ? envelope(t, 11240, 13280, 190) : 0;
    const send = [
      envelope(t, 545, 1640, 250), envelope(t, 3980, 4650, 180),
      envelope(t, 6770, 7620, 170), envelope(t, 10290, 11020, 170),
      envelope(t, 13320, 14020, 180)
    ][index];
    const nod = index === 1 ? Math.sin(Math.PI * smooth(t, 3450, 430)) : 0;
    const lean = index === 2 ? review * 6 : index === 3 ? write * 8 : index === 4 ? typing * 3 : 0;
    const bodyY = .9 * Math.sin(t / 450 + index * 1.3);
    const blink = (t + index * 718) % 4320 > 4190;
    const neck = [-13 + lean, -90 + bodyY];

    oval(5, 4, 64, 5, "line");
    rect(-46, -64, 12, 33, 5, "line", "muted", 1.45);
    line([[-40, -34], [-42, -4]], "muted", 2);
    line([[-42, -32], [-10, -32], [-5, -6]], "muted", 1.7);
    seatedLeg(-19, 9, 15, pants);
    seatedLeg(-27, -8, -9, pants);

    if (!receiving) {
      line([[-59, -35], [-62, 0]], "muted", 2.2);
      line([[61, -35], [64, 0]], "muted", 2.2);
      rect(-64, -40, 130, 7, 3, "paper", "ink", 1.7);
      if (index === 0) uploadTray(t);
      if (index === 1) checker(t);
      if (index === 2) plot();
      if (index === 3) manuscript(t);
      if (index === 4) monitor(t);
    }

    const checking = envelope(t, 2330, 3410);
    const checkRow = Math.max(0, Math.min(2, Math.floor((t - 2320) / 350)));
    const writingRow = Math.max(0, Math.min(2, Math.floor((t - 8020) / 700)));
    const rowStart = 8020 + writingRow * 700;
    const stroke = linear(t, rowStart, 590) * (1 - smooth(t, rowStart + 590, 110));
    const tipY = -60 + writingRow * 5.3;
    const movingHand = [
      [mix(22, 46, send), mix(-46, -87, send)],
      [mix(mix(18, 26, checking), 53, send), mix(mix(-53, -78 + checkRow * 10, checking), -63, send)],
      [mix(13 + scan * 10, 54, send), mix(-52 + scan * 3, -90, send)],
      [mix(26 + write * (18 - writingRow % 2 * 3) * stroke, 54, send), mix(-57, tipY - 2, write) - send * 18],
      [mix(17 + 3 * typing * Math.sin(t / 55), 44, send), mix(-45 - 3 * typing * Math.sin(t / 59), -71, send)]
    ][index];

    const farHand = receiving ? [-46, -101] : [-6 + typing * 8, -45 - 4 * typing * Math.sin(t / 70)];
    const farArm = sleeveShape([receiving ? -25 : -2 + lean, -78 + bodyY], farHand, 4);
    const nearArm = sleeveShape([receiving ? -1 : -23 + lean, -78 + bodyY], receiving ? [42, -107] : movingHand, 5);
    handAt(farArm);
    clothing([farArm.sleeve], shirt);

    const torso = new Path2D();
    torso.moveTo(-23 + lean, -90 + bodyY);
    torso.bezierCurveTo(-35 + lean, -86 + bodyY, -36, -69, -37, -52);
    torso.quadraticCurveTo(-38, -46, -39, -41);
    torso.bezierCurveTo(-28, -38, -7, -39, 6, -44);
    torso.quadraticCurveTo(3 + lean, -57, 7 + lean, -70 + bodyY);
    torso.quadraticCurveTo(11 + lean, -86 + bodyY, -6 + lean, -91 + bodyY);
    torso.closePath();

    handAt(nearArm);
    clothing([torso, nearArm.sleeve], shirt);
    if (index === 3) {
      path(c => {
        c.moveTo(-20 + lean, -90 + bodyY);
        c.lineTo(-16 + lean, -90 + bodyY); c.lineTo(-12 + lean, -77 + bodyY);
        c.lineTo(1 + lean, -76 + bodyY); c.lineTo(-2 + lean, -88 + bodyY);
        c.quadraticCurveTo(3 + lean, -86 + bodyY, 4 + lean, -83 + bodyY);
        c.quadraticCurveTo(9 + lean, -62 + bodyY, 3, -48);
        c.quadraticCurveTo(-5, -44, -15, -45);
        c.quadraticCurveTo(-10 + lean, -66, -15 + lean, -76 + bodyY);
        c.closePath();
      }, "brown");
      context.fillStyle = color[shirt];
      context.fill(nearArm.sleeve);
    }
    if (index === 1 || index === 2) {
      at(...neck, () => {
        path(c => {
          c.moveTo(-8, -1); c.lineTo(0, 4); c.lineTo(-4, 9); c.lineTo(-12, 2);
          c.moveTo(0, 4); c.lineTo(6, -2); c.lineTo(10, 4); c.lineTo(5, 8);
        }, index === 2 ? "muted" : "paper");
      });
    }
    context.strokeStyle = color[index === 2 ? "muted" : "ink"];
    context.lineWidth = 1.15;
    context.stroke(nearArm.fold);
    at(...neck, () => {
      path(c => {
        c.moveTo(-8, -8); c.lineTo(5, -8); c.lineTo(6, 1);
        c.quadraticCurveTo(3, 7, -3, 4.5);
        c.quadraticCurveTo(-8, 3, -9, .3); c.closePath();
      }, "skin", "ink", 1.2);
    });
    at(-16 + lean, -115 + bodyY + nod * 4, () => {
      head(index, write + review * .8, blink, receiving || nod > .05);
    }, nod * .13 + write * .13 + review * .09, .96);

    if (!receiving) {
      if (index === 2) lens(mix(33 + scan * 10, 34, send), mix(-72 + scan * 3, -58, send));
      if (index === 3) {
        const pencilX = mix(movingHand[0], 38, send);
        const pencilY = mix(movingHand[1], -50, send);
        const pageY = mix(-52, tipY, write);
        line([[pencilX - 9, pencilY - 16], [pencilX + 8, pageY]], "ink", 4);
        line([[pencilX - 9, pencilY - 16], [pencilX + 5, pageY - 2.5]], "accent", 2.2);
        for (let i = 0; i < 2; i++) {
          const effort = write * Math.pow(Math.max(0, Math.sin(t / 174 + i * 1.25)), 2);
          at(-37 - i * 10, -142 - i * 10 - effort * 6, () => {
            path(c => {
              c.moveTo(1, -5); c.quadraticCurveTo(-6, 2, -2, 4);
              c.quadraticCurveTo(3, 5, 1, -5); c.closePath();
            }, "accent");
          }, -.45, mix(.6, 1, effort), effort);
        }
      }
    }
  }

  const figureCanvas = document.createElement("canvas");
  const figureContext = figureCanvas.getContext("2d");
  function paintFigure(index, t, receiving = false) {
    const target = context;
    const density = Math.max(2, Math.min(4, Math.ceil(target.getTransform().a)));
    if (figureCanvas.width !== 152 * density || figureCanvas.height !== 182 * density) {
      figureCanvas.width = 152 * density;
      figureCanvas.height = 182 * density;
    }
    figureContext.setTransform(density, 0, 0, density, 76 * density, 168 * density);
    figureContext.clearRect(-76, -168, 152, 182);
    figureContext.lineJoin = "round";
    figureContext.lineCap = "round";
    context = figureContext;
    try { character(index, t, receiving); }
    finally { context = target; }
    target.drawImage(figureCanvas, -76, -168, 152, 182);
  }

  const transfers = [
    { start: 625, end: 1395, from: [125, 146], to: [134, 228], arc: 105, kind: "draft" },
    { start: 1430, end: 2330, from: [134, 225], to: [337, 198], arc: 70, kind: "draft" },
    { start: 3990, end: 4810, from: [345, 194], to: [543, 193], arc: 77, kind: "case" },
    { start: 6820, end: 7710, from: [550, 170], to: [753, 212], arc: 80, kind: "case" },
    { start: 10270, end: 11120, from: [759, 208], to: [958, 183], arc: 79, kind: "revised" },
    { start: 13280, end: 15190, from: [959, 175], to: [127, 174], arc: 113, kind: "pair" }
  ];

  function flight(transfer, t) {
    const { start, end, from, to, arc, kind } = transfer;
    const progress = linear(t, start, end - start);
    const p = smooth(t, start, end - start);
    const x = mix(from[0], to[0], p);
    const y = mix(from[1], to[1], p) - Math.sin(Math.PI * p) * arc;
    const opacity = envelope(t, start, end, 150);
    if (!opacity) return;

    if (to[0] !== 134) {
      for (let i = 1; i <= 5; i++) {
        const trail = Math.max(0, p - i * (kind === "pair" ? .012 : .032));
        const lag = 1 - i / 6;
        at(mix(from[0], to[0], trail), mix(from[1], to[1], trail) - Math.sin(trail * Math.PI) * arc, () => {
          oval(0, 0, 2.4 * lag, 2.4 * lag, "accent");
        }, 0, 1, lag * opacity * .64);
      }
    }
    const roll = Math.sin(progress * Math.PI * 2) * .19;
    if (kind === "pair") {
      const split = smooth(t, start, 420);
      at(x - 15 * split, y + 5 * split, () => documentIcon("revised"), roll - .11 * split, .83, opacity);
      at(x + 15 * split, y - 5 * split, () => documentIcon("timed"), roll + .12 * split, .83, opacity);
    } else {
      at(x, y, () => documentIcon(kind), roll, .85 + Math.sin(p * Math.PI) * .13, opacity);
    }
  }

  let liveMode = false;
  let customLabel = "";

  function card(t, x, y, timed, mobile) {
    const reveal = smooth(t, delivery + (timed ? 220 : 40), 590);
    const width = mobile ? 218 : 280;
    const height = mobile ? 190 : 222;
    const inset = mobile ? 15 : 22;
    const titleSize = mobile ? 19 : 23;
    const stripe = timed ? "accent" : "muted";

    at(x, y + (1 - reveal) * 18, () => {
      rect(0, 6, width, height, 12, "shadow");
      rect(0, 0, width, height, 12, "paper", timed ? "accent" : "line", timed ? 1.25 : 1);
      at(inset + 11, 27, () => documentIcon(timed ? "timed" : "revised"), timed ? .11 : -.09, .6);
      label(timed ? "Режиссёрский" : (liveMode ? "Чистовой" : "Доработанный"), inset, 67, titleSize, { weight: 700 });
      label("сценарий", inset, 90, titleSize, { weight: 700 });
      line([[inset, 103], [width - inset, 103]], "line", 1);

      scenes.forEach(([time, heading], index) => {
        const rowY = (mobile ? 124 : 128) + index * (mobile ? 23 : 29);
        if (timed) label(time, inset, rowY, mobile ? 11 : 12, { fill: stripe, mono: true });
        label(heading, inset + (timed ? (mobile ? 41 : 49) : 0), rowY, mobile ? 10.5 : 12, { fill: "muted", mono: true });
        if (!mobile) {
          const start = inset + (timed ? 49 : 0);
          line([[start, rowY + 8], [start + (timed ? 67 : 88) - index * 12, rowY + 8]], "line", 1.7);
        }
      });
    }, 0, 1, reveal);
  }

  let activeLabel = "";
  let displayedTime = 0;
  let frame = 0;

  function seek(ms) {
    const t = Math.max(0, Math.min(duration, ms));
    displayedTime = t;
    const mobile = smallScreen.matches;
    const width = mobile ? 490 : 1024;
    const height = mobile ? 527 : 366;
    const index = phases.findLastIndex(([start]) => t >= start);
    const currentLabel = customLabel || (
      t >= 3490 && t < phases[2][0] ? "Формат подтверждён"
        : t >= 13460 && t < delivery ? "Возвращаем две версии" : phases[index][1]
    );
    if (currentLabel !== activeLabel) {
      phase.textContent = currentLabel;
      phase.toggleAttribute("data-done", index === phases.length - 1);
      activeLabel = currentLabel;
    }
    segments.forEach((segment, i) => {
      const start = phases[i][0];
      const end = phases[i + 1]?.[0] ?? 16000;
      segment.style.setProperty("--fill", String(linear(t, start, end - start)));
    });

    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    context.clearRect(0, 0, width, height);
    context.lineCap = "round";
    context.lineJoin = "round";

    const result = smooth(t, delivery - 85, 480);
    const handoffs = [[1630, 850], [4090, 780], [6890, 840], [10380, 790]];
    const next = handoffs.map(([start, span]) => smooth(t, start, span));
    const focus = [1 - next[0], next[0] - next[1], next[1] - next[2], next[2] - next[3], next[3]];
    const focusX = focus.reduce((sum, amount, i) => sum + amount * positions[i], 0);
    const returnPan = smooth(t, 13460, 1690);
    const senderFocus = smooth(t, 14540, 580);
    const camera = mobile ? width / 2 - mix(focusX, positions[0], returnPan) : 0;

    at(camera, mobile ? 67 : 0, () => {
      at(focusX, 194, () => oval(0, 0, 82, 82, "blush"), 0, 1, .82 * (1 - returnPan));
      at(positions[0], 194, () => oval(0, 0, 82, 82, "blush"), 0, 1, .82 * senderFocus);
      const railY = 312;
      line([[positions[0], railY], [positions[4], railY]], "line", 1.2);
      const traveled = t < 13460 ? focusX : positions[4];
      if (traveled > positions[0]) line([[positions[0], railY], [traveled, railY]], "accent", 1.35);

      roles.forEach((role, i) => {
        const prominence = mix(focus[i], Number(i === 0), senderFocus);
        const x = positions[i];
        const roleOpacity = mix(.47, 1, prominence);
        at(x, 273, () => paintFigure(i, t), 0, 1, roleOpacity);
        oval(x, railY, 5, 5, prominence > .5 ? "accent" : "stage", prominence > .5 ? "accent" : "muted", 1.15);
        const edgeDistance = Math.min(x + camera, width - x - camera);
        at(x, 342, () => label(role, 0, 0, mobile ? 17 : 15, {
          fill: prominence > .5 ? "ink" : "muted",
          weight: prominence > .5 ? 700 : 550,
          align: "center"
        }), 0, 1, mobile ? smooth(edgeDistance, 52, 31) : 1);
      });
      transfers.forEach(transfer => flight(transfer, t));
      if (t <= 625) at(125, 146, () => documentIcon("draft"), -.09, .82, smooth(t, 140, 370));
    }, 0, 1, 1 - result);

    if (mobile && result < 1) {
      const fade = context.createLinearGradient(0, 0, width, 0);
      fade.addColorStop(0, color.stage);
      fade.addColorStop(.105, color.stage + "00");
      fade.addColorStop(.895, color.stage + "00");
      fade.addColorStop(1, color.stage);
      context.fillStyle = fade;
      context.fillRect(0, 0, width, height);
    }

    if (result > 0) {
      const userX = mobile ? 241 : 160;
      const userY = mobile ? 233 : 247;
      at(userX, userY - 70, () => oval(0, 0, 78, 78, "blush"), 0, 1, result);
      at(userX, userY, () => paintFigure(0, Math.min(t, delivery + 650), true), 0, mobile ? 1.07 : 1.12, result);
      at(userX + 64, userY - 132, () => {
        oval(0, 0, 15, 15, "paper", "green", 1.65);
        tick(0, 0, 1.1);
      }, 0, smooth(t, delivery + 210, 340), result);
      at(userX, userY + 34, () => label("Пользователь", 0, 0, mobile ? 17 : 15, { align: "center" }), 0, 1, result);
      card(t, mobile ? 19 : 319, mobile ? 298 : 72, false, mobile);
      card(t, mobile ? 253 : 622, mobile ? 298 : 72, true, mobile);
    }
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(bounds.width * ratio);
    canvas.height = Math.round(bounds.height * ratio);
    seek(displayedTime);
  }

  // Live SSE-synchronized stage controller
  let liveTarget = 0;
  let liveCurrent = 0;
  let liveLoopMin = 0;
  let liveLoopMax = 0;
  let liveRunning = false;
  let liveStartWall = 0;

  function tickLive(now) {
    if (!liveRunning) return;
    if (liveCurrent < liveTarget) {
      liveCurrent = Math.min(liveTarget, liveCurrent + (liveTarget - liveCurrent) * 0.12 + 45);
      seek(liveCurrent);
    } else if (liveLoopMax > liveLoopMin) {
      const span = liveLoopMax - liveLoopMin;
      const elapsed = (now - liveStartWall) % (span * 1.4);
      const t = liveLoopMin + (elapsed < span ? elapsed : span - (elapsed - span) * 0.4);
      seek(Math.min(liveLoopMax, Math.max(liveLoopMin, t)));
    } else {
      seek(liveCurrent);
    }
    frame = requestAnimationFrame(tickLive);
  }

  // Public controller for app.js
  const dialog = document.getElementById("demo");
  window.DublStage = {
    openLive(title = "Агенты работают над вашим сценарием") {
      cancelAnimationFrame(frame);
      liveMode = true;
      liveRunning = true;
      customLabel = "Отправляем черновик в мастерскую…";
      liveCurrent = 0;
      liveTarget = 1200;
      liveLoopMin = 300;
      liveLoopMax = 1200;
      liveStartWall = performance.now();
      scenes.splice(0, scenes.length, ...exampleScenes);
      document.getElementById("anim-title").textContent = title;
      document.getElementById("restart").hidden = true;
      document.getElementById("open-result").hidden = true;
      if (!dialog.open) dialog.showModal();
      resize();
      seek(0);
      frame = requestAnimationFrame(tickLive);
    },
    setStage(stageName, text) {
      if (!liveMode) return;
      customLabel = text || "";
      liveStartWall = performance.now();
      if (stageName === "checker") {
        liveTarget = 2400; liveLoopMin = 2300; liveLoopMax = 3500;
      } else if (stageName === "officer") {
        liveTarget = 4900; liveLoopMin = 4850; liveLoopMax = 6650;
      } else if (stageName === "master") {
        liveTarget = 8050; liveLoopMin = 8000; liveLoopMax = 10100;
      } else if (stageName === "formatter") {
        liveTarget = 11300; liveLoopMin = 11250; liveLoopMax = 13200;
      }
    },
    finishLive(realCards) {
      if (Array.isArray(realCards) && realCards.length) {
        scenes.splice(0, scenes.length, ...realCards.slice(0, 3));
      }
      liveRunning = false;
      cancelAnimationFrame(frame);
      customLabel = "Готово! Две версии и разбор собраны";
      document.getElementById("open-result").hidden = false;
      if (reducedMotion.matches) {
        seek(duration);
        return;
      }
      const from = Math.max(displayedTime, 13280);
      const start = performance.now();
      function finishAnim(now) {
        const p = clamp((now - start) / 1450);
        seek(mix(from, duration, p));
        if (p < 1) frame = requestAnimationFrame(finishAnim);
      }
      frame = requestAnimationFrame(finishAnim);
    },
    failLive(message) {
      liveRunning = false;
      cancelAnimationFrame(frame);
      customLabel = message || "Ошибка обработки";
      phase.textContent = customLabel;
      phase.setAttribute("data-error", "true");
    },
    close() {
      if (dialog.open) dialog.close();
    },
    isOpen() {
      return dialog.open;
    }
  };

  function playTour() {
    cancelAnimationFrame(frame);
    liveMode = false;
    liveRunning = false;
    customLabel = "";
    phase.removeAttribute("data-error");
    scenes.splice(0, scenes.length, ...exampleScenes);
    document.getElementById("anim-title").textContent = "Сценарий в работе";
    document.getElementById("restart").hidden = false;
    document.getElementById("open-result").hidden = true;
    seek(0);
    if (reducedMotion.matches) { seek(duration); return; }
    const start = performance.now();
    function advance(now) {
      const elapsed = now - start;
      seek(elapsed);
      if (elapsed < duration) frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
  }

  // Side portrait illustration
  const still = document.getElementById("portrait");
  const portraitContext = still.getContext("2d");
  function portrait() {
    const bounds = still.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const ratio = Math.min(2.5, window.devicePixelRatio || 1);
    still.width = Math.round(bounds.width * ratio);
    still.height = Math.round(bounds.height * ratio);
    const zoom = Math.min(still.height / 178, still.width / 334);
    const prior = context;
    context = portraitContext;
    try {
      context.setTransform(zoom, 0, 0, zoom, still.width / 2, (still.height + 148 * zoom) / 2);
      context.lineJoin = "round"; context.lineCap = "round";
      oval(-39, -77, 65, 65, "sand");
      at(-77, 0, () => paintFigure(3, 8700));
      at(82, 0, () => paintFigure(4, 12500));
    } finally { context = prior; }
  }
  new ResizeObserver(portrait).observe(still);
  new ResizeObserver(() => { if (dialog.open) resize(); }).observe(canvas);

  document.getElementById("tour").onclick = () => {
    dialog.showModal();
    resize();
    playTour();
  };
  document.getElementById("restart").onclick = playTour;
  document.getElementById("close").onclick = () => dialog.close();
  dialog.addEventListener("close", () => {
    cancelAnimationFrame(frame);
    liveRunning = false;
    phase.removeAttribute("data-error");
    window.dispatchEvent(new CustomEvent("dubl-dialog-closed", { detail: { liveMode } }));
  });
})();
