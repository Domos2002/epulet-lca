  // --- Word (.docx) export: a jelentés blokkjaiból szerkeszthető dokumentum (docx könyvtár, igény szerint betöltve)
  let docxP = null;
  function loadDocx() {
    if (window.docx && window.docx.Document) return Promise.resolve(window.docx);
    if (!docxP) docxP = new Promise((ok, bad) => {
      const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/docx@9.8.1/dist/index.iife.js";
      s.onload = () => window.docx && window.docx.Document ? ok(window.docx) : bad(new Error("docx"));
      s.onerror = () => { docxP = null; bad(new Error("A Word-készítő nem töltődött be (internetkapcsolat?).")); };
      document.head.appendChild(s);
    });
    return docxP;
  }
  const dataUrlBytes = u => { const b = atob(u.split(",")[1]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
  const imgSize = u => new Promise(ok => { const i = new Image(); i.onload = () => ok({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => ok({ w: 4, h: 3 }); i.src = u; });
  // épületkép kivágása a címlap arányára (a képernyőn beállított függőleges pozícióval)
  async function coverCrop(url, pos) {
    const i = new Image(); await new Promise(ok => { i.onload = ok; i.onerror = ok; i.src = url; });
    if (!i.naturalWidth) return null;
    const W = Math.min(1600, i.naturalWidth), H = Math.round(W * 0.45), sc = W / i.naturalWidth, sh = H / sc;
    const sy = Math.max(0, (i.naturalHeight - sh) * (pos == null ? 50 : pos) / 100);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    cv.getContext("2d").drawImage(i, 0, sy, i.naturalWidth, Math.min(sh, i.naturalHeight), 0, 0, W, Math.min(H, i.naturalHeight * sc));
    return cv.toDataURL("image/jpeg", 0.88);
  }
  async function blocksToDocx(blocks, meta) {
    const D = await loadDocx();
    const { Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType, HeadingLevel, ShadingType, BorderStyle, PageNumber, Header, Footer, PageBreak, TabStopType, VerticalAlign } = D;
    const GREEN = "1D6A5A", INK = "16222A", MUTED = "556677", LINE = "DDE4E2", HEAD_BG = "EEF3F1";
    const FW = 9638;                         // A4, 2 cm margók: használható szélesség (twip)
    const out = [];
    const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
    const noBorders = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
    // szöveges tartalom → futamok (félkövér, kis betű, sortörés)
    const runs = (node, st = {}) => {
      const r = [];
      node.childNodes.forEach(n => {
        if (n.nodeType === 3) { const t = n.textContent.replace(/\s+/g, " "); if (t) r.push(new TextRun({ text: t, bold: st.b, italics: st.i, size: st.size, color: st.color, font: st.font })); }
        else if (n.nodeType === 1) {
          const tg = n.tagName.toLowerCase();
          if (tg === "br") { r.push(new TextRun({ text: "", break: 1 })); return; }
          const s2 = Object.assign({}, st);
          if (tg === "b" || tg === "strong") s2.b = true;
          if (tg === "i" || tg === "em") s2.i = true;
          if (n.classList.contains("small")) { s2.size = 18; s2.color = MUTED; }
          if (tg === "sub" || tg === "sup") { r.push(new TextRun({ text: n.textContent, bold: st.b, size: st.size, subScript: tg === "sub", superScript: tg === "sup" })); return; }
          r.push(...runs(n, s2));
        }
      });
      return r;
    };
    const para = (node, o = {}) => new Paragraph(Object.assign({ children: runs(node, o.st || {}), spacing: { after: 120 } }, o.p || {}));
    const table = (tb, o = {}) => {
      const cls = tb.className || "", sz = o.size || (/\bs\b/.test(cls) ? 15 : /\bw\b/.test(cls) ? 17 : 18);
      const trs = [...tb.querySelectorAll("tr")]; if (!trs.length) return null;
      const ncol = Math.max(...trs.map(tr => tr.children.length));
      const rows = trs.map(tr => {
        const isHead = tr.parentElement.tagName === "THEAD";
        return new TableRow({ tableHeader: isHead, cantSplit: true, children: [...tr.children].map(c => {
          const th = c.tagName === "TH", num = c.classList.contains("n");
          return new TableCell({
            children: [new Paragraph({ alignment: num ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { before: 30, after: 30 }, children: runs(c, { b: th && !o.kv ? true : undefined, size: sz, color: th && o.kv ? MUTED : undefined }) })],
            shading: th && !o.kv ? { type: ShadingType.CLEAR, color: "auto", fill: HEAD_BG } : undefined,
            verticalAlign: th ? VerticalAlign.BOTTOM : VerticalAlign.TOP,
            margins: { top: 30, bottom: 30, left: 70, right: 70 },
            width: o.kv ? { size: [32, 68][[...tr.children].indexOf(c)] || 50, type: WidthType.PERCENTAGE } : undefined,
            borders: { top: none, left: none, right: none, bottom: { style: BorderStyle.SINGLE, size: th && !o.kv ? 6 : 4, color: th && !o.kv ? "99BBBB" : LINE } }
          });
        }) });
      });
      return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: Array(ncol).fill(Math.floor(FW / ncol)), borders: noBorders });
    };
    const image = async (url, maxW, maxH) => {
      const s = await imgSize(url); let w = maxW, h = Math.round(maxW * s.h / s.w);
      if (maxH && h > maxH) { h = maxH; w = Math.round(maxH * s.w / s.h); }
      return new ImageRun({ type: /^data:image\/png/.test(url) ? "png" : "jpg", data: dataUrlBytes(url), transformation: { width: w, height: h } });
    };
    for (const b of blocks) {
      if (b === "<!--page-->") { out.push(new Paragraph({ children: [new PageBreak()] })); continue; }
      const box = document.createElement("div"); box.innerHTML = b;
      for (const el of [...box.children]) {
        const tg = el.tagName.toLowerCase();
        if (el.classList.contains("cover")) {
          const q = s => el.querySelector(s);
          out.push(new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: (q(".eyebrow") || {}).textContent || "", color: GREEN, bold: true, size: 20, allCaps: true, characterSpacing: 40 })] }));
          out.push(new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: (q(".ctitle") || {}).textContent || "", bold: true, size: 48, color: INK, font: "Arial Narrow" })] }));
          out.push(new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: (q(".cproj") || {}).textContent || "", bold: true, size: 32 })] }));
          const ci = q("img.cimg");
          if (ci && meta.coverImg) out.push(new Paragraph({ spacing: { after: 240 }, children: [await image(meta.coverImg, 642)] }));
          const kv = q("table.kvt"); if (kv) out.push(table(kv, { kv: true, size: 20 }));
          const cres = q(".cres");
          if (cres) {
            const cells = [...cres.children].map(c => {
              const ps = [];
              c.childNodes.forEach(n => {
                if (n.nodeType !== 1) return;
                if (n.classList.contains("big")) ps.push(new Paragraph({ spacing: { after: 40 }, children: runs(n, { b: true, size: 52 }) }));
                else if (n.classList.contains("badge")) ps.push(new Paragraph({ spacing: { before: 40, after: 40 }, shading: { type: ShadingType.CLEAR, color: "auto", fill: (n.style.background || "#1D6A5A").replace(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/, (m, r, g, bb) => "#" + [r, g, bb].map(x => (+x).toString(16).padStart(2, "0")).join("")).replace("#", "").toUpperCase() }, children: [new TextRun({ text: " " + n.textContent + " ", bold: true, size: 56, color: "FFFFFF" })] }));
                else ps.push(new Paragraph({ spacing: { after: 40 }, children: runs(n, { size: 19, color: "445566" }) }));
              });
              return new TableCell({ children: ps, shading: { type: ShadingType.CLEAR, color: "auto", fill: HEAD_BG }, margins: { top: 160, bottom: 160, left: 200, right: 200 }, borders: { top: none, bottom: none, left: none, right: none } });
            });
            out.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
            out.push(new Table({ rows: [new TableRow({ children: cells })], width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: cells.map(() => Math.floor(FW / cells.length)), borders: noBorders }));
          }
          const sm = q("p.small"); if (sm) out.push(new Paragraph({ spacing: { before: 240 }, children: runs(sm, { size: 18, color: MUTED }) }));
          continue;
        }
        if (tg === "h1") out.push(new Paragraph({ heading: HeadingLevel.HEADING_1, keepNext: true, children: runs(el) }));
        else if (tg === "h2" || tg === "h3") out.push(new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, children: runs(el) }));
        else if (tg === "p") { if (!el.classList.contains("cont")) out.push(para(el)); }
        else if (tg === "ul") el.querySelectorAll(":scope > li").forEach(li => out.push(new Paragraph({ bullet: { level: 0 }, spacing: { after: 80 }, children: runs(li) })));
        else if (tg === "table") { const t = table(el); if (t) { out.push(t); out.push(new Paragraph({ spacing: { after: 80 }, children: [] })); } }
        else if (tg === "figure") {
          const im = el.querySelector("img"), cap = el.querySelector("figcaption");
          if (im) out.push(new Paragraph({ keepNext: true, spacing: { before: 120, after: 60 }, children: [await image(im.getAttribute("src"), 642, 760)] }));
          if (cap) out.push(new Paragraph({ spacing: { after: 200 }, children: runs(cap, { i: true, size: 18, color: MUTED }) }));
        }
        else if (el.classList.contains("sign")) {
          const cells = [...el.children].map(c => new TableCell({ margins: { right: 600 }, borders: { top: none, bottom: none, left: none, right: none },
            children: [new Paragraph({ spacing: { before: 720 }, border: { top: { style: BorderStyle.SINGLE, size: 6, color: "333333", space: 4 } }, children: runs(c.children[1] || c) })].concat(c.children[2] ? [new Paragraph({ children: runs(c.children[2], { size: 18, color: MUTED }) })] : []) }));
          out.push(new Table({ rows: [new TableRow({ children: cells })], width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: cells.map(() => Math.floor(FW / cells.length)), borders: noBorders }));
        }
        else out.push(para(el));
      }
    }
    const doc = new Document({
      creator: meta.author || "Épület-LCA számoló", title: meta.title, description: "Épület életciklus-elemzés (LCA) szakvélemény",
      styles: {
        default: { document: { run: { font: "Calibri", size: 21, color: INK }, paragraph: { spacing: { line: 276 } } } },
        paragraphStyles: [
          { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: "Arial Narrow", size: 34, bold: true, color: INK }, paragraph: { spacing: { before: 360, after: 160 }, border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: GREEN, space: 4 } } } },
          { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { size: 24, bold: true, color: GREEN }, paragraph: { spacing: { before: 240, after: 100 } } }
        ]
      },
      sections: [{
        properties: { titlePage: true, page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134, header: 567, footer: 567 } } },
        headers: { default: new Header({ children: [new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: FW }], border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: LINE, space: 4 } }, children: [new TextRun({ text: meta.head, size: 18, color: MUTED }), new TextRun({ text: "\tÉpület életciklus-elemzés (LCA)", size: 18, color: MUTED })] })] }) },
        footers: {
          default: new Footer({ children: [new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: FW }], border: { top: { style: BorderStyle.SINGLE, size: 4, color: LINE, space: 4 } }, children: [new TextRun({ text: meta.foot, size: 18, color: MUTED }), new TextRun({ children: ["\t", PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES], size: 18, color: MUTED })] })] }),
          first: new Footer({ children: [new Paragraph({ children: [] })] })
        },
        children: out
      }]
    });
    return Packer.toBlob(doc);
  }
