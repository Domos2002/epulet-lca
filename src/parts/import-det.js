  // ---------- determinisztikus beolvasás (MI nélkül): ArchiCAD-anyagkimutatás és a program kitölthető sablonja
  // táblázat sorai (Excel munkalapok, vagy tabulátorral / pontosvesszővel tagolt szöveg)
  async function fileToSheets(f) {
    const n = f.name.toLowerCase();
    if (/\.(xlsx|xlsm|xls|ods)$/.test(n)) {
      const X = await loadXlsx(), wb = X.read(new Uint8Array(await f.arrayBuffer()), { type: "array" });
      return wb.SheetNames.map(s => ({ name: s, rows: X.utils.sheet_to_json(wb.Sheets[s], { header: 1, raw: true, blankrows: false, defval: "" }) }));
    }
    if (/\.(csv|txt|tsv|xls\.txt)$/.test(n)) {
      const t = (await f.text()).replace(/^﻿/, ""), ls = t.split(/\r?\n/).filter(l => l.trim());
      const first = ls.slice(0, 30).join("\n"), d = (first.match(/\t/g) || []).length > 3 ? "\t" : (first.match(/;/g) || []).length > 3 ? ";" : ",";
      return [{ name: f.name, rows: ls.map(l => l.split(d).map(c => c.replace(/^"(.*)"$/, "$1").trim())) }];
    }
    return null;
  }
  const cellTxt = c => (c == null ? "" : String(c)).trim();
  // szám a cellából: „12,5”, „1 234,5 m³”, „0.38 m” – a mértékegységet külön visszaadja
  function cellNum(c) {
    if (typeof c === "number") return { v: c, u: "" };
    const s = cellTxt(c); if (!s) return { v: null, u: "" };
    const m = s.match(/^([-−–]?[\d\s.,' ]+)\s*([a-zA-Zµ²³\/0-9]*)\s*$/); if (!m) return { v: null, u: "" };
    const v = parseFloat(normNumText(m[1])); return { v: isFinite(v) ? v : null, u: norm(m[2] || "").replace("²", "2").replace("³", "3") };
  }
  const SKIP_MAT = /\b(leg ?(res|reteg|ter)|levego|air( ?space| ?gap)?|luft(schicht)?|ures|uregek|nincs|none|ohne|empty)\b/;
  const TOTAL_ROW = /^(mind)?(o?sszesen|osszes|total|grand total|summe|gesamt|insgesamt)\b/;
  // elemtípus → szerkezeti csoport (falnál nem dönthető el, hogy külső vagy belső: azt az MI vagy te döntöd el)
  function typeGroup(t) {
    const s = norm(t); if (!s) return null;
    if (/fodem|slab|decke|lepcso|stair|treppe/.test(s)) return "fodem";
    if (/teto|roof|dach|hejaz|shell|schale/.test(s)) return "teto";
    if (/alap|found|fundament|sav ?alap/.test(s)) return "alap";
    if (/ablak|ajto|window|door|fenster|tur|fuggonyfal|curtain|vorhang/.test(s)) return "nyil";
    if (/oszlop|gerenda|column|beam|stutze|trager|unterzug/.test(s)) return "egyeb";
    if (/gepesz|mep|cso|duct|pipe|rohr/.test(s)) return "gep";
    return null;
  }
  const isWall = t => /\bfal|wall|wand/.test(norm(t));
  // fejlécsor keresése: oszlopnév-minták súlyozva (magyar, angol, német ArchiCAD)
  const AC_COLS = {
    mat: [[/^(epitoanyag|building material|baustoff)/, 3], [/(epitoanyag|building material|baustoff)( ?nev| ?name)?/, 3], [/^(anyag|material)\b/, 2], [/^(nev|name)$/, 1]],
    vol: [[/(terfogat|volume|volumen).*(netto|net)/, 3], [/(terfogat|volume|volumen)/, 2]],
    area: [[/(felulet|terulet|area|surface|flache).*(netto|net)/, 3], [/(felulet|terulet|area|surface|flache)/, 2]],
    th: [[/(vastagsag|thickness|dicke|starke)/, 2]],
    rho: [[/(suruseg|density|dichte|rohdichte)/, 2]],
    mass: [[/(tomeg|suly|mass|weight|gewicht)/, 2]],
    type: [[/(elemtipus|element type|elementtyp|eszkoz|tool|werkzeug)/, 3], [/^(tipus|type|typ)$/, 1]],
    cnt: [[/^(darab|db|count|anzahl|stuck|pcs)\b/, 2]]
  };
  function findHeader(rows) {
    let best = null;
    rows.slice(0, 25).forEach((r, ri) => {
      const cols = {}, sc = {};
      r.forEach((c, ci) => { const h = norm(cellTxt(c)).replace(/\s+/g, " "); if (!h || h.length > 60) return;
        Object.entries(AC_COLS).forEach(([k, pats]) => pats.forEach(([re, w]) => { if (re.test(h) && (sc[k] || 0) < w && !Object.entries(cols).some(([k2, c2]) => k2 !== k && c2 === ci)) { cols[k] = ci; sc[k] = w; } })); });
      if (cols.mat == null || (cols.vol == null && cols.area == null && cols.mass == null)) return;
      const s = (sc.mat || 0) + (cols.vol != null ? 2 : 0) + (cols.area != null ? 1 : 0) + (cols.th != null ? 1 : 0) + (cols.type != null ? 1 : 0);
      if (!best || s > best.s) best = { ri, cols, s, head: r.map(cellTxt) };
    });
    return best;
  }
  // ArchiCAD (vagy más BIM-program) anyagkimutatása → tételek anyagonként (és elemtípusonként) összegezve
  function parseTakeoff(sheets, fname) {
    for (const sh of sheets) {
      const H = findHeader(sh.rows); if (!H) continue;
      const c = H.cols, hu = k => norm(H.head[c[k]] || "");
      const thMul = v => { const h = hu("th"); if (/\bmm\b/.test(h)) return v; if (/\bcm\b/.test(h)) return v * 10; if (/[(\[]\s*m\s*[)\]]|\bm$/.test(h)) return v * 1000; return v < 2 ? v * 1000 : v; };
      const agg = new Map(), skipped = [];
      for (let ri = H.ri + 1; ri < sh.rows.length; ri++) {
        const r = sh.rows[ri], name = cellTxt(r[c.mat]); if (!name) continue;
        const nn = norm(name);
        if (TOTAL_ROW.test(nn)) continue;
        if (SKIP_MAT.test(nn)) { skipped.push({ text: name, reason: "légréteg / nem anyag" }); continue; }
        const g = k => c[k] != null ? cellNum(r[c[k]]) : { v: null, u: "" };
        let vol = g("vol").v, area = g("area").v, mass = g("mass").v, rho = g("rho").v, cnt = g("cnt").v;
        const thc = g("th"); let th = thc.v != null && thc.v > 0 ? (thc.u === "mm" ? thc.v : thc.u === "cm" ? thc.v * 10 : thc.u === "m" ? thc.v * 1000 : thMul(thc.v)) : null;
        if (mass != null && /\bt\b|tonn/.test(hu("mass"))) mass *= 1000;
        if (!(vol > 0) && !(area > 0) && !(mass > 0) && !(cnt > 0)) continue;
        const type = c.type != null ? cellTxt(r[c.type]) : "";
        const key = norm(type) + "|" + nn;
        const a = agg.get(key) || { name, type, vol: 0, area: 0, mass: 0, cnt: 0, rho: null, ths: new Set(), rows: [] };
        a.vol += vol > 0 ? vol : 0; a.area += area > 0 ? area : 0; a.mass += mass > 0 ? mass : 0; a.cnt += cnt > 0 ? cnt : 0;
        if (rho > 0) a.rho = rho; if (th) a.ths.add(Math.round(th * 10) / 10); a.rows.push(ri + 1); agg.set(key, a);
      }
      if (!agg.size) continue;
      const rowsTxt = rs => rs.length > 4 ? `${rs[0]}–${rs[rs.length - 1]}. sor (${rs.length} sor)` : rs.join(", ") + ". sor";
      const items = [...agg.values()].map(a => {
        const th = a.ths.size === 1 ? [...a.ths][0] : null;
        const it = { name: a.name + (a.type ? ` (${a.type})` : ""), material: a.name, elemType: a.type, group: typeGroup(a.type), source: `${fname}${sheets.length > 1 ? " / " + sh.name : ""}, ${rowsTxt(a.rows)}`, det: "ac",
          thickness_mm: th, density_kg_m3: a.rho, wall: isWall(a.type) };
        if (a.vol > 0) Object.assign(it, { quantity: +a.vol.toPrecision(10), unit: "m3", area_m2: a.area > 0 ? +a.area.toPrecision(10) : null });
        else if (a.area > 0) Object.assign(it, { quantity: +a.area.toPrecision(10), unit: "m2" });
        else if (a.mass > 0) Object.assign(it, { quantity: +a.mass.toPrecision(10), unit: "kg" });
        else Object.assign(it, { quantity: a.cnt, unit: "db" });
        return it;
      });
      return { kind: "ac", label: "anyagkimutatás (BIM)", structs: [], items, skipped, info: `${items.length} anyag${H.cols.type != null ? " elemtípusonként" : ""}` };
    }
    return null;
  }
  // ---- a program kitölthető sablonja
  const TPL_S = ["Szerkezet neve", "Csoport", "Felület (m²)", "Nyílások (m²)", "Réteg anyaga", "Vastagság (mm)", "EPD (opcionális)", "Megjegyzés"];
  const TPL_I = ["Tétel / anyag", "Csoport", "Mennyiség", "Egység", "Vastagság (mm)", "Sűrűség (kg/m³)", "EPD (opcionális)", "Megjegyzés"];
  function groupOf(txt) {
    const s = norm(cellTxt(txt)); if (!s) return null;
    const g = SGROUPS.find(g => g.id === s) || SGROUPS.find(g => norm(g.name).startsWith(s) || s.startsWith(norm(g.name).split(/[ ,]/)[0]));
    return g ? g.id : typeGroup(s) || null;
  }
  // EPD-megadás a sablonban: a program azonosítója, ÖKOBAUDAT-UUID, vagy pontos név
  function epdOf(txt) {
    const s = cellTxt(txt); if (!s) return null;
    if (BY_ID.has(s)) return s; if (/^\d+$/.test(s) && BY_ID.has(+s)) return +s;
    const ns = norm(s);
    const d = DATA.find(d => d.id && String(d.id).toLowerCase() === s.toLowerCase()) || DATA.find(d => d.uuid && String(d.uuid).toLowerCase() === s.toLowerCase()) || DATA.find(d => norm(d.n) === ns) || DATA.find(d => d.e && norm(d.e) === ns);
    return d ? d.i : undefined;
  }
  const UNIT_OF = s => { const u = norm(cellTxt(s)).replace("²", "2").replace("³", "3").replace(/\s/g, ""); return /^(m3|kobmeter|m\^3)$/.test(u) ? "m3" : /^(m2|negyzetmeter|m\^2)$/.test(u) ? "m2" : /^(fm|m|folyometer)$/.test(u) ? "m" : /^(kg)$/.test(u) ? "kg" : /^(t|tonna)$/.test(u) ? "t" : /^(db|darab|pcs|stk)$/.test(u) ? "db" : u; };
  function parseTemplate(sheets, fname) {
    const find = (want, key) => { for (const sh of sheets) for (let ri = 0; ri < Math.min(10, sh.rows.length); ri++) { const r = sh.rows[ri].map(c => norm(cellTxt(c))); if (r.includes(norm(want[0])) && r.includes(norm(want[key]))) return { sh, ri, ix: want.map(w => r.indexOf(norm(w))) }; } return null; };
    const S = find(TPL_S, 4), I = find(TPL_I, 2); if (!S && !I) return null;
    const structs = [], items = [], bad = [];
    if (S) {
      let cur = null;
      for (let ri = S.ri + 1; ri < S.sh.rows.length; ri++) {
        const r = S.sh.rows[ri], v = k => r[S.ix[k]], name = cellTxt(v(0)), mat = cellTxt(v(4));
        if (/^pelda/.test(norm(name)) || (!name && cur && cur.ex)) { cur = { ex: true }; continue; }
        if (name) { cur = { name, group: groupOf(v(1)) || (isWall(name) ? "kfal" : "egyeb"), area_m2: cellNum(v(2)).v, openings_m2: cellNum(v(3)).v, source: `${fname}, Szerkezetek ${ri + 1}. sor`, layers: [], det: "tpl" }; structs.push(cur); }
        if (!mat || !cur || cur.ex) continue;
        const e = epdOf(v(6)); if (e === undefined) bad.push(`${ri + 1}. sor: „${cellTxt(v(6))}” – nincs ilyen EPD`);
        cur.layers.push({ material: mat, thickness_mm: cellNum(v(5)).v, epd: e || null });
      }
    }
    if (I) {
      for (let ri = I.ri + 1; ri < I.sh.rows.length; ri++) {
        const r = I.sh.rows[ri], v = k => r[I.ix[k]], name = cellTxt(v(0)); if (!name || /^pelda/.test(norm(name))) continue;
        const e = epdOf(v(6)); if (e === undefined) bad.push(`Tételek ${ri + 1}. sor: „${cellTxt(v(6))}” – nincs ilyen EPD`);
        items.push({ name, group: groupOf(v(1)), quantity: cellNum(v(2)).v, unit: UNIT_OF(v(3)) || "m3", thickness_mm: cellNum(v(4)).v, density_kg_m3: cellNum(v(5)).v, source: `${fname}, Tételek ${ri + 1}. sor`, epd: e || null, det: "tpl" });
      }
    }
    const st = structs.filter(s => s.layers.length);
    return { kind: "tpl", label: "kitöltött sablon", structs: st, items, skipped: bad.map(t => ({ text: t, reason: "az EPD-t nem találtam; párosítás a név alapján" })), info: `${st.length} szerkezet, ${items.length} tétel` };
  }
  async function downloadTemplate() {
    const X = await loadXlsx();
    const groups = SGROUPS.map(g => g.name).join(", ");
    const sS = [TPL_S,
      ["PÉLDA – Külső fal", "Külső falak", 185, 33, "Mészcement vakolat", 15, "", "a PÉLDA kezdetű sorokat a program kihagyja"],
      ["", "", "", "", "Porotherm 38 N+F falazat", 380, "", ""],
      ["", "", "", "", "EPS 80 hőszigetelés", 150, "", ""],
      ["", "", "", "", "Nemesvakolat", 5, "", ""],
      ["PÉLDA – Zárófödém", "Födémek", 140, "", "Vasbeton lemez C25/30", 200, "", ""],
      ["", "", "", "", "Kőzetgyapot", 250, "", ""]];
    const sI = [TPL_I,
      ["PÉLDA – Betonacél", "Alapozás", 2.9, "t", "", "", "", "a PÉLDA kezdetű sorokat a program kihagyja"],
      ["PÉLDA – Sávalap beton C16/20", "Alapozás", 12.4, "m3", "", "", "", ""],
      ["PÉLDA – Ablak, 3 rétegű üvegezés", "Nyílászárók", 26.4, "m2", "", "", "", "a felület m²-ben"]];
    const help = [["Kitölthető mennyiségsablon – Épület-LCA számoló"], [],
      ["Szerkezetek munkalap"], ["Egy sor = egy réteg. Új szerkezetnél írd be a nevét, csoportját és felületét; a következő rétegeinél ezeket hagyd üresen."],
      ["A rétegeket kívülről befelé / felülről lefelé sorold fel, vastagsággal (mm). A felület a teljes felület, a nyílások felületét külön oszlopba írd: a program levonja."],
      [], ["Tételek munkalap"], ["Egyedi tételek mennyiséggel és egységgel: m3, m2, m (folyóméter), kg, t, db. Az m²-es réteganyagnál add meg a vastagságot is."],
      [], ["Csoport (a program csoportjai)"], [groups],
      [], ["EPD (opcionális)"], ["Ha tudod, melyik adatkészlet kell: írd be a nevét pontosan úgy, ahogy a programban szerepel, vagy az ÖKOBAUDAT-azonosítóját (UUID). Üresen hagyva a program keres hozzá EPD-t (a Claude-os változatban az MI választ), és a jóváhagyó táblázatban módosíthatod."],
      [], ["A „PÉLDA” kezdetű sorokat a program kihagyja – nyugodtan töröld vagy írd felül őket."]];
    const wb = X.utils.book_new();
    const ws1 = X.utils.aoa_to_sheet(sS); ws1["!cols"] = [28, 16, 12, 12, 32, 14, 30, 30].map(w => ({ wch: w }));
    const ws2 = X.utils.aoa_to_sheet(sI); ws2["!cols"] = [34, 16, 12, 9, 14, 14, 30, 30].map(w => ({ wch: w }));
    const ws3 = X.utils.aoa_to_sheet(help); ws3["!cols"] = [{ wch: 120 }];
    X.utils.book_append_sheet(wb, ws1, "Szerkezetek"); X.utils.book_append_sheet(wb, ws2, "Tételek"); X.utils.book_append_sheet(wb, ws3, "Útmutató");
    const out = X.write(wb, { type: "array", bookType: "xlsx" });
    return saveFile("LCA-mennyisegsablon.xlsx", new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  }
  async function detectDet(f) {
    let sh = null; try { sh = await fileToSheets(f); } catch (e) { return null; }
    if (!sh) return null;
    return parseTemplate(sh, f.name) || parseTakeoff(sh, f.name);
  }
