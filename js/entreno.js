// Entrenamiento: preguntas de 4 opciones para lo que cuesta. No toca la repetición espaciada.
// Las opciones «trampa» son los sitios con los que más se confunde: vecinos y países de la misma zona.

const GRUPO = (zona) => (/África/.test(zona) || /norte de África|sur de África/.test(zona) ? "África"
  : /Europa|europa/.test(zona) ? "Europa" : /Asia|Asiático|Oriente/.test(zona) ? "Asia"
  : /América|Caribe|Sudamérica|Centroamérica|Norteamérica/.test(zona) ? "América" : "Oceanía");

export const paisDe = (it) => (it.tipo === "pais" ? it.id : it.tipo === "bandera" ? "pc-" + it.iso : null);

/** Cuatro opciones (nombres) para un ítem, con la correcta incluida y barajadas. */
export function opciones(it, items, vecinos, P, rng) {
  const elegidas = [], usados = new Set([it.nombre]);
  const meter = (nombre) => { if (nombre && !usados.has(nombre) && elegidas.length < 3) { usados.add(nombre); elegidas.push(nombre); } };
  const pid = paisDe(it);
  if (pid && vecinos[pid]) {
    const v = vecinos[pid], nombre = (id) => P.get(id)?.nombre;
    for (const id of rng.shuffle([...v.vecinos])) meter(nombre(id));
    const misma = items.filter((x) => x.tipo === "pais" && x.id !== pid && vecinos[x.id]?.zona === v.zona);
    for (const x of rng.shuffle(misma)) meter(x.nombre);
    const grupo = GRUPO(v.zona), cerca = items.filter((x) => x.tipo === "pais" && x.id !== pid && vecinos[x.id] && GRUPO(vecinos[x.id].zona) === grupo);
    for (const x of rng.shuffle(cerca)) meter(x.nombre);
  } else {
    const mismo = items.filter((x) => x.tipo === it.tipo && x.id !== it.id && x.subtipo === it.subtipo);
    const cerca = mismo.filter((x) => Math.abs(x.nivel - it.nivel) <= 1);
    for (const x of rng.shuffle(cerca)) meter(x.nombre);
    for (const x of rng.shuffle(mismo)) meter(x.nombre);
    for (const x of rng.shuffle(items.filter((x) => x.tipo === it.tipo && x.id !== it.id))) meter(x.nombre);
  }
  return rng.shuffle([it.nombre, ...elegidas]);
}

/** Cómo se pregunta un país: en el mapa (la mitad de las veces), su capital, o de qué país es una capital. */
export function variante(it, rng) {
  if (it.tipo !== "pais" || !it.capitales?.length) return "mapa";
  const r = rng.random();
  return r < 0.5 ? "mapa" : r < 0.75 ? "capital" : "pais";
}
const capital = (it) => it.capitales[0].nombre;
/** Pregunta, respuesta correcta y 4 opciones según la variante. Las trampas son las mismas: vecinos y países de la zona. */
export function preguntaVariante(it, v, items, vecinos, P, rng) {
  const nombres = opciones(it, items, vecinos, P, rng);
  if (v === "mapa") return { correcta: it.nombre, ops: nombres };
  const porNombre = new Map(items.filter((x) => x.tipo === "pais").map((x) => [x.nombre, x]));
  if (v === "capital") {
    const ops = [...new Set(nombres.map((n) => porNombre.get(n)).filter((x) => x?.capitales?.length).map(capital))];
    for (const x of rng.shuffle([...porNombre.values()])) { if (ops.length >= 4) break; if (x.capitales?.length && !ops.includes(capital(x))) ops.push(capital(x)); }
    return { correcta: capital(it), ops, texto: ["¿Cuál es la capital de ", it.nombre, "?"] };
  }
  return { correcta: it.nombre, ops: nombres, texto: ["¿De qué país es capital ", capital(it), "?"] };
}

/** Zona del ítem para agruparlo: la región del país (países y banderas); el resto, por tipo y subtipo. */
export function zonaDe(it, vecinos) {
  const pid = it && paisDe(it);
  return pid && vecinos?.[pid] ? vecinos[pid].zona : it ? `${it.tipo}:${it.subtipo}` : null;
}
/** Agrupa la cola por zonas sin romper la prioridad: las zonas salen en el orden de su ítem más urgente. */
export function agruparPorZona(ids, P, vecinos) {
  const grupos = new Map();
  for (const id of ids) { const z = zonaDe(P.get(id), vecinos); if (!grupos.has(z)) grupos.set(z, []); grupos.get(z).push(id); }
  return [...grupos.values()].flat();
}

/** Cola del entrenamiento continuo.
 *  modo "medio": todo lo que tienes a medio aprender (sin acertar o acertado una vez), de lo que más fallas a lo que menos;
 *  lo que ya acertaste HOY en el entrenamiento va al final, para que no salgan siempre los mismos.
 *  modo "proximos": los próximos sitios nuevos, en el orden en que irán saliendo en las sesiones. */
export function colaEntreno({ estado, P, activos, excluir, proximos = [], acertadosHoy = new Set(), modo = "medio", n = 20, vecinos = null }) {
  if (modo === "proximos") return proximos.slice(0, n);
  const items = Object.entries(estado?.items ?? {}).filter(([id, r]) => P.has(id) && activos.includes(P.get(id).tipo) && !excluir.has(id) && (r.reps ?? 0) < 2);
  const dificultad = ([id, r]) => { const h = r.historial ?? [], fallos = h.slice(-6).filter((x) => !x[1]).length, acierto = h.length ? h.filter((x) => x[1]).length / h.length : 0;
    return fallos * 2 + ((r.reps ?? 0) === 0 ? 3 : 0) + (1 - acierto) * 2 + (h.length && !h[h.length - 1][1] ? 1 : 0); };
  const orden = items.map((x) => [acertadosHoy.has(x[0]) ? 1 : 0, -dificultad(x), x[0]])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1));
  if (!vecinos) return orden.map((x) => x[2]);
  // Por zonas (los vecinos seguidos, para compararlos), primero lo no acertado hoy y luego lo ya acertado
  return [0, 1].flatMap((k) => agruparPorZona(orden.filter((x) => x[0] === k).map((x) => x[2]), P, vecinos));
}

/** Estado del entrenamiento: cola de ids y lo respondido. */
export function nuevaRonda(ids) { return { cola: [...ids], idx: 0, primera: {}, repeticiones: {} }; }
/** Anota la respuesta. Un fallo vuelve unas preguntas más tarde (como mucho dos veces por sitio). */
export function responderRonda(ronda, id, ok, hueco = 4, zona = null) {
  if (!(id in ronda.primera)) ronda.primera[id] = ok;
  ronda.idx++;
  if (!ok && (ronda.repeticiones[id] ?? 0) < 2) {
    ronda.repeticiones[id] = (ronda.repeticiones[id] ?? 0) + 1;
    let pos = Math.min(ronda.cola.length, ronda.idx + hueco);
    if (zona) { // el fallo se repite dentro de su zona, antes de pasar a la siguiente
      const z = zona(id); let fin = ronda.idx; while (fin < ronda.cola.length && zona(ronda.cola[fin]) === z) fin++;
      pos = Math.min(pos, fin);
    }
    ronda.cola.splice(pos, 0, id);
  }
  return { fin: ronda.idx >= ronda.cola.length };
}
