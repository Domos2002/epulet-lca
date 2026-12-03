  // ---------- MI-asszisztens: költségvetés / rétegrend-leírás → szerkezetek és tételek → EPD-párosítás → projekt
  // 1) kinyerés (MI): a dokumentumból szerkezetek (felület + rétegek) és tételek (mennyiség + egység), keresőszavakkal
  // 2) jelöltek (helyi keresés): tételenként legfeljebb 8 adatkészlet az ÖKOBAUDAT-ból és a saját anyagokból
  // 3) választás (MI): a jelöltek közül a legjobb, megbízhatósággal és indoklással – csak létező azonosító választható
  // 4) jóváhagyás (felhasználó): táblázat, a mennyiség átszámítása az EPD egységére, hozzáadás a projekthez
  const AS_GROUPS = SGROUPS.map(g => g.id).join("|");
  let AS = null;                 // { src, items: [...], log: [], busy, ctl }
  let xlsxP = null;
  function loadXlsx() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (!xlsxP) xlsxP = new Promise((ok, bad) => {
      const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
      s.onload = () => window.XLSX ? ok(window.XLSX) : bad(new Error("xlsx")); s.onerror = () => { xlsxP = null; bad(new Error("Az Excel-olvasó nem töltődött be (internetkapcsolat?).")); };
      document.head.appendChild(s);
    });
    return xlsxP;
  }
  // bemeneti fájl → szöveg (Excel: munkalaponként tabulátorral tagolt sorok; PDF: szöveg sorokba rendezve)
  async function fileToText(f) {
    const n = f.name.toLowerCase();
    if (/\.(xlsx|xlsm|xls|ods)$/.test(n)) {
      const X = await loadXlsx(), wb = X.read(new Uint8Array(await f.arrayBuffer()), { type: "array" });
      return wb.SheetNames.map(s => `=== Munkalap: ${s} ===\n` + X.utils.sheet_to_csv(wb.Sheets[s], { FS: "\t", blankrows: false, strip: true })
        .split("\n").filter(l => l.replace(/\t/g, "").trim()).map((l, i) => `${i + 1}\t${l}`).join("\n")).join("\n\n");
    }
    if (/\.pdf$/.test(n)) return (await pdfToText(f)).text;
    return await f.text();
  }
  const AS_KIND = {
    kv: "Tételes költségvetés vagy kiírás (tételek mennyiséggel és egységgel)",
    rr: "Rétegrendek és felületek (szerkezetek rétegei vastagsággal, és a szerkezetek felülete)",
    any: "Egyéb leírás (vegyes: rétegrend, felületek, tételek)"
  };
  function extractPrompt(text, kind, ctx) {
    return `Épület életciklus-elemzéséhez (LCA, EN 15978) kell a beépített anyagok mennyisége. Az alábbi dokumentum: ${AS_KIND[kind]}. ${ctx ? "Az épületről: " + ctx + "." : ""}
Feladat: gyűjtsd ki a dokumentumból az ÉPÍTŐANYAGOKAT és mennyiségüket. Kizárólag a dokumentumban szereplő számokat használd; ne becsülj és ne találj ki mennyiséget. Ahol a vastagság vagy felület nem derül ki, írj null-t.
Két forma van:
- "structures": olyan szerkezetek, amelyeknek ismert a FELÜLETE és a RÉTEGRENDJE (pl. „külső fal 185 m², 38 cm tégla + 15 cm EPS + vakolat”). A rétegek sorrendje kívülről befelé / felülről lefelé.
- "items": egyedi tételek mennyiséggel (pl. „C25/30 beton 38 m³”, „betonacél 2,9 t”, „ablak 12 db”, „EPS 150 mm 185 m²”). Egy m²-ben megadott réteganyagnál add meg a vastagságot is (thickness_mm), ha a tételszövegből kiderül.
Ne vegyél fel: munkadíjat önmagában, gépbérletet, szállítást, bontást, ideiglenes szerkezetet (zsaluzat, állvány), segédanyagot (ragasztó, dübel, tömítő) – hacsak nem jelentős tömegű. Ha egy tétel anyag + munka, az anyagot vedd fel.
Minden anyaghoz adj keresőszavakat az ÖKOBAUDAT német nyelvű adatbázisához ("search_de": 2–3 rövid német kifejezés, pl. "Transportbeton C25/30", "Mauerziegel", "Hochlochziegel", "EPS-Hartschaum", "Mineralwolle", "Steinwolle", "Bewehrungsstahl", "Gipskartonplatte", "Brettsperrholz", "Konstruktionsvollholz", "Kalkzementputz", "Dachziegel", "Bitumenbahn", "Estrich", "Fliesen", "Holzfenster", "Kunststofffenster") és angolul ("search_en": 1–2 kifejezés).
"group" értékei: alap (alapozás, talajon fekvő), kfal (külső fal), bfal (belső fal), fodem (födém, lépcső), teto (tető), hom (homlokzat, hőszigetelés), nyil (nyílászáró), burk (burkolat, felületképzés), gep (épületgépészet), egyeb.
"source": a tétel helye a dokumentumban (tételszám, sorszám vagy rövid idézet), hogy ellenőrizhető legyen.
Válasz: egyetlen JSON-objektum, pontosan ebben a szerkezetben:
{"structures":[{"name":"","group":"${AS_GROUPS}","area_m2":0,"openings_m2":null,"source":"","layers":[{"material":"","thickness_mm":null,"kg_per_m2":null,"per_m2":null,"search_de":[""],"search_en":[""]}]}],
 "items":[{"name":"","group":"","quantity":0,"unit":"m3|m2|m|kg|t|db","thickness_mm":null,"density_kg_m3":null,"source":"","search_de":[""],"search_en":[""]}],
 "skipped":[{"text":"","reason":""}],
 "assumptions":[""]}
Dokumentum:
"""
${text}
"""`;
  }
  function matchPrompt(list) {
    return `Épület-LCA: minden anyaghoz válaszd ki a felsorolt jelöltek közül a legjobban illő környezeti adatkészletet (EPD). Csak a jelöltek "id"-je közül választhatsz; ha egyik sem illik (más anyag, más termék), írj null-t.
Szempontok sorrendben: 1) ugyanaz az anyag és termékfajta (pl. falazóblokk ≠ burkolótégla; C25/30 betonhoz a legközelebbi szilárdsági osztály); 2) a mennyiség egysége átváltható legyen (m³-es anyaghoz m³-es vagy sűrűséggel kg-os adat, m²-es réteghez m²-es vastagsággal vagy m³-es adat); 3) ha a dokumentum konkrét gyártót vagy terméket nevez meg és van rá gyártói EPD, azt; különben a generikus/átlag adatot; 4) a saját anyag (típus: saját) elsőbbséget kap, ha ugyanaz a termék.
"confidence": "high" (egyértelmű), "medium" (hasonló, de nem azonos termék), "low" (csak távoli megfelelő). "reason": egy rövid magyar mondat.
Válasz: egyetlen JSON-objektum: {"choices":[{"key":"","id":null,"confidence":"high|medium|low","reason":""}]}
Anyagok és jelöltjeik:
${JSON.stringify(list)}`;
  }
  const asNum = x => { const v = typeof x === "number" ? x : parseNum(x); return isFinite(v) && v > 0 ? v : null; };
  // helyi jelöltkeresés a keresőszavakra (az MI csak ezek közül választhat)
  function candidatesFor(terms) {
    const seen = new Map();
    (terms || []).filter(Boolean).slice(0, 6).forEach((t, ti) => matSearch(t, 6).forEach((d, r) => { const sc = ti * 2 + r + (d.t === "u" ? -3 : 0); if (!seen.has(d.i) || seen.get(d.i).sc > sc) seen.set(d.i, { d, sc }); }));
    return [...seen.values()].sort((a, b) => a.sc - b.sc).slice(0, 8).map(x => x.d);
  }
  const candInfo = d => ({ id: d.i, name: d.n + (d.e ? " / " + d.e : ""), unit: `${d.a && d.a !== 1 ? d.a + " " : ""}${d.u}`, type: d.t === "u" ? "saját" : (TYPES[d.t] || ""), density: d.rho || null, thickness_mm: d.th ? Math.round(d.th * 1000) : null, maker: d.o || null });
  // tétel → mennyiség az EPD egységében, a rétegrend-számoló képleteivel
  function itemQty(it, d) {
    if (!d) return { err: "nincs kiválasztott adatkészlet" };
    const q = asNum(it.quantity), u = String(it.unit || "").toLowerCase().replace("³", "3").replace("²", "2").replace("db", "pcs").replace(/^m3$/, "m3");
    if (!q) return { err: "nincs mennyiség" };
    if (u === "m2") {
      const th = asNum(it.thickness_mm), s = { area: q, open: 0 };
      const mode = th ? "th" : (d.u === "m2" ? "area" : null);
      if (!mode) return { err: "m²-es tételnél a vastagság kell ehhez az adatkészlethez" };
      if (d.u === "pcs" || d.u === "m") return { err: `m²-es tétel, de az adat ${ul(d.u)} egységű` };
      return layerQty({ i: d.i, mode, v: th || "", rho: it.density_kg_m3 || "" }, s);
    }
    if (u === "m3") {
      if (d.u === "m3") return { q, u: "du", txt: `${nf(q, 3)} m³` };
      if (d.u === "kg") { const rho = asNum(it.density_kg_m3) || d.rho || d.bd; return rho ? { q: q * rho, u: "du", txt: `${nf(q, 3)} m³ × ${nf(rho, 0)} kg/m³` } : { err: "m³ → kg: a sűrűség kell" }; }
      if (d.u === "m2" && d.th) return { q: q / d.th, u: "du", txt: `${nf(q, 3)} m³ ÷ ${nf(d.th * 1000, 0)} mm (EPD-vastagság)` };
      return { err: `m³-es tétel, de az adat ${ul(d.u)} egységű` };
    }
    if (u === "kg" || u === "t") {
      const kg = u === "t" ? q * 1000 : q;
      if (d.u === "kg") return { q: kg, u: "du", txt: `${nf(kg, 1)} kg` };
      if (d.k) return { q: kg, u: "kg", txt: `${nf(kg, 1)} kg (az adat tömegével átszámítva)` };
      return { err: "tömegben megadott tétel, de az adat tömege nem ismert" };
    }
    const du = d.u === "pcs" ? "pcs" : d.u;
    if ((u === "pcs" || u === "m") && u === du) return { q, u: "du", txt: `${nf(q, 2)} ${ul(d.u)}` };
    return { err: `a tétel egysége (${it.unit}) nem váltható át az adat egységére (${ul(d.u)})` };
  }
  function asLog(msg) { if (!AS) return; AS.log.push(msg); const el = $("as-log"); if (el) el.textContent = msg; }
  async function runAssistant(text, kind, ctx) {
    AS.busy = true; AS.ctl = new AbortController(); renderAssist();
    try {
      // 1) kinyerés – nagy dokumentumot darabokban
      const CH = 90000, parts = [];
      for (let i = 0; i < text.length; i += CH) { let j = Math.min(text.length, i + CH); if (j < text.length) { const nl = text.lastIndexOf("\n", j); if (nl > i + CH / 2) j = nl; } parts.push(text.slice(i, j)); if (j !== i + CH) i = j - CH; }
      const structs = [], items = [], skipped = [], assumptions = [];
      for (let k = 0; k < parts.length; k++) {
        asLog(`Dokumentum feldolgozása${parts.length > 1 ? ` (${k + 1} / ${parts.length}. rész)` : ""}… (fél–két perc is lehet)`);
        const r = await sampleFn.json(extractPrompt(parts[k], kind, ctx), { modelTier: "default", cache: false, signal: AS.ctl.signal });
        (r.structures || []).forEach(s => structs.push(s)); (r.items || []).forEach(x => items.push(x));
        (r.skipped || []).forEach(x => skipped.push(x)); (r.assumptions || []).forEach(x => assumptions.push(x));
      }
      // egységes lista: szerkezetek rétegei és tételek
      const list = [];
      structs.forEach((s, si) => (s.layers || []).forEach((L, li) => list.push({ key: `s${si}l${li}`, kind: "layer", si, li, name: L.material, group: s.group, L, terms: [...(L.search_de || []), ...(L.search_en || []), L.material] })));
      items.forEach((it, ii) => list.push({ key: `i${ii}`, kind: "item", it, name: it.name, group: it.group, terms: [...(it.search_de || []), ...(it.search_en || []), it.name] }));
      list.forEach(x => { x.cands = candidatesFor(x.terms); });
      // 2) választás – 20-as csomagokban
      const ask = list.filter(x => x.cands.length);
      for (let k = 0; k < ask.length; k += 20) {
        asLog(`EPD-párosítás: ${Math.min(k + 20, ask.length)} / ${ask.length} anyag…`);
        const chunk = ask.slice(k, k + 20).map(x => ({ key: x.key, material: x.name, quantity: x.kind === "item" ? `${x.it.quantity} ${x.it.unit}${x.it.thickness_mm ? ", " + x.it.thickness_mm + " mm" : ""}` : `réteg${x.L.thickness_mm ? ", " + x.L.thickness_mm + " mm" : ""}`, candidates: x.cands.map(candInfo) }));
        const r = await sampleFn.json(matchPrompt(chunk), { modelTier: "default", cache: false, signal: AS.ctl.signal });
        (r.choices || []).forEach(c => {
          const x = list.find(y => y.key === c.key); if (!x) return;
          const ok = c.id != null && x.cands.some(d => String(d.i) === String(c.id));   // csak létező jelölt fogadható el
          x.pick = ok ? x.cands.find(d => String(d.i) === String(c.id)).i : null;
          x.conf = ok ? (["high", "medium", "low"].includes(c.confidence) ? c.confidence : "low") : null;
          x.reason = String(c.reason || "").slice(0, 300);
        });
      }
      list.forEach(x => { x.on = !!x.pick && x.conf !== "low"; });
      AS.res = { structs, items, list, skipped, assumptions };
      asLog("");
    } catch (e) {
      AS.err = e && e.code === "cancelled" ? "Megszakítva." : e && (e.code === "not_granted" || e.code === "sampling_disabled") ? "Az MI használatát nem engedélyezted ennél az oldalnál." : e && e.code === "rate_limited" ? "Most túl sok kérés ment ki; várj pár percet, és próbáld újra." : e && e.code === "prompt_too_large" ? "A dokumentum túl nagy; töltsd fel kisebb részekben (pl. munkalaponként)." : "A feldolgozás nem sikerült: " + ((e && e.message) || "ismeretlen hiba");
    } finally { AS.busy = false; renderAssist(); }
  }
  const CONF_L = { high: "biztos", medium: "hasonló", low: "távoli" };
  function asRowHtml(x) {
    const d = x.pick != null ? BY_ID.get(x.pick) : null;
    const s = x.kind === "layer" ? AS.res.structs[x.si] : null;
    const c = !d ? { err: "nincs kiválasztva" } : x.kind === "item" ? itemQty(x.it, d) : (() => {
      const L = x.L, mode = asNum(L.thickness_mm) ? "th" : asNum(L.kg_per_m2) ? "kgm2" : asNum(L.per_m2) ? "perm2" : (d.u === "m2" ? "area" : "th");
      const v = mode === "th" ? L.thickness_mm : mode === "kgm2" ? L.kg_per_m2 : mode === "perm2" ? L.per_m2 : "";
      return layerModes(d).includes(mode) ? layerQty({ i: d.i, mode, v }, { area: s.area_m2, open: s.openings_m2 }) : { err: `a réteg megadása nem illik az adat egységéhez (${ul(d.u)})` };
    })();
    x.calc = c;
    const opts = x.cands.map(o => `<option value="${o.i}" ${String(o.i) === String(x.pick) ? "selected" : ""}>${esc(o.n.slice(0, 70))} · ${ul(o.u)}${o.t === "u" ? " · saját" : ""}</option>`).join("");
    return `<tr class="${x.on ? "" : "off"}"><td><input type="checkbox" data-as-on="${x.key}" ${x.on ? "checked" : ""} ${d && !c.err ? "" : "disabled"} aria-label="Felvétel a projektbe"></td>` +
      `<td><div class="as-n">${esc(x.name || "")}</div><div class="hint">${x.kind === "item" ? `${esc(String(x.it.quantity))} ${esc(x.it.unit || "")}${x.it.thickness_mm ? ` · ${esc(String(x.it.thickness_mm))} mm` : ""}` : `${x.L.thickness_mm ? esc(String(x.L.thickness_mm)) + " mm" : x.L.kg_per_m2 ? esc(String(x.L.kg_per_m2)) + " kg/m²" : "vastagság nélkül"}`}${(x.kind === "item" ? x.it.source : s.source) ? ` · forrás: ${esc(String(x.kind === "item" ? x.it.source : s.source).slice(0, 80))}` : ""}</div></td>` +
      `<td><select data-as-pick="${x.key}" aria-label="Adatkészlet"><option value="">– nincs –</option>${opts}</select>${x.conf ? `<span class="as-conf ${x.conf}">${CONF_L[x.conf]}</span>` : x.cands.length ? "" : `<div class="hint">nincs jelölt – keress rá kézzel az anyaglistában</div>`}${x.reason ? `<div class="hint">${esc(x.reason)}</div>` : ""}</td>` +
      `<td class="as-q">${c.err ? `<span class="cm-err">${esc(c.err)}</span>` : `<b>${nf(c.q, c.q < 10 ? 3 : 1)} ${c.u === "kg" ? "kg" : ul(d.u)}</b><div class="hint">${esc(c.txt || "")}</div>`}</td></tr>`;
  }
  function renderAssist() {
    const box = $("as-body"); if (!box || !AS) return;
    if (AS.busy) { box.innerHTML = `<div class="as-busy"><div class="spin" aria-hidden="true"></div><div><b id="as-log">${esc(AS.log[AS.log.length - 1] || "Feldolgozás…")}</b><div class="hint">Az MI előbb kigyűjti a tételeket, aztán mindegyikhez kiválasztja az adatkészletet a program által talált jelöltek közül.</div></div><button class="btn" type="button" id="as-stop">Megszakítás</button></div>`; return; }
    if (AS.err) { box.innerHTML = `<p class="note">${esc(AS.err)}</p>`; AS.err = null; return; }
    const R = AS.res; if (!R) { box.innerHTML = ""; return; }
    const head = `<thead><tr><th></th><th class="l">Anyag a dokumentumból</th><th class="l">Javasolt adatkészlet (EPD)</th><th class="l">Mennyiség az EPD egységében</th></tr></thead>`;
    let h = `<p class="hint">${R.structs.length} szerkezet, ${R.items.length} tétel. A pipával jelöltek kerülnek a projektbe; a „távoli” és a hibás egységű sorok alapból ki vannak kapcsolva. Az adatkészlet a lenyíló listában átírható.</p>`;
    R.structs.forEach((s, si) => {
      const g = SG_BY[s.group] || SG_BY.egyeb;
      h += `<h3 class="as-sh" style="--g:${g.color}"><span class="gdot"></span>${esc(s.name || "Szerkezet")} <span class="h2-sub">${esc(g.name)} · ${asNum(s.area_m2) ? nf(asNum(s.area_m2), 2) + " m²" : "felület nélkül"}${asNum(s.openings_m2) ? " − " + nf(asNum(s.openings_m2), 2) + " m² nyílás" : ""} · szerkezetként kerül be (utólag szerkeszthető)</span></h3>`;
      h += `<div class="tbl-wrap"><table class="as-tbl">${head}<tbody>${R.list.filter(x => x.kind === "layer" && x.si === si).map(asRowHtml).join("")}</tbody></table></div>`;
    });
    const its = R.list.filter(x => x.kind === "item");
    if (its.length) {
      SGROUPS.forEach(g => {
        const xs = its.filter(x => (SG_BY[x.group] ? x.group : "egyeb") === g.id); if (!xs.length) return;
        h += `<h3 class="as-sh" style="--g:${g.color}"><span class="gdot"></span>${esc(g.name)} <span class="h2-sub">tételek</span></h3><div class="tbl-wrap"><table class="as-tbl">${head}<tbody>${xs.map(asRowHtml).join("")}</tbody></table></div>`;
      });
    }
    if (R.skipped.length) h += `<details class="as-det"><summary>Kihagyott tételek (${R.skipped.length})</summary><ul>${R.skipped.slice(0, 200).map(x => `<li>${esc(String(x.text || "").slice(0, 140))} – <span class="muted">${esc(x.reason || "")}</span></li>`).join("")}</ul></details>`;
    if (R.assumptions.length) h += `<details class="as-det"><summary>Az MI feltevései (${R.assumptions.length})</summary><ul>${R.assumptions.map(x => `<li>${esc(String(x))}</li>`).join("")}</ul></details>`;
    const n = R.list.filter(x => x.on && x.calc && !x.calc.err).length;
    h += `<div class="btns as-foot"><button class="btn primary" type="button" id="as-apply" ${n ? "" : "disabled"}>${n} anyag hozzáadása a projekthez</button><span class="hint">A szerkezetek a „Szerkezetek” közé, a tételek az anyaglistába kerülnek, a megfelelő csoportba. Az eredményt ellenőrizd a forrásdokumentummal.</span></div>`;
    box.innerHTML = h;
  }
  function applyAssistant() {
    const R = AS.res; let ns = 0, nr = 0;
    P.structs = P.structs || [];
    R.structs.forEach((s, si) => {
      const xs = R.list.filter(x => x.kind === "layer" && x.si === si && x.on && x.calc && !x.calc.err); if (!xs.length) return;
      const st = { id: "s" + uid(), name: s.name || "Szerkezet", g: SG_BY[s.group] ? s.group : "egyeb", area: String(asNum(s.area_m2) || ""), open: asNum(s.openings_m2) ? String(asNum(s.openings_m2)) : "", note: `MI-asszisztens${s.source ? " · forrás: " + s.source : ""}`, layers: [] };
      xs.forEach(x => {
        const d = BY_ID.get(x.pick), L = x.L;
        const mode = asNum(L.thickness_mm) ? "th" : asNum(L.kg_per_m2) ? "kgm2" : asNum(L.per_m2) ? "perm2" : (d.u === "m2" ? "area" : "th");
        st.layers.push({ id: uid(), i: d.i, mode, v: String(mode === "th" ? L.thickness_mm : mode === "kgm2" ? L.kg_per_m2 : mode === "perm2" ? L.per_m2 : "") });
      });
      P.structs.push(st); syncStruct(st); ns++;
    });
    R.list.filter(x => x.kind === "item" && x.on && x.calc && !x.calc.err).forEach(x => {
      P.rows.push({ i: x.pick, q: +x.calc.q.toPrecision(12), u: x.calc.u, g: SG_BY[x.group] ? x.group : defGroup(BY_ID.get(x.pick)), ai: 1 }); nr++;
    });
    P.example = false; save(); render(); closeInfo(); AS = null;
    const st = $("save-st"); if (st) st.textContent = `MI-asszisztens: ${ns} szerkezet és ${nr} tétel hozzáadva.`;
  }
  function openAssistant(from) {
    AS = { log: [], res: null };
    let h = head("MI-asszisztens: mennyiségek és EPD-k a dokumentumból", "Adatbevitel");
    if (!sampleFn) {
      h += `<p class="note">Az MI-asszisztens itt nem érhető el. A <b>Claude-os változatban</b> ingyenesen használható (a Claude-fiókodat használja); a telepített programban saját Anthropic API-kulccsal (⋯ → MI-funkciók). Az eredményt a projekt menüjének „Projekt exportálása” pontjával viheted át, és a kezdőlapon a „Projekt importálása” gombbal töltheted be.</p>`;
      openDrawer(h, from, true); return;
    }
    h += `<p>Tölts fel egy <b>tételes költségvetést</b> (Excel vagy PDF), vagy a <b>rétegrendek és felületek</b> leírását (PDF, szöveg, vagy másold be). Az MI kigyűjti az anyagokat és mennyiségeiket, a program megkeresi hozzájuk a lehetséges adatkészleteket, az MI kiválasztja a legjobbat – te pedig jóváhagyod. Az MI csak a dokumentumban szereplő számokat használja.</p>` +
      `<div class="cm-grid"><label class="field"><span class="label">Dokumentum típusa</span><select id="as-kind">${Object.entries(AS_KIND).map(([k, v]) => `<option value="${k}">${esc(v.split(" (")[0])}</option>`).join("")}</select></label>` +
      `<label class="field wide"><span class="label">Az épület röviden (opcionális, segít az értelmezésben)</span><input id="as-ctx" placeholder="pl. kétszintes családi ház, 140 m², kerámia falazat, fafödém" value="${esc((P.report && P.report.btype) || "")}"></label></div>` +
      `<div class="as-in"><label class="btn primary">Fájl kiválasztása…<input type="file" id="as-file" accept=".xlsx,.xlsm,.xls,.ods,.pdf,.csv,.txt,.md" hidden></label><span class="hint" id="as-fname">Excel, PDF, CSV vagy szöveg</span></div>` +
      `<details id="as-paste-w"><summary>…vagy másold be a szöveget</summary><textarea id="as-paste" rows="8" placeholder="pl.&#10;Külső fal, 185 m², ebből nyílás 33 m²: 1 cm vakolat, 38 cm Porotherm 38 N+F, 15 cm EPS 80, 0,5 cm nemesvakolat&#10;Zárófödém 140 m²: 25 cm vb. lemez C25/30, 100 kg/m³ vasalás, 20 cm kőzetgyapot…"></textarea></details>` +
      `<div class="btns" style="margin-top:10px"><button class="btn primary" type="button" id="as-run">Feldolgozás</button><span class="hint" id="as-st" role="status"></span></div>` +
      `<div id="as-body" class="as-body"></div>`;
    openDrawer(h, from, true);
  }
  document.addEventListener("change", async e => {
    const t = e.target; if (!AS || !t.closest || !t.closest("#drawer")) return;
    if (t.id === "as-file") {
      const f = t.files[0]; t.value = ""; if (!f) return;
      $("as-fname").textContent = f.name; $("as-st").textContent = "Fájl beolvasása…";
      try { AS.text = await fileToText(f); AS.fname = f.name; $("as-st").textContent = `Beolvasva: ${nf(AS.text.length, 0)} karakter. Nyomd meg a „Feldolgozás” gombot.`; }
      catch (err) { AS.text = ""; $("as-st").textContent = (err && err.message) || "A fájlt nem sikerült beolvasni."; }
    }
    if (t.dataset.asOn) { const x = AS.res.list.find(y => y.key === t.dataset.asOn); x.on = t.checked; renderAssist(); }
    if (t.dataset.asPick != null) { const x = AS.res.list.find(y => y.key === t.dataset.asPick); x.pick = t.value ? (BY_ID.has(+t.value) ? +t.value : t.value) : null; x.conf = null; x.reason = t.value ? "kézzel választva" : ""; x.on = !!x.pick; renderAssist(); }
  });
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("button"); if (!b) return;
    if (b.id === "b-assist") { openAssistant(b); return; }
    if (!AS || !b.closest("#drawer")) return;
    if (b.id === "as-run") {
      const pasted = ($("as-paste") || {}).value || "", text = (pasted.trim() ? pasted : AS.text || "").trim();
      if (!text) { $("as-st").textContent = "Előbb válassz fájlt, vagy másold be a szöveget."; return; }
      if (new Blob([text]).size > 900000) { $("as-st").textContent = "A dokumentum nagyon nagy; töltsd fel kisebb részekben."; return; }
      $("as-st").textContent = ""; AS.res = null; runAssistant(text, $("as-kind").value, $("as-ctx").value.trim());
    }
    if (b.id === "as-stop" && AS.ctl) AS.ctl.abort();
    if (b.id === "as-apply") applyAssistant();
  });
