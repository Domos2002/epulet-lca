  // ---------- projekt exportálása / importálása fájlként (a Claude-os és a telepített változat között is)
  // Formátum: { format: "epulet-lca-projekt", v: 1, exported, project, custom: [saját anyagok], image }
  const XFER_FMT = "epulet-lca-projekt";
  function usedCustomIds(p) {
    const ids = new Set();
    (p.rows || []).forEach(r => { const d = BY_ID.get(r.i); if (d && d.t === "u") ids.add(r.i); });
    (p.structs || []).forEach(s => (s.layers || []).forEach(L => { const d = BY_ID.get(L.i); if (d && d.t === "u") ids.add(L.i); }));
    return ids;
  }
  async function saveFile(filename, blob) {
    if (dlFn) { try { await dlFn.save({ filename, data: blob }); return "ok"; } catch (e) { if (e && e.code === "declined") return "declined"; } }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000); return "ok";
  }
  async function exportProject(p) {
    const ids = usedCustomIds(p);
    const pr = clone(p); delete pr.sum;
    const obj = { format: XFER_FMT, v: 1, exported: new Date().toISOString(), project: pr, custom: CUSTOM.filter(m => ids.has(m.id)).map(clone), image: IMGS.get(p.id) || null };
    const name = `${slug(p.name || "projekt")}.lca.json`;
    return saveFile(name, new Blob([JSON.stringify(obj)], { type: "application/json" }));
  }
  // saját anyag beillesztése: ha már megvan (ugyanaz az EPD), azt használjuk; különben új azonosítóval felvesszük
  async function mergeCustom(list) {
    const map = new Map(); let added = 0, reused = 0, k = 0;
    for (const m0 of list || []) {
      if (!m0 || m0.id == null || !m0.vals) continue;
      const same = CUSTOM.find(x => (m0.uuid && x.uuid === m0.uuid) || (x.id === m0.id && x.name === m0.name) || (m0.rn && x.rn === m0.rn && x.name === m0.name));
      if (same) { map.set(m0.id, same.id); reused++; continue; }
      const m = clone(m0);
      if (CUSTOM.some(x => x.id === m.id) || BY_ID.has(m.id)) m.id = Date.now() + (k++);
      CUSTOM.push(m); installCustom(m); await writeCustom(m); map.set(m0.id, m.id); added++;
    }
    return { map, added, reused };
  }
  async function importProjectFile(file) {
    let o; try { o = JSON.parse(await file.text()); } catch (e) { throw new Error("A fájl nem érvényes projektfájl (JSON)."); }
    if (!o || o.format !== XFER_FMT || !o.project) throw new Error("Ez nem Épület-LCA projektfájl.");
    const cm = await mergeCustom(o.custom);
    const remap = i => cm.map.has(i) ? cm.map.get(i) : i;
    const src = o.project, base = clone(src);
    delete base.id; delete base.created; delete base.updated; delete base.sum;
    (base.rows || []).forEach(r => r.i = remap(r.i));
    (base.structs || []).forEach(s => (s.layers || []).forEach(L => L.i = remap(L.i)));
    const before = (base.rows || []).length;
    const p = normalize(newProject(base));
    // a szerkezetek sorainak frissítése (ha a forrás régebbi vagy hiányos)
    const keepP = P; P = p; (p.structs || []).forEach(syncStruct); P = keepP;
    if (PROJECTS.some(x => x.name === p.name)) p.name = (p.name || "Projekt") + " (importált)";
    PROJECTS.push(p); P = p; dirty = true; await flush();
    if (o.image && o.image.full) await storeImg(p.id, o.image);
    return { p, dropped: before - p.rows.length, added: cm.added, reused: cm.reused };
  }
