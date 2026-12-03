  // ---------- szerkezetek (rétegrendek): felület × rétegvastagság → mennyiség az EPD deklarált egységében
  // P.structs = [{ id, name, g (szerkezeti csoport), area (m²), open (levonandó nyílások, m²), note, layers: [{ id, i (anyag), mode, v (érték), rho (sűrűség, opcionális) }] }]
  // Az anyaglista sorai a rétegekből generálódnak (row.sid, row.lid); a sor saját beállításai (élettartam, km, hulladék, jármű) megmaradnak.
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const LMODES = {
    th: "vastagság, mm", area: "teljes felület (m²)", kgm2: "kg/m²", perm2: "egység/m²", fix: "fix mennyiség"
  };
  function layerModes(d) {
    if (!d) return ["th"];
    if (d.u === "m3") return d.k ? ["th", "kgm2", "fix"] : ["th", "fix"];
    if (d.u === "m2") return ["th", "area", "kgm2", "fix"].filter(m => m !== "kgm2" || d.k);
    if (d.u === "kg") return ["th", "kgm2", "fix"];
    return d.k ? ["perm2", "kgm2", "fix"] : ["perm2", "fix"];        // m, db
  }
  function defLayerMode(d) { if (!d) return "th"; if (d.u === "m2") return d.th ? "th" : "area"; if (d.u === "kg") return (d.rho || d.bd) ? "th" : "kgm2"; if (d.u === "m" || d.u === "pcs") return "perm2"; return "th"; }
  const structNet = s => Math.max(0, parseNum(s.area) - parseNum(s.open));
  // egy réteg mennyisége: { q (a sor mennyisége), u (a sor egysége: "du" | "kg"), txt (magyarázat), err }
  function layerQty(L, s) {
    const d = BY_ID.get(L.i); if (!d) return { err: "nincs anyag kiválasztva" };
    const A = structNet(s), v = parseNum(L.v), du = ul(d.u), f = (x, n) => nf(x, n == null ? 3 : n);
    if (!(A > 0) && L.mode !== "fix") return { err: "add meg a szerkezet felületét" };
    if (!(v > 0) && L.mode !== "area") return { err: L.mode === "th" ? "add meg a vastagságot" : "add meg az értéket" };
    switch (L.mode) {
      case "th": {
        const t = v / 1000;
        if (d.u === "m3") return { q: A * t, u: "du", txt: `${f(A, 2)} m² × ${f(t, 3)} m = ${f(A * t)} m³` };
        if (d.u === "m2") {
          if (d.th) return { q: A * t / d.th, u: "du", txt: `${f(A, 2)} m² × ${f(v, 0)} mm ÷ ${f(d.th * 1000, 0)} mm (az EPD vastagsága) = ${f(A * t / d.th)} m² EPD-egység` };
          return { err: "ennek az EPD-nek nem ismert a vastagsága – válaszd a „teljes felület” módot" };
        }
        if (d.u === "kg") {
          const rho = parseNum(L.rho) || d.rho || d.bd;
          if (!rho) return { err: "add meg a sűrűséget (kg/m³)" };
          return { q: A * t * rho, u: "du", txt: `${f(A, 2)} m² × ${f(t, 3)} m × ${f(rho, 0)} kg/m³ = ${f(A * t * rho, 1)} kg` };
        }
        return { err: `${du} egységű anyagnál add meg a mennyiséget m²-enként` };
      }
      case "area": return { q: A, u: "du", txt: `${f(A, 2)} m² (vastagságtól függetlenül)` };
      case "kgm2": {
        const m = A * v;
        if (d.u === "kg") return { q: m, u: "du", txt: `${f(A, 2)} m² × ${f(v, 2)} kg/m² = ${f(m, 1)} kg` };
        if (!d.k) return { err: "az anyag tömege nem ismert, kg/m² nem használható" };
        return { q: m, u: "kg", txt: `${f(A, 2)} m² × ${f(v, 2)} kg/m² = ${f(m, 1)} kg` };
      }
      case "perm2": return { q: A * v, u: "du", txt: `${f(A, 2)} m² × ${f(v, 3)} ${du}/m² = ${f(A * v)} ${du}` };
      case "fix": return { q: v, u: "du", txt: `${f(v)} ${du} (a felülettől független)` };
    }
    return { err: "ismeretlen mód" };
  }
  // a szerkezet rétegeiből az anyaglista sorai
  function syncStruct(s) {
    const old = P.rows.filter(r => r.sid === s.id);
    const firstIdx = P.rows.findIndex(r => r.sid === s.id);
    const keep = new Map(old.map(r => [r.lid, r]));
    const fresh = s.layers.filter(L => BY_ID.has(L.i)).map(L => {
      const r = keep.get(L.id) || {}, c = layerQty(L, s);
      return Object.assign({}, r, { i: L.i, sid: s.id, lid: L.id, g: s.g, q: c.err ? 0 : +c.q.toPrecision(12), qt: undefined, u: c.err ? "du" : c.u });
    });
    const rest = P.rows.filter(r => r.sid !== s.id);
    const at = firstIdx >= 0 ? P.rows.slice(0, firstIdx).filter(r => r.sid !== s.id).length : rest.length;
    rest.splice(at, 0, ...fresh);
    P.rows = rest;
  }
  function deleteStruct(id) { P.structs = P.structs.filter(s => s.id !== id); P.rows = P.rows.filter(r => r.sid !== id); }
  // helyi anyagkeresés (a jobb oldali keresővel azonos rangsorolás, szűrők nélkül)
  function matSearch(raw, lim) {
    const q = norm(String(raw || "").trim()); if (!q) return [];
    const alts = q.split(/\s+/).filter(Boolean).map(synAlts);
    const hits = DATA.filter(d => d.u && alts.every(a => a.some(x => d._s.includes(x))));
    const score = d => {
      const n = norm(d.n + " " + (d.e || ""));
      const inName = alts.every(a => a.some(x => n.includes(x)));
      const starts = alts[0].some(x => norm(d.n).startsWith(x) || norm(d.e || "").startsWith(x));
      return (inName ? 0 : 4) + (starts ? 0 : 1) + (d.t === "g" || d.t === "u" ? 0 : 1) + (d.f ? 3 : 0) + (d.t === "t" ? 2 : 0);
    };
    return hits.map(d => [score(d), d]).sort((a, b) => a[0] - b[0] || a[1].n.length - b[1].n.length).slice(0, lim || 12).map(x => x[1]);
  }
  // összesítés szerkezetenként (az anyaglista számításából)
  function structTotals(rows) {
    const o = {};
    P.rows.forEach((row, i) => { if (!row.sid) return; const r = rows[i]; o[row.sid] = o[row.sid] || { tot: 0, mass: 0 }; o[row.sid].tot += r.tot; o[row.sid].mass += r.mass || 0; });
    return o;
  }
  function renderStructs(rows) {
    const box = $("st-list"); if (!box) return;
    const S = P.structs || [];
    if (!S.length) { box.innerHTML = `<div class="hint">Vegyél fel szerkezeteket (pl. „Külső fal”, „Zárófödém”) rétegrendjükkel és felületükkel – a program kiszámolja az egyes rétegek mennyiségét, és beteszi őket az anyaglistába. Ha módosítod a felületet vagy egy vastagságot, minden réteg újraszámolódik.</div>`; return; }
    const tt = structTotals(rows);
    box.innerHTML = S.map(s => {
      const g = SG_BY[s.g] || SG_BY.egyeb, A = structNet(s), t = tt[s.id] || { tot: 0, mass: 0 };
      const lay = s.layers.map(L => { const d = BY_ID.get(L.i); return d ? `${esc(d.n.length > 38 ? d.n.slice(0, 36) + "…" : d.n)}${L.mode === "th" ? ` <b>${nf(parseNum(L.v), 0)} mm</b>` : ""}` : `<i>nincs anyag</i>`; }).join(" · ");
      const errs = s.layers.filter(L => layerQty(L, s).err).length;
      return `<div class="st-card" style="--g:${g.color}"><div class="st-main"><div class="st-t"><span class="gdot"></span><button class="nm" type="button" data-st-edit="${s.id}">${esc(s.name || "Névtelen szerkezet")}</button><span class="muted">${esc(g.name)} · ${nf(A, 2)} m² · ${s.layers.length} réteg</span>${errs ? ` <span class="chip flag">${errs} réteg hiányos</span>` : ""}</div>` +
        `<div class="st-l">${lay || "<i>nincs réteg</i>"}</div></div>` +
        `<div class="st-num"><b>${fmtOut(t.tot)}</b><span>${A ? nf(t.tot / A, 1) + " kg CO₂e/m²" : ""}</span></div>` +
        `<div class="btns"><button class="btn" type="button" data-st-edit="${s.id}">Szerkesztés</button><button class="btn" type="button" data-st-dup="${s.id}">Másolat</button><button class="btn danger" type="button" data-st-del="${s.id}">Törlés</button></div></div>`;
    }).join("");
  }
  // --- szerkesztő
  let stEdit = null;
  function openStruct(s, from) {
    stEdit = JSON.parse(JSON.stringify(s || { id: "s" + uid(), name: "", g: "kfal", area: "", open: "", note: "", layers: [] }));
    if (!stEdit.layers.length) stEdit.layers.push({ id: uid(), i: null, mode: "th", v: "" });
    stEdit._new = !s;
    renderStructForm(from);
  }
  function stLayerRow(L, k) {
    const d = BY_ID.get(L.i), modes = layerModes(d), c = d ? layerQty(L, stEdit) : null;
    const modeSel = `<select data-ls="mode" data-k="${k}" aria-label="Számítás módja">${modes.map(m => `<option value="${m}" ${L.mode === m ? "selected" : ""}>${m === "perm2" && d ? `${ul(d.u)}/m²` : LMODES[m]}</option>`).join("")}</select>`;
    const ph = { th: "pl. 380", kgm2: "pl. 20", perm2: "pl. 1,67", fix: "pl. 4", area: "" }[L.mode] || "";
    const valIn = L.mode === "area" ? `<span class="muted">–</span>` : `<input data-ls="v" data-k="${k}" type="text" inputmode="decimal" value="${esc(L.v || "")}" placeholder="${ph}" aria-label="Érték">`;
    const rhoIn = d && d.u === "kg" && L.mode === "th" ? `<label class="st-rho">sűrűség <input data-ls="rho" data-k="${k}" type="text" inputmode="decimal" value="${esc(L.rho || "")}" placeholder="${d.rho || d.bd ? nf(d.rho || d.bd, 0) : "kg/m³"}"> kg/m³</label>` : "";
    return `<tr data-row-k="${k}"><td class="st-no">${k + 1}</td>` +
      `<td class="st-mat"><div class="st-pick"><input data-ls="q" data-k="${k}" type="text" value="${esc(d ? d.n : "")}" placeholder="Anyag keresése (pl. tégla, EPS, beton C25)" autocomplete="off" aria-label="Anyag">${d ? `<div class="hint">${TYPES[d.t] || ""} · deklarált egység: ${d.a && d.a !== 1 ? nf(d.a, 0) + " " : ""}${ul(d.u)}${d.u === "m2" && d.th ? ` (${nf(d.th * 1000, 0)} mm)` : ""}${d.rho ? ` · ${nf(d.rho, 0)} kg/m³` : ""}</div>` : ""}<div class="st-drop" data-drop="${k}" hidden></div></div></td>` +
      `<td>${modeSel}</td><td class="st-val">${valIn}${rhoIn}</td>` +
      `<td class="st-q">${!d ? "" : c.err ? `<span class="cm-err">${esc(c.err)}</span>` : `<b>${nf(c.q, c.q < 10 ? 3 : 1)} ${c.u === "kg" ? "kg" : ul(d.u)}</b><div class="hint">${esc(c.txt)}</div>`}</td>` +
      `<td class="st-act"><button class="del" type="button" data-lup="${k}" title="Feljebb" aria-label="Feljebb">↑</button><button class="del" type="button" data-ldn="${k}" title="Lejjebb" aria-label="Lejjebb">↓</button><button class="del" type="button" data-ldel="${k}" title="Réteg törlése" aria-label="Réteg törlése">×</button></td></tr>`;
  }
  function renderStructForm(from) {
    const s = stEdit;
    let h = head(s._new ? "Új szerkezet (rétegrend)" : "Szerkezet szerkesztése", "Rétegrend");
    h += `<div class="cm-grid">` +
      `<label class="field wide"><span class="label">Megnevezés</span><input id="st-name" value="${esc(s.name)}" placeholder="pl. Külső fal – 38-as tégla + 15 cm EPS"></label>` +
      `<label class="field"><span class="label">Szerkezeti csoport</span><select id="st-g">${SGROUPS.map(x => `<option value="${x.id}" ${x.id === s.g ? "selected" : ""}>${x.name}</option>`).join("")}</select></label>` +
      `<label class="field"><span class="label">Felület, m² (bruttó)</span><input id="st-area" type="text" inputmode="decimal" value="${esc(s.area)}" placeholder="pl. 185,4"></label>` +
      `<label class="field"><span class="label">Levonandó nyílások, m²</span><input id="st-open" type="text" inputmode="decimal" value="${esc(s.open)}" placeholder="pl. 32,6"></label>` +
      `<div class="field"><span class="label">Nettó felület</span><div class="st-net" id="st-net">${nf(structNet(s), 2)} m²</div></div></div>` +
      `<h3 class="sub-h" style="margin-top:14px">Rétegek <span class="h2-sub">kívülről befelé (vagy felülről lefelé)</span></h3>` +
      `<div class="tbl-wrap"><table class="st-tbl"><thead><tr><th></th><th class="l">Anyag</th><th class="l">Számítás módja</th><th class="l">Érték</th><th class="l">Mennyiség (EPD-egységben)</th><th></th></tr></thead><tbody id="st-body">${s.layers.map(stLayerRow).join("")}</tbody></table></div>` +
      `<div class="btns" style="margin-top:8px"><button class="btn" type="button" id="st-addl">+ Réteg</button></div>` +
      `<label class="field wide" style="margin-top:12px"><span class="label">Megjegyzés (forrás, rajzszám)</span><input id="st-note" value="${esc(s.note || "")}"></label>` +
      `<p class="hint">Számítás: m³-es EPD-nél felület × vastagság; m²-es EPD-nél a vastagság az EPD-ben deklarált vastagsághoz arányítva (pl. 150 mm EPS egy 100 mm-es EPD-ből 1,5 × felület), vagy „teljes felület” módban vastagságtól függetlenül (pl. fólia, gipszkarton); kg-os EPD-nél felület × vastagság × sűrűség, vagy kg/m²; darabos és folyóméteres anyagnál egység/m² (pl. léc 0,6 m-enként: 1,67 fm/m²). Vasalásnál a kg/m² mód (pl. 20 cm lemez × 100 kg/m³ = 20 kg/m²).</p>` +
      `<div class="btns" style="margin-top:12px"><button class="btn primary" type="button" id="st-save">Mentés és mennyiségek az anyaglistába</button><button class="btn" type="button" id="st-cancel">Mégse</button><span class="hint" id="st-msg" role="status"></span></div>`;
    openDrawer(h, from, true);
  }
  function stRefreshRow(k) {
    const tr = document.querySelector(`#st-body tr[data-row-k="${k}"]`); if (!tr) return;
    const L = stEdit.layers[k], d = BY_ID.get(L.i), c = d ? layerQty(L, stEdit) : null;
    tr.querySelector(".st-q").innerHTML = !d ? "" : c.err ? `<span class="cm-err">${esc(c.err)}</span>` : `<b>${nf(c.q, c.q < 10 ? 3 : 1)} ${c.u === "kg" ? "kg" : ul(d.u)}</b><div class="hint">${esc(c.txt)}</div>`;
  }
  function stRebuildBody() { $("st-body").innerHTML = stEdit.layers.map(stLayerRow).join(""); }
  document.addEventListener("input", e => {
    if (!stEdit || !e.target.closest || !e.target.closest("#drawer")) return;
    const t = e.target;
    if (t.id === "st-name") stEdit.name = t.value;
    if (t.id === "st-area" || t.id === "st-open") { stEdit[t.id === "st-area" ? "area" : "open"] = t.value; $("st-net").textContent = nf(structNet(stEdit), 2) + " m²"; stEdit.layers.forEach((_, k) => stRefreshRow(k)); }
    if (t.id === "st-note") stEdit.note = t.value;
    if (t.dataset.ls === "v" || t.dataset.ls === "rho") { stEdit.layers[+t.dataset.k][t.dataset.ls] = t.value; stRefreshRow(+t.dataset.k); }
    if (t.dataset.ls === "q") {
      const k = +t.dataset.k, drop = document.querySelector(`[data-drop="${k}"]`), hits = matSearch(t.value, 10);
      drop.hidden = !hits.length;
      drop.innerHTML = hits.map(d => `<button type="button" data-pick="${d.i}" data-k="${k}"><span>${esc(d.n)}</span><small>${TYPES[d.t] || ""} · ${d.a && d.a !== 1 ? nf(d.a, 0) + " " : ""}${ul(d.u)}${d.u === "m2" && d.th ? ` · ${nf(d.th * 1000, 0)} mm` : ""} · A1–A3: ${nf(d.g["A1-A3"], 2)}</small></button>`).join("");
    }
  });
  document.addEventListener("change", e => {
    if (!stEdit || !e.target.closest || !e.target.closest("#drawer")) return;
    const t = e.target;
    if (t.id === "st-g") stEdit.g = t.value;
    if (t.dataset.ls === "mode") { const L = stEdit.layers[+t.dataset.k]; L.mode = t.value; if (t.value === "area") L.v = ""; stRebuildBody(); }
  });
  document.addEventListener("click", e => {
    const t = e.target.closest && e.target.closest("button"); if (!t) return;
    if (t.dataset.stEdit) { const s = P.structs.find(x => x.id === t.dataset.stEdit); if (s) openStruct(s, t); return; }
    if (t.dataset.stDup) { const s = P.structs.find(x => x.id === t.dataset.stDup); if (!s) return; const c = JSON.parse(JSON.stringify(s)); c.id = "s" + uid(); c.name = (s.name || "Szerkezet") + " (másolat)"; c.layers.forEach(L => L.id = uid()); P.structs.push(c); syncStruct(c); P.example = false; save(); render(); return; }
    if (t.dataset.stDel) {
      if (t.dataset.armed !== "1") { t.dataset.armed = "1"; t.textContent = "Biztosan?"; setTimeout(() => { t.dataset.armed = ""; t.textContent = "Törlés"; }, 3000); return; }
      deleteStruct(t.dataset.stDel); P.example = false; save(); render(); return;
    }
    if (t.id === "st-new") { openStruct(null, t); return; }
    if (!stEdit || !t.closest("#drawer")) return;
    if (t.dataset.pick) {
      const k = +t.dataset.k, L = stEdit.layers[k], d = BY_ID.get(+t.dataset.pick) || BY_ID.get(t.dataset.pick);
      L.i = d.i; if (!layerModes(d).includes(L.mode) || (L.mode === "th" && defLayerMode(d) !== "th")) L.mode = defLayerMode(d);
      stRebuildBody(); const nx = document.querySelector(`[data-ls="v"][data-k="${k}"]`); if (nx) nx.focus(); return;
    }
    if (t.id === "st-addl") { stEdit.layers.push({ id: uid(), i: null, mode: "th", v: "" }); stRebuildBody(); const q = document.querySelector(`[data-ls="q"][data-k="${stEdit.layers.length - 1}"]`); if (q) q.focus(); return; }
    if (t.dataset.ldel != null) { stEdit.layers.splice(+t.dataset.ldel, 1); stRebuildBody(); return; }
    if (t.dataset.lup != null) { const k = +t.dataset.lup; if (k > 0) { const a = stEdit.layers; [a[k - 1], a[k]] = [a[k], a[k - 1]]; stRebuildBody(); } return; }
    if (t.dataset.ldn != null) { const k = +t.dataset.ldn, a = stEdit.layers; if (k < a.length - 1) { [a[k + 1], a[k]] = [a[k], a[k + 1]]; stRebuildBody(); } return; }
    if (t.id === "st-cancel") { stEdit = null; closeInfo(); return; }
    if (t.id === "st-save") {
      const s = stEdit, msg = $("st-msg");
      s.layers = s.layers.filter(L => L.i != null);
      if (!s.name.trim()) { msg.textContent = "Adj nevet a szerkezetnek."; return; }
      if (!s.layers.length) { msg.textContent = "Adj hozzá legalább egy réteget anyaggal."; stEdit.layers.push({ id: uid(), i: null, mode: "th", v: "" }); stRebuildBody(); return; }
      delete s._new;
      P.structs = P.structs || [];
      const j = P.structs.findIndex(x => x.id === s.id); if (j >= 0) P.structs[j] = s; else P.structs.push(s);
      syncStruct(s); P.example = false; stEdit = null; save(); render(); closeInfo();
    }
  });
  // a lenyíló találatlista bezárása máshová kattintáskor
  document.addEventListener("mousedown", e => { if (!e.target.closest || e.target.closest(".st-pick")) return; document.querySelectorAll(".st-drop").forEach(x => x.hidden = true); });
