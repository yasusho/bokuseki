// 毛束ティアドロップ先端アトラス生成モジュール
(function (global) {
  'use strict';

  const { clamp, lerp } = global.BokusekiUtils;

  const TIP_TEX_SIZE = 160;
  let brushTipAtlas = { color: null, stages: [] };

  // 4段階（0:潤筆 1:中潤 2:渇筆 3:極渇飛白）のティアドロップ毛束チップを事前生成
  function buildBrushTipAtlas(color) {
    if (brushTipAtlas.color === color && brushTipAtlas.stages.length === 4) {
      return brushTipAtlas.stages;
    }
    const stages = [];
    const dryLevels = [0.0, 0.34, 0.70, 0.94];

    for (let st = 0; st < 4; st++) {
      const dry = dryLevels[st];
      const c = document.createElement('canvas');
      c.width = TIP_TEX_SIZE;
      c.height = TIP_TEX_SIZE;
      const ctx = c.getContext('2d');
      const cx = TIP_TEX_SIZE * 0.54; // 筆腹の中心（やや前方）
      const cy = TIP_TEX_SIZE * 0.50;
      const baseR = TIP_TEX_SIZE * 0.36;

      const rnd = (n) => {
        const s = Math.sin(n * 127.1 + st * 31.7 + 19.3) * 43758.5453;
        return s - Math.floor(s);
      };

      ctx.fillStyle = color;

      // A) 潤筆〜中潤のコア（水滴型：+X側が丸い筆腹、-X側が尖った穂先・内部に濃淡を残す）
      if (dry < 0.75) {
        ctx.save();
        ctx.globalAlpha = clamp(0.76 - dry * 0.88, 0.10, 0.78);
        ctx.beginPath();
        const steps = 48;
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          // +X（筆腹）はふっくら丸く、-X（穂先）は滑らかに細く尖る本物の毛筆ティアドロップ
          const tailStretch = ca < 0 ? (1.0 + Math.pow(-ca, 1.25) * 0.72) : 0.90;
          const sideTaper = ca < 0 ? (1.0 - Math.pow(-ca, 1.12) * 0.50) : (1.0 - Math.pow(Math.abs(sa), 2.2) * 0.04);
          const edgeNoise = 1.0 + (rnd(i * 4.3 + 1.1) - 0.5) * (0.06 + dry * 0.13);
          const px = cx + ca * baseR * tailStretch * edgeNoise;
          const py = cy + sa * baseR * sideTaper * edgeNoise;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // B) 独立した毛束の塊（96本の毛束粒子がティアドロップ内に分布し、乾くほど束に割れる）
      const clusterCount = 7;
      const clusterCenters = [];
      for (let cl = 0; cl < clusterCount; cl++) {
        const u = ((cl + 0.5) / clusterCount) * 2 - 1;
        clusterCenters.push(u + (rnd(cl * 9.1) - 0.5) * 0.14);
      }

      const hairCount = dry < 0.4 ? 120 : dry < 0.8 ? 88 : 54;
      for (let h = 0; h < hairCount; h++) {
        const r1 = rnd(h * 2.7 + 3.1);
        const r2 = rnd(h * 5.9 + 7.3);
        const r3 = rnd(h * 11.3 + 2.9);

        // 横位置：乾くほどクラスタ（毛束）に凝集させ、間に白い飛白の谷を作る
        const clIdx = Math.floor(r1 * clusterCount);
        const clU = clusterCenters[clIdx];
        const spread = lerp(0.28, 0.065, dry);
        const u = clamp(clU + (r2 - 0.5) * 2 * spread, -0.96, 0.96);
        const absU = Math.abs(u);

        // 極渇時は外側の毛束から抜け落ちる
        if (dry > 0.55 && (absU * 0.55 + r3 * 0.65) > (1.32 - dry * 0.55)) {
          continue;
        }

        // 縦（前後）位置：中央ほど後ろの穂先まで長く伸びる
        const maxBack = (1.0 - Math.pow(absU, 1.45) * 0.52) * baseR * 1.48;
        const maxFront = Math.sqrt(Math.max(0.05, 1.0 - absU * absU)) * baseR * 0.90;
        const xLocal = lerp(-maxBack, maxFront, Math.pow(r3, 0.85));
        const widthAtX = xLocal < 0
          ? clamp(1.0 - (-xLocal / (baseR * 1.55)) * 0.68, 0.18, 1.0)
          : Math.sqrt(Math.max(0.08, 1.0 - Math.pow(xLocal / (baseR * 0.96), 2)));

        const px = cx + xLocal;
        const py = cy + u * baseR * 0.94 * widthAtX;

        const rx = lerp(baseR * 0.16, baseR * 0.08, dry) * (0.65 + r2 * 0.85);
        const ry = lerp(baseR * 0.11, baseR * 0.042, dry) * (0.65 + r1 * 0.75);

        ctx.globalAlpha = clamp((0.55 + (1 - absU) * 0.40) * (1.0 - dry * 0.22), 0.28, 0.98);
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, (r2 - 0.5) * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }

      // B2) 穂先のまとまりと微細なほつれ（筆腹の輪郭に自然な毛並みを与える）
      if (dry < 0.72) {
        ctx.save();
        ctx.globalAlpha = clamp(0.32 - dry * 0.24, 0.08, 0.32);
        const tipHairs = 22;
        for (let th = 0; th < tipHairs; th++) {
          const frac = (th / (tipHairs - 1)) * 2 - 1;
          const yOff = frac * baseR * 0.62;
          const xBack = baseR * (1.28 + (1 - Math.abs(frac)) * 0.42 + (rnd(th * 5.3) - 0.5) * 0.14);
          const len = baseR * (0.45 + (1 - Math.abs(frac)) * 0.48);
          ctx.lineWidth = Math.max(1.1, baseR * (0.032 + rnd(th * 3.1) * 0.025));
          ctx.lineCap = 'round';
          ctx.strokeStyle = color;
          ctx.beginPath();
          ctx.moveTo(cx - xBack, cy + yOff * 0.32);
          ctx.quadraticCurveTo(cx - xBack + len * 0.55, cy + yOff * 0.68, cx - xBack + len, cy + yOff * 0.90);
          ctx.stroke();
        }
        ctx.restore();
      }

      // C) 乾いた段階では不均一な幅・湾曲の飛白スリットを刻み、櫛状の人工感をなくして自然な毛割れを作る
      if (dry > 0.22) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        const gapCount = dry > 0.8 ? 11 : 7;
        for (let g = 0; g < gapCount; g++) {
          const gu = ((g + 0.5) / gapCount) * 2 - 1 + (rnd(g * 17.3) - 0.5) * 0.22;
          const gy = cy + gu * baseR * 0.86;
          const gw = baseR * (0.028 + dry * 0.088) * (0.45 + Math.pow(rnd(g * 6.1), 1.3) * 1.15);
          const startX = cx - baseR * (1.58 - rnd(g * 4.7) * 0.35);
          const endX = cx + baseR * (0.98 - rnd(g * 8.3) * 0.45);
          const midY = gy + (rnd(g * 13.1) - 0.5) * baseR * 0.16;
          ctx.globalAlpha = clamp(0.32 + dry * 0.64, 0.32, 0.96);
          ctx.lineWidth = gw;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(startX, gy);
          ctx.quadraticCurveTo((startX + endX) * 0.5, midY, endX, gy + (rnd(g * 3.7) - 0.5) * 5);
          ctx.stroke();
        }
        ctx.restore();
      }

      // D) 墨の微細粒子（煤の粒状感：輪郭や毛隙に細かな粒子を散らしベタ塗り感を消す）
      ctx.save();
      ctx.fillStyle = color;
      const grainCount = 46;
      for (let gr = 0; gr < grainCount; gr++) {
        const ga = rnd(gr * 9.7 + 2.3) * Math.PI * 2;
        const grDist = baseR * (0.52 + Math.pow(rnd(gr * 4.1 + 6.7), 0.75) * 0.64);
        const gx = cx + Math.cos(ga) * grDist * (Math.cos(ga) < 0 ? 1.38 : 0.96);
        const gy = cy + Math.sin(ga) * grDist * 0.92;
        const gSize = 0.8 + rnd(gr * 15.3 + 1.9) * 1.8;
        ctx.globalAlpha = clamp((0.18 + rnd(gr * 7.1) * 0.42) * (1.0 - dry * 0.25), 0.08, 0.56);
        ctx.beginPath();
        ctx.arc(gx, gy, gSize, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      stages.push(c);
    }

    brushTipAtlas = { color, stages };
    return stages;
  }

  global.BokusekiBrushTip = {
    TIP_TEX_SIZE,
    buildBrushTipAtlas,
  };
})(window);
