/* pdf.js — PDF для лікаря: одна сторінка A4, справжній текст (можна виділити й шукати), без інтернету.
   Doc — маленький генератор PDF зі вбудованим шрифтом (vendor/report-font.js, вантажиться лише коли треба).
   Report.build(data) → Blob. Дані готує app.js. */
(function () {
  const W = 595.28, H = 841.89;
  const n2 = (x) => (Math.round(x * 100) / 100).toString();
  const hex4 = (n) => n.toString(16).padStart(4, "0");

  function Doc() {
    const F = window.REPORT_FONT, out = [];
    const rgb = (c) => [1, 3, 5].map((i) => n2(parseInt(c.slice(i, i + 2), 16) / 255)).join(" ");
    const glyphs = (s, f) => [...String(s)].map((ch) => F[f].cmap[ch.codePointAt(0)]).filter((g) => g != null);
    const width = (s, size, f = "r") => glyphs(s, f).reduce((a, g) => a + F[f].w[g], 0) * size / 1000;
    const api = {
      width,
      // y — базова лінія від верху сторінки
      text(s, x, y, size, o = {}) {
        const f = o.bold ? "b" : "r"; s = String(s);
        if (o.max) { let cut = s; while (cut.length > 1 && width(cut === s ? s : cut + "…", size, f) > o.max) cut = cut.slice(0, -1).trimEnd(); if (cut !== s) s = cut + "…"; }
        const w = width(s, size, f);
        if (o.align === "right") x -= w; else if (o.align === "center") x -= w / 2;
        out.push(`BT /${f} ${size} Tf ${rgb(o.color || "#1c1c1e")} rg ${n2(x)} ${n2(H - y)} Td <${glyphs(s, f).map(hex4).join("")}> Tj ET`);
        return w;
      },
      // Текст з переносом слів. Повертає y після останнього рядка.
      para(s, x, y, size, max, o = {}) {
        let line = "", lines = [];
        String(s).split(/\s+/).forEach((w) => { const t = line ? line + " " + w : w; if (width(t, size, o.bold ? "b" : "r") > max && line) { lines.push(line); line = w; } else line = t; });
        if (line) lines.push(line);
        if (o.lines && lines.length > o.lines) { lines = lines.slice(0, o.lines); lines[o.lines - 1] += "…"; }
        lines.forEach((l) => { api.text(l, x, y, size, { ...o, max }); y += size * 1.4; });
        return y;
      },
      rect(x, y, w, h, fill, stroke) {
        if (fill) out.push(`${rgb(fill)} rg ${n2(x)} ${n2(H - y - h)} ${n2(w)} ${n2(h)} re f`);
        if (stroke) out.push(`${rgb(stroke)} RG 0.6 w ${n2(x)} ${n2(H - y - h)} ${n2(w)} ${n2(h)} re S`);
      },
      line(x1, y1, x2, y2, color = "#c7c7cc", w = 0.6) { out.push(`${rgb(color)} RG ${w} w ${n2(x1)} ${n2(H - y1)} m ${n2(x2)} ${n2(H - y2)} l S`); },
      dot(x, y, r, color) {
        const k = r * 0.5523, Y = H - y, p = (...a) => a.map(n2).join(" ");
        out.push(`${rgb(color)} rg ${p(x + r, Y)} m ${p(x + r, Y + k, x + k, Y + r, x, Y + r)} c ${p(x - k, Y + r, x - r, Y + k, x - r, Y)} c ${p(x - r, Y - k, x - k, Y - r, x, Y - r)} c ${p(x + k, Y - r, x + r, Y - k, x + r, Y)} c f`);
      },
      blob(title) {
        const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
        const put = (b) => { if (typeof b === "string") b = enc.encode(b); parts.push(b); len += b.length; };
        const obj = (i, head, data) => { offs[i] = len; put(`${i} 0 obj\n${head}\n`); if (data) { put("stream\n"); put(data); put("\nendstream\n"); } put("endobj\n"); };
        const u16 = (s) => "<FEFF" + [...Array(s.length)].map((_, i) => hex4(s.charCodeAt(i))).join("") + ">";
        put("%PDF-1.5\n%\u00e2\u00e3\n");
        const page = enc.encode(out.join("\n"));
        obj(1, "<< /Type /Catalog /Pages 2 0 R /Lang (uk) /ViewerPreferences << /DisplayDocTitle true >> >>");
        obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
        obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /r 5 0 R /b 10 0 R >> >> >>`);
        obj(4, `<< /Length ${page.length} >>`, page);
        ["r", "b"].forEach((k, j) => {
          const f = F[k], i = 5 + j * 5, ttf = Uint8Array.from(atob(f.ttf), (c) => c.charCodeAt(0));
          const map = Object.entries(f.cmap).map(([u, g]) => `<${hex4(g)}> <${hex4(+u)}>`), chunks = [];
          for (let a = 0; a < map.length; a += 100) { const c = map.slice(a, a + 100); chunks.push(`${c.length} beginbfchar\n${c.join("\n")}\nendbfchar`); }
          const cm = enc.encode(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /U def /CMapType 2 def\n1 begincodespacerange <0000> <ffff> endcodespacerange\n${chunks.join("\n")}\nendcmap end end`);
          obj(i, `<< /Type /Font /Subtype /Type0 /BaseFont /${f.name} /Encoding /Identity-H /DescendantFonts [${i + 1} 0 R] /ToUnicode ${i + 4} 0 R >>`);
          obj(i + 1, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${f.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${i + 2} 0 R /CIDToGIDMap /Identity /W [0 [${f.w.join(" ")}]] >>`);
          obj(i + 2, `<< /Type /FontDescriptor /FontName /${f.name} /Flags 4 /FontBBox [${f.bbox.join(" ")}] /ItalicAngle 0 /Ascent ${f.asc} /Descent ${f.desc} /CapHeight ${f.cap} /StemV 80 /FontFile2 ${i + 3} 0 R >>`);
          obj(i + 3, `<< /Length ${ttf.length} /Length1 ${ttf.length} >>`, ttf);
          obj(i + 4, `<< /Length ${cm.length} >>`, cm);
        });
        obj(15, `<< /Title ${u16(title)} /Producer (NIMB) >>`);
        const x = len;
        put(`xref\n0 16\n0000000000 65535 f \n${offs.slice(1).map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer << /Size 16 /Root 1 0 R /Info 15 0 R >>\nstartxref\n${x}\n%%EOF`);
        return new Blob(parts, { type: "application/pdf" });
      },
    };
    return api;
  }

  let fontP = null;
  function loadFont() {
    if (window.REPORT_FONT) return Promise.resolve();
    return (fontP = fontP || new Promise((ok, no) => {
      const s = document.createElement("script"); s.src = "vendor/report-font.js"; s.onload = () => ok();
      s.onerror = () => { fontP = null; s.remove(); no(new Error("Не вдалося завантажити шрифт для PDF. Перевір інтернет.")); };
      document.head.appendChild(s);
    }));
  }

  /* d: { title, name, period, made, kpis[[число, підпис, пояснення]], months[{label, first, days, cells:Map(день→{l, med})}],
          rows[[місяць, дні болю, сильні, з таблеткою, сила]], meds[[назва, дні, разів, так, частково, ні, —]],
          facts[[назва, значення]], few, foot } */
  const C = { ink: "#1c1c1e", mute: "#5c5c61", line: "#c7c7cc", ok: "#eeeef2", l0: "#d9d6fd", l1: "#bab4fb", l2: "#857bf7", l3: "#3d31c4" };
  async function build(d) {
    await loadFont();
    const p = Doc(), L = 40, R = W - 40, IW = R - L;
    const head = (s, x, y) => p.text(s, x, y, 11, { bold: true });
    p.text("Щоденник головного болю", L, 56, 18, { bold: true });
    p.text(d.made, R, 56, 9, { align: "right", color: C.mute });
    p.text([d.name, d.period].filter(Boolean).join(" · "), L, 73, 10.5, { color: C.mute, max: IW });
    let y = 88;
    if (d.few) { p.rect(L, y, IW, 22, "#fff1e6"); p.text(d.few, L + 10, y + 14.5, 9.5, { color: "#8a2f00", max: IW - 20 }); y += 32; }

    // головні числа
    const kw = IW / d.kpis.length;
    p.line(L, y, R, y); 
    d.kpis.forEach(([v, lab, sub], i) => {
      const x = L + kw * i + (i ? 12 : 0), max = kw - 16;
      if (i) p.line(L + kw * i, y + 10, L + kw * i, y + 62);
      p.text(v, x, y + 29, 20, { bold: true, max }); p.text(lab, x, y + 44, 9, { max }); p.text(sub, x, y + 56, 8.5, { color: C.mute, max });
    });
    y += 72; p.line(L, y, R, y); y += 22;

    // календар: до 6 місяців, по три в ряд
    head("Календар", L, y);
    let lx = R; [["сильний 7–10", C.l3], ["середній 4–6", C.l2], ["слабкий 0–3", C.l1], ["без оцінки", C.l0]].forEach(([t, c]) => { lx -= p.width(t, 8.5); p.text(t, lx, y, 8.5, { color: C.mute }); lx -= 12; p.rect(lx, y - 7, 8, 8, c); lx -= 10; });
    lx -= p.width("таблетка", 8.5); p.text("таблетка", lx, y, 8.5, { color: C.mute }); p.dot(lx - 6, y - 3, 2, C.ink);
    y += 18;
    const mw = (IW - 2 * 20) / 3, cw = mw / 7, small = d.months.length > 3, ch = small ? 13 : 17;
    for (let r = 0; r < d.months.length; r += 3) {
      const row = d.months.slice(r, r + 3);
      row.forEach((m, i) => {
        const x = L + i * (mw + 20);
        p.text(m.label, x, y, 9.5, { bold: true });
        for (let k = 1; k <= m.days; k++) {
          const pos = m.first + k - 1, cx = x + (pos % 7) * cw, cy = y + 6 + Math.floor(pos / 7) * ch, c = m.cells.get(k);
          if (c) p.rect(cx, cy, cw - 2, ch - 2, C[c.l]);
          p.text(k, cx + 3, cy + (ch - 2) / 2 + 3, 8, { color: c && (c.l === "l3" || c.l === "l2") ? (c.l === "l3" ? "#ffffff" : "#000000") : c ? C.ink : "#a0a0a6" });
          if (c && c.med) p.dot(cx + cw - 6, cy + (ch - 2) / 2, 1.9, c.l === "l3" ? "#ffffff" : "#000000");
        }
      });
      y += 6 + Math.max(...row.map((m) => Math.ceil((m.first + m.days) / 7))) * ch + 14;
    }
    y += 6;

    const table = (title, cols, rows, x, w, y0, widths) => {
      head(title, x, y0); let yy = y0 + 16;
      const at = (i) => x + w - widths.slice(i).reduce((a, b) => a + b, 0) + widths[i];
      cols.forEach((c, i) => (i ? p.text(c, at(i), yy, 8.5, { align: "right", color: C.mute }) : p.text(c, x, yy, 8.5, { color: C.mute })));
      yy += 5; p.line(x, yy, x + w, yy);
      rows.forEach((r) => { yy += 13.5; r.forEach((c, i) => (i ? p.text(c, at(i), yy, 9.5, { align: "right" }) : p.text(c, x, yy, 9.5, { max: widths[0] }))); });
      return yy;
    };
    const y1 = table("По місяцях", ["Місяць", "Дні болю", "Сильний 7+", "З таблеткою", "Сер. сила"], d.rows, L, IW, y, [IW - 320, 80, 80, 80, 80]);
    y = y1 + 26;
    if (d.meds.length) {
      y = table("Таблетки", ["Назва", "Днів", "Прийомів", "Допомогла", "Частково", "Ні", "Без відповіді"], d.meds, L, IW, y, [IW - 420, 60, 70, 75, 70, 55, 90]) + 26;
    }
    head("Як проявляється", L, y); y += 17;
    d.facts.forEach(([k, v]) => { if (y > 768) return; p.text(k, L, y, 9.5, { color: C.mute }); y = p.para(v, L + 130, y, 9.5, IW - 130, { lines: 2 }) + 2; });

    p.line(L, 786, R, 786);
    p.para(d.foot, L, 799, 8, IW, { color: C.mute, lines: 3 });
    return p.blob(d.title);
  }
  window.Report = { build };
})();
