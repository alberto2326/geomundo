// Interfaz. Toda la lógica está en logica.js / srs.js / comparar.js.
import { crearApp, APP_VERSION, NOVEDADES_VERSION, DIFICULTADES, VIDAS } from "./logica.js";
import { abrirIndexedDB } from "./almacen.js";
import { NOMBRE_TIPO, C } from "./srs.js";
import { horaMadrid, difDias, sumarDias } from "./util.js";
import { pantallaMedallas, celebrar } from "./medallas_ui.js";
import { MEDALLAS } from "./logros.js";
import { colaEntreno, nuevaRonda, responderRonda, variante, preguntaVariante, zonaDe } from "./entreno.js";
import { crearAzar } from "./util.js";

const $ = (s) => document.querySelector(s);
const vista = $("#vista");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fechaCorta = (iso, hoy) => { const d = difDias(iso, hoy); return d === 0 ? "hoy" : d === 1 ? "mañana" : new Date(iso + "T12:00:00Z").toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); };
const fechaLarga = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const MODO = { nuevo: "nuevo", repaso: "repaso", practica: "práctica extra" };
const NOMBRE_CAT = { pais: "Países y capitales", bandera: "Banderas", fisico: "Geografía física", espana: "España", estado: "Estados de EE. UU.", ciudad: "Ciudades del mundo" };
let app, imagenes = null, persistente = null, ultimaRetro = null, partida = null, vecinos = {}, mapasZona = {}, ronda = null;


// ---------- arranque ----------
async function iniciar() {
  try {
    const [catalogo, cuarentena, indice, config] = await Promise.all([
      fetch("data/catalogo.json").then((r) => r.json()),
      fetch("data/cuarentena.json").then((r) => r.json()).then((x) => x.ids).catch(() => []),
      fetch("img/indice.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("data/config.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    mapasZona = await fetch("data/zonas_mapa.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    vecinos = await fetch("data/vecinos.json").then((r) => (r.ok ? r.json() : null)).then((x) => x?.paises ?? {}).catch(() => ({}));
    imagenes = indice?.items && Object.keys(indice.items).length ? indice.items : null;
    const almacen = await abrirIndexedDB();
    app = await crearApp({ catalogo, almacen, cuarentena, imagenes, config });
  } catch (e) {
    vista.innerHTML = `<div class="error"><b>No se pudo abrir la app.</b><br>${esc(e.message)}<br><br>Si usas navegación privada, el navegador puede bloquear el almacenamiento local.</div>`;
    return;
  }
  if (navigator.storage?.persist) { try { persistente = (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch { persistente = false; } }
  if ("serviceWorker" in navigator) registrarSW();
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-ir]"); if (b) { e.preventDefault(); ir(b.dataset.ir); } });
  $("#zoom").addEventListener("click", () => ($("#zoom").hidden = true));
  ir(app.tieneProgreso() ? "inicio" : "bienvenida");
  ventanaInicial();
}
/** Bienvenida para quien empieza de cero; «Novedades» (una vez) para quien ya usaba la app. */
function ventanaInicial() {
  const pr = app.datos.prefs ?? {};
  if (!app.tieneProgreso()) return;
  if (pr.bienvenida_pendiente) {
    ventana(`<h2>¡Bienvenido! 🌍</h2>
      <p class="sub-ventana">Dos formas de jugar:</p>
      <ul class="lista-ventana">
        <li><span>🗺️</span><b>Sesión del día.</b> 5 preguntas con mapa. Lo nuevo te lo enseñamos antes de preguntártelo; lo que fallas vuelve pronto y lo que aciertas, cada vez más tarde. Así se te queda para siempre.</li>
        <li><span>🎮</span><b>Modo desafío.</b> 3 vidas, preguntas sin parar. ¿Hasta dónde llegas?</li>
        <li><span>🏅</span><b>Medallas y rachas</b> por jugar cada día.</li>
        <li><span>⚙️</span><b>Tú eliges</b> qué aprender, en Ajustes.</li>
      </ul>`,
      [["¡Vamos!", true, () => app.guardarPrefs({ bienvenida_pendiente: false })], ["Ver ajustes", false, async () => { await app.guardarPrefs({ bienvenida_pendiente: false }); ir("ajustes"); }]]);
  } else if (pr.novedades_vistas !== NOVEDADES_VERSION) {
    const fin = () => app.guardarPrefs({ novedades_vistas: NOVEDADES_VERSION });
    const vioLa26 = (pr.novedades_vistas ?? "0") >= "2.6.0";
    ventana(`<h2>Novedades 🎉</h2>
      <ul class="lista-ventana">
        <li><span>✨</span><b>Fichas para aprender.</b> Lo nuevo ya no te pilla en frío: primero lo ves con su mapa, su capital y sus vecinos, y luego te lo preguntamos.</li>
        <li><span>💪</span><b>Lo que se te resiste.</b> Si fallas algo dos veces seguidas, te lo enseñamos otra vez antes de preguntártelo.</li>
        ${vioLa26 ? "" : `<li><span>🎮</span><b>Modo desafío.</b> 3 vidas y a por el récord. No toca tus repasos.</li>
        <li><span>⏱️</span><b>Sesiones de 5</b> y <b>corrección al momento.</b> Si prefieres otra cosa, en Ajustes.</li>
        <li><span>🎯</span><b>Tú eliges qué aprender.</b> Pausa categorías sin perder nada.</li>`}
      </ul>`,
      [["¡Genial!", true, fin], ["Ver ajustes", false, async () => { await fin(); ir("ajustes"); }]]);
  }
}
/** Ventana emergente sencilla. botones: [[texto, principal, acción]] */
function ventana(html, botones) {
  const v = document.createElement("div"); v.className = "modal"; v.setAttribute("role", "dialog"); v.setAttribute("aria-modal", "true");
  v.innerHTML = `<div class="caja">${html}<div class="acciones">${botones.map(([t, p], i) => `<button class="btn ${p ? "prim" : ""}" data-b="${i}">${esc(t)}</button>`).join("")}</div></div>`;
  document.body.append(v);
  v.querySelectorAll("[data-b]").forEach((b) => (b.onclick = async () => { v.remove(); await botones[Number(b.dataset.b)][2]?.(); }));
  v.querySelector(".btn.prim")?.focus();
}
function registrarSW() {
  navigator.serviceWorker.register("sw.js").then((reg) => {
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) avisar("Hay una versión nueva de la app.", "Actualizar", () => { w.postMessage("activar"); }); });
    });
  }).catch(() => {});
  let recargado = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!recargado) { recargado = true; location.reload(); } });
}
function avisar(texto, boton, accion, ms = 0) {
  const a = $("#aviso");
  a.innerHTML = esc(texto) + (boton ? ` <button>${esc(boton)}</button>` : "");
  a.hidden = false;
  if (boton) a.querySelector("button").onclick = () => { a.hidden = true; accion(); };
  clearTimeout(avisar.t); if (ms) avisar.t = setTimeout(() => (a.hidden = true), ms);
}
function ir(pantalla, ...args) {
  if (!app.tieneProgreso() && !["bienvenida", "progreso"].includes(pantalla)) pantalla = "bienvenida";
  ({ inicio, bienvenida, pregunta, correccion, hoja, resumen, estadisticas, progreso, ajustes, desafio, juego, finJuego, entreno, entrenoPregunta, entrenoFin, medallas: () => pantallaMedallas(app, vista) })[pantalla](...args);
  document.querySelectorAll(".barra nav button").forEach((b) => (b.dataset.ir === pantalla ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  window.scrollTo(0, 0); vista.focus({ preventScroll: true });
}

// ---------- bienvenida (sin progreso) ----------
function bienvenida() {
  vista.innerHTML = `
    <section class="tarjeta ruta">
      <p class="titular">Aprende el mundo, cinco preguntas al día</p>
      <p class="estado">Países, capitales, banderas, ríos, montañas, España, Estados Unidos y grandes ciudades. Con mapas, repetición espaciada y medallas.</p>
      <button class="btn prim" id="cero">Empezar</button>
    </section>
    <p class="suave">¿Ya la usabas en otro móvil? <a href="#" data-ir="progreso">Carga tu copia de progreso</a>.</p>`;
  $("#cero").onclick = async () => { await app.empezarDeCero(); ir("inicio"); ventanaInicial(); };
}

// ---------- inicio ----------
/** Camino punteado con una chincheta por sesión del día: `hechas` rojas, la siguiente da un bote, y meta verde si está todo. */
const CORTO = { pais: "Países", bandera: "Banderas", fisico: "Física", espana: "España", estado: "Estados EE. UU.", ciudad: "Ciudades" };
function caminoSVG(hechas, total, alDia, etiqueta) {
  const n = Math.max(total, 1), W = 320, x0 = 18, x1 = alDia || !total ? W - 34 : W - 18;
  const pts = Array.from({ length: n }, (_, i) => [n === 1 ? x0 : x0 + (i * (x1 - x0)) / (n - 1), i % 2 ? 26 : 44]);
  if (alDia || !total) pts.push([W - 10, 30]);
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i], mx = (ax + bx) / 2; d += ` C${mx} ${ay} ${mx} ${by} ${bx} ${by}`; }
  const pin = (x, y, cl) => `<g class="${cl.includes("siguiente") ? "siguiente" : ""}"><path class="${cl.replace("siguiente", "").trim()}" d="M${x} ${y} c-2-5-9-8.5-9-15.5a9 9 0 1 1 18 0c0 7-7 10.5-9 15.5z"/><circle cx="${x}" cy="${y - 15.5}" r="3.4"/></g>`;
  const pines = total ? pts.slice(0, n).map(([x, y], i) => pin(x, y, i < hechas ? "hecha" : i === hechas ? "falta siguiente" : "falta")).join("") : "";
  const meta = alDia || !total ? (() => { const [x, y] = pts[pts.length - 1]; return `<path d="M${x} ${y} v-26" stroke="currentColor" stroke-width="2"/><path class="meta" d="M${x} ${y - 26} h14 l-4 6 4 6 h-14z"/>`; })() : "";
  return `<svg class="camino" viewBox="0 -4 ${W} 58" role="img" aria-label="${total ? etiqueta : "Nada pendiente hoy"}"><path class="traza" d="${d}"/>${pines}${meta}</svg>`;
}
function inicio() {
  const e = app.estadisticas(), hoy = app.hoy(), ses = app.sesion(), pend = app.preguntaPendiente();
  const hechaHoy = ses && !pend && ses.fecha === hoy;
  // Plan del día: repasos que vencen hoy (tipos activos) y sesiones aproximadas para hacerlos
  const ex = app.excluidos(), man = sumarDias(hoy, 1);
  let debidos = 0, manana = 0;
  for (const [id, r] of Object.entries(app.estado()?.items ?? {})) {
    if (!app.P.has(id) || ex.has(id)) continue;
    if ((r.vence ?? "9999") <= hoy) debidos++; else if (r.vence === man) manana++;
  }
  const hechasHoy = (app.datos.logros?.sesiones ?? []).filter((x) => x.fecha === hoy).length;
  const N = app.preguntasSesion(), tope = app.tope(), aprendiendo = tope ? app.srs.enAprendizajeTotal(app.estado() ?? { items: {} }, app.tipos) : 0;
  // Sesiones aproximadas: con los nuevos en pausa, las 10 preguntas son repasos; si no, unos 8 por sesión
  const porSesion = tope && aprendiendo >= tope ? N : Math.max(1, Math.round(N * 0.8)), sesNec = Math.ceil(debidos / porSesion);
  // La ruta de hoy: una chincheta por sesión (hechas en rojo, pendientes en blanco) y bandera de meta al final
  const totRuta = hechasHoy + sesNec, nRuta = Math.min(8, totRuta); // con más de 8 sesiones, las chinchetas son proporcionales
  const hechasRuta = totRuta > 8 ? Math.min(7, Math.round((hechasHoy * 8) / totRuta)) : hechasHoy;
  const ruta = caminoSVG(hechasRuta, nRuta, !debidos && hechasHoy > 0, `${hechasHoy} de unas ${totRuta} sesiones hechas hoy`);
  const plan = `<p class="plan">${hechasHoy ? `<span>Hoy llevas <b>${hechasHoy}</b> sesi${hechasHoy === 1 ? "ón" : "ones"}</span>` : ""}${debidos ? `<span>${sesNec === 1 ? "Queda <b>1 sesión</b>" : `Quedan unas <b>${sesNec} sesiones</b>`}</span>` : ""}<span>Mañana: <b>${manana}</b></span>${tope ? `<span>${aprendiendo >= tope ? `Nuevos en pausa (${aprendiendo}/${tope} a medio aprender)` : `A medio aprender: <b>${aprendiendo}</b>/${tope}`}</span>` : ""}</p>`;
  const titular = debidos
    ? `<p class="cifra-grande"><b>${debidos}</b><span>${debidos === 1 ? "repaso" : "repasos"}<br>para hoy</span></p>`
    : `<p class="titular">${hechasHoy ? "Repasos al día" : "Sin repasos hoy"}</p>`;
  let estadoDia;
  if (pend) estadoDia = `<p class="estado">Tienes la sesión <b>${esc(ses.sesion)}</b> a medias: vas por la <b>${pend.n}/${ses.preguntas.length}</b>.</p><button class="btn prim" id="empezar">Continuar sesión</button>`;
  else if (hechaHoy) estadoDia = `${debidos ? "" : `<p class="estado">Otra sesión te trae sitios nuevos y práctica.</p>`}<button class="btn ${debidos ? "prim" : ""}" id="empezar">${debidos ? "Siguiente sesión" : `Otra sesión de ${N}`}</button>`;
  else if (horaMadrid() >= 7) estadoDia = `<button class="btn prim" id="empezar">Empezar sesión</button>`;
  else estadoDia = `<p class="estado">La sesión de hoy se abre a las 07:00, pero puedes empezarla ya.</p><button class="btn prim" id="empezar">Empezar ahora</button>`;
  const ult = app.datos.meta?.ultima_exportacion, diasSinCopia = ult ? difDias(hoy, ult.slice(0, 10)) : null;
  const avisoCopia = diasSinCopia === null || diasSinCopia >= 7
    ? `<div class="banda">Tu progreso solo vive en este navegador. ${ult ? `Tu última copia es de hace ${diasSinCopia} días.` : "Aún no has descargado ninguna copia."} <a href="#" data-ir="progreso">Descargar copia</a></div>` : "";
  const avisoPersist = persistente === false ? `<div class="banda">El navegador no garantiza conservar los datos. Instala la app en la pantalla de inicio y descarga copias a menudo.</div>` : "";
  const beta = app.config?.modo === "beta" ? `<div class="banda beta"><b>${esc(app.config.nombre)}</b>: de momento solo salen países y capitales. Tu progreso del resto se guarda para cuando lleguen.</div>` : "";
  const sinImg = !imagenes ? `<div class="banda">Aún no hay imágenes cargadas: las preguntas mostrarán «imagen no disponible».</div>` : "";
  const { racha, medallas: med } = app.medallas(), gan = app.ganadas();
  const proxR = MEDALLAS.find((m) => m.tipo === "racha" && m.n > racha.actual);
  const nGan = MEDALLAS.filter((m) => !med[m.id].oculta && (gan[m.id] || med[m.id].nivel)).length, nTot = MEDALLAS.filter((m) => !med[m.id].oculta).length;
  const chips = `<div class="chips">
      <button class="chip fuego ${racha.hoyHecho ? "" : "apagada"}" data-ir="medallas"><span class="ico">🔥</span><span><b>${racha.actual} día${racha.actual === 1 ? "" : "s"}</b><small>${racha.hoyHecho ? "de racha · hoy ✓" : racha.actual ? "juega hoy para no perderla" : "empieza una racha hoy"}</small></span></button>
      <button class="chip" data-ir="medallas"><span class="ico">🏅</span><span><b>${nGan}<small style="display:inline;font-size:15px"> / ${nTot}</small></b><small>medallas ganadas</small></span></button>
    </div>`;
  const todas = app.estadisticasTodas(), activos = app.tipos;
  const filas = Object.entries(todas.por_tipo).map(([T, v]) => {
    const pc = (x) => (100 * Math.max(0, x) / v.total).toFixed(1) + "%", co = Math.max(v.consolidados, v.aprendidos);
    return `<li style="--c:var(--t-${T})" class="${activos.includes(T) ? "" : "pausa"}"><span>${CORTO[T] ?? esc(NOMBRE_TIPO[T])}${activos.includes(T) ? "" : "<small>en pausa</small>"}</span><span class="pista" role="img" aria-label="${v.aprendidos} aprendidos, ${v.consolidados} consolidados y ${v.vistos} vistos de ${v.total}"><i style="width:${pc(v.aprendidos)}"></i><i class="c" style="width:${pc(co - v.aprendidos)}"></i><i class="v" style="width:${pc(v.vistos - co)}"></i></span><span class="n"><b>${v.aprendidos}</b> / ${v.total}</span></li>`;
  }).join("");
  vista.innerHTML = `
    ${beta}${avisoCopia}${avisoPersist}${sinImg}
    <section class="tarjeta ruta">
      <p class="fecha">${esc(fechaLarga(hoy).replace(/^./, (c) => c.toUpperCase()))}</p>
      ${titular}
      ${ruta}
      ${plan}
      ${estadoDia}
    </section>
    ${chips}
    ${tarjetaDesafio()}
    ${tarjetaEntreno()}
    <section class="tarjeta atlas">
      <h2>Tu atlas</h2>
      <ul class="tipos">${filas}</ul>
      <p class="leyenda"><span><i></i>Aprendidos ${e.aprendidos}</span><span><i class="c"></i>Consolidados ${e.consolidados}</span><span><i class="v"></i>Vistos ${e.vistos}</span><span>Acierto 7 días: <b>${e.acierto_7_dias ?? "–"}${e.acierto_7_dias != null ? "%" : ""}</b></span></p>
      <div class="enlaces"><button class="btn" data-ir="ajustes">Elegir categorías</button><button class="btn" data-ir="estadisticas">Estadísticas</button></div>
    </section>
    ${pend ? `<button class="btn peligro" id="abandonar">Descartar la sesión a medias</button>` : ""}
    <p class="pie">Creada por Alberto Peñalba<br>Versión ${APP_VERSION} · funciona sin conexión</p>`;
  $("#empezar").onclick = empezar;

  app.verMedallas().then(celebrar);
  if ($("#abandonar")) $("#abandonar").onclick = async () => {
    if (confirm("¿Descartar esta sesión? Lo que ya corregiste se queda; las preguntas sin contestar volverán a salir más adelante.")) { await app.abandonarSesion(); ir("inicio"); }
  };
}
async function empezar() {
  const r = await app.sesionActual();
  if (!r.sesion) { avisar("Por hoy has terminado: no quedan repasos y los sitios nuevos están en pausa hasta que se asienten los que tienes a medias. ¡Vuelve mañana!", null, null, 7000); return; }
  ir("pregunta");
}

// ---------- pregunta ----------
function textoCorto(it) {
  if (it.tipo === "pais") return "¿Qué país está marcado en rojo y cuál es su capital?";
  if (it.tipo === "estado") return "¿Qué estado de EE. UU. está marcado en rojo?";
  return it.pregunta;
}
function imgsHTML(it, solucion = false) {
  const im = imagenes?.[it.id];
  if (solucion) return im?.a ? `<div class="imgs"><figure><img src="${esc(im.a)}" alt="Mapa con la respuesta" loading="lazy"><figcaption>Solución</figcaption></figure></div>` : "";
  const dos = it.imagenes === "cercana+contexto";
  const caja = (src, cap) => src ? `<figure><img src="${esc(src)}" alt="${cap}" decoding="async"><figcaption>${cap}</figcaption></figure>`
    : `<figure><div class="sinimg">Imagen no disponible todavía<br>(${cap.toLowerCase()})</div></figure>`;
  if (it.tipo === "bandera") return `<div class="imgs">${caja(im?.q, "Bandera")}</div>`;
  return `<div class="imgs ${dos ? "dos" : ""}">${caja(im?.q, dos ? "Vista cercana" : "Mapa")}${dos ? caja(im?.c, "Vista de contexto") : ""}</div>`;
}
function puntos(ses, actual) { return `<div class="puntos">${ses.preguntas.map((q) => `<i class="${q.corregida ? "h" : ""} ${q.n === actual ? "a" : ""}"></i>`).join("")}</div>`; }
// ---------- ficha: aprender antes de preguntar ----------
const lista = (l) => (l.length <= 1 ? l.join("") : l.slice(0, -1).join(", ") + " y " + l[l.length - 1]);
/** Pista de situación de un país: zona, vecinos y si tiene mar. */
function pistaPais(idPais) {
  const v = vecinos[idPais]; if (!v) return "";
  const nombres = v.vecinos.map((i) => app.P.get(i)?.nombre).filter(Boolean);
  const zona = v.zona ? `En ${v.zona}.` : "";
  if (!nombres.length) return `${zona} Es un país insular: no tiene fronteras terrestres.`;
  return `${zona} Limita con ${lista(nombres)}.${v.interior ? " Sin salida al mar." : ""}`;
}
function ficha(q, tipo) {
  const it = app.P.get(q.id), im = imagenes?.[it.id] ?? {}, ses = app.sesion(), tot = ses.preguntas.length;
  const quedanDespues = ses.preguntas.filter((x) => !x.corregida && x !== q).length;
  let sub = "";
  if (it.capitales) sub = `Capital: <b>${esc(it.capitales.map((c) => c.nombre).join(" / "))}</b>`;
  else if (it.capital_ref) sub = `Capital: <b>${esc(it.capital_ref.join(" / "))}</b>`;
  else if (it.tipo === "ciudad" && it.pais) sub = `Ciudad de <b>${esc(it.pais)}</b>`;
  const pista = it.tipo === "pais" ? pistaPais(it.id) : it.tipo === "bandera" ? pistaPais("pc-" + it.iso) : "";
  const fotos = it.tipo === "bandera" ? (im.q ? [[im.q, "Bandera"]] : []) : [[im.a, "Mapa"], it.tipo === "pais" || it.tipo === "estado" || it.tipo === "fisico" ? [im.c, "Dónde está"] : null].filter((x) => x && x[0]);
  vista.innerHTML = `
    <div class="cabeza"><span class="num">${q.n}/${tot}</span><span class="etiqueta" style="--c:var(--t-${it.tipo})">${esc(NOMBRE_TIPO[it.tipo])}</span></div>
    ${puntos(ses, q.n)}
    <section class="tarjeta ficha ${tipo}">
      <p class="sello-ficha">${tipo === "nuevo" ? "✨ Nuevo para ti" : "💪 Este se te resiste: repásalo"}</p>
      <h1>${esc(it.nombre)}</h1>
      ${sub ? `<p class="sub">${sub}</p>` : ""}
      ${pista ? `<p class="pista">📍 ${esc(pista.trim())}</p>` : ""}
    </section>
    ${fotos.length ? `<div class="imgs ${fotos.length > 1 ? "dos" : ""}">${fotos.map(([src, cap]) => `<figure><img src="${esc(src)}" alt="${cap}" decoding="async"><figcaption>${cap}</figcaption></figure>`).join("")}</div>` : ""}
    ${it.dato ? `<div class="dato">💡 ${esc(it.dato)}</div>` : ""}
    <button class="btn prim" id="vale">¡Lo tengo!</button>
    <p class="suave centro">${quedanDespues ? "Te lo preguntaremos al final de la sesión." : "Ahora te lo preguntamos."}</p>`;
  zoomImgs();
  $("#vale").onclick = async () => { $("#vale").disabled = true; await app.marcarFicha(q.n); ir("pregunta"); };
}

function pregunta() {
  const ses = app.sesion(), q = app.preguntaPendiente();
  if (!q) return ir("hoja");
  const tipoFicha = app.necesitaFicha(q);
  if (tipoFicha) return ficha(q, tipoFicha);
  const it = app.P.get(q.id), tot = ses.preguntas.length, cada = app.corregirCada();
  vista.innerHTML = `
    <div class="cabeza"><span class="num">${q.n}/${tot}</span><span class="etiqueta" style="--c:var(--t-${it.tipo})">${esc(NOMBRE_TIPO[it.tipo])}${q.modo === "repaso" ? " · repaso" : ""}</span></div>
    ${puntos(ses, q.n)}
    <p class="pregunta">${esc(textoCorto(it))}</p>
    ${imgsHTML(it)}
    <form class="respuesta" id="f" autocomplete="off">
      <input id="r" type="text" enterkeyhint="send" autocomplete="off" autocorrect="off" autocapitalize="sentences" spellcheck="false"
        placeholder="${it.tipo === "pais" ? "País, capital" : it.tipo === "estado" ? "Nombre del estado" : "Tu respuesta"}" aria-label="Tu respuesta">
      <button class="btn prim" type="submit">${cada ? "Comprobar" : q.n < tot ? "Siguiente" : "Terminar y corregir"}</button>
    </form>
    <button class="btn" id="nose">No lo sé</button>
    ${cada ? "" : `<p class="suave">Las correcciones salen al final, cuando respondas las ${tot}.</p>`}`;
  zoomImgs();
  let enviando = false;
  const enviar = async (txt) => {
    if (enviando) return; enviando = true;
    vista.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try { const r = await app.responder(q.n, txt); if (cada) { ultimaRetro = r; ir("correccion", q.n); } else { ultimaRetro = null; ir("pregunta"); } }
    catch (e) { enviando = false; avisar("No se pudo guardar la respuesta: " + e.message, null, null, 8000); vista.querySelectorAll("button").forEach((b) => (b.disabled = false)); }
  };
  $("#f").onsubmit = (e) => { e.preventDefault(); const v = $("#r").value.trim(); if (!v) { $("#r").focus(); return; } enviar(v); };
  $("#nose").onclick = () => enviar("no lo sé");
  setTimeout(() => $("#r")?.focus(), 50);
}

// ---------- corrección ----------
const ELOGIOS = ["¡Bien!", "¡Correcto!", "¡Eso es!", "¡Perfecto!", "¡Muy bien!", "¡Exacto!"];
/** Bloque de corrección de la pregunta n (resultado, partes, dato, mapa solución, próximo repaso y reevaluar). */
function bloqueCorreccion(n) {
  const ses = app.sesion(), q = ses.preguntas.find((x) => x.n === n), it = app.P.get(q.id), det = q.detalle ?? {};
  const r = ultimaRetro?.q?.n === n && ultimaRetro.q.respuesta === q.respuesta && ultimaRetro.retro ? ultimaRetro.retro
    : { ...app.srs.retroalimentacion(it, q, { partes: q.partes }, app.hoy()), ...(det.lineas ? { lineas: det.lineas, interpretada: det.interpretada, nota: det.nota } : {}) };
  r.dias = Math.max(0, difDias(q.proxima_revision, app.hoy()));
  const ok = q.resultado === "correcta", medio = q.resultado === "parcial" || q.resultado === "casi";
  const titulo = ok ? ELOGIOS[(n + ses.sesion.length) % ELOGIOS.length]
    : q.resultado === "parcial" ? "A medias (cuenta como fallo)" : q.resultado === "casi" ? "Casi: concreta un poco más" : q.resultado === "vacia" ? "Sin respuesta" : "No era eso";
  return `<div class="resultado ${ok ? "ok" : medio ? "medio" : "mal"}">
      <h2>${ok ? "✅" : medio ? "🟠" : "❌"} ${esc(titulo)}</h2>
      ${!ok ? `<p>Era <b>${esc(r.correcta)}</b>.</p>` : it.capitales || it.capital_ref ? `<p><b>${esc(r.correcta)}</b></p>` : `<p><b>${esc(it.nombre)}</b></p>`}
      ${r.lineas.length ? `<ul class="partes">${r.lineas.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
      ${r.interpretada ? `<p>Lo que dijiste es <b>${esc(r.interpretada)}</b>.</p>` : ""}
      ${q.resultado === "casi" && r.nota ? `<p class="suave">(${esc(r.nota)})</p>` : ""}
      <p class="suave">Tu respuesta: «${esc(q.respuesta)}»</p>
    </div>
    ${it.dato ? `<div class="dato">💡 ${esc(it.dato)}</div>` : ""}
    ${imgsHTML(it, true)}
    <p class="suave">Próximo repaso: ${esc(fechaLarga(q.proxima_revision))} (${r.dias === 1 ? "mañana" : `en ${r.dias} días`}).</p>
    ${!ok ? `<details><summary>Me equivoqué al escribir: reevaluar</summary>
      <form class="respuesta reeval" data-n="${n}"><input type="text" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Lo que querías decir"><button class="btn" type="submit">Reevaluar</button></form>
      <p class="suave">Se deshace la corrección anterior y se puntúa la nueva. Solo cuenta como acierto si la nueva respuesta es correcta.</p></details>` : ""}`;
}
function activarReevaluar(trasReevaluar) {
  vista.querySelectorAll("form.reeval").forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault(); const v = f.querySelector("input").value.trim(); if (!v) return;
    const n = Number(f.dataset.n);
    ultimaRetro = await app.responder(n, v, { reevaluar: true }); trasReevaluar(n); celebrar(await app.verMedallas());
  }));
}
function zoomImgs() { vista.querySelectorAll(".imgs img").forEach((img) => (img.onclick = () => { $("#zoom img").src = img.src; $("#zoom").hidden = false; })); }

function correccion(n, revision = false) {
  const ses = app.sesion(), q = ses.preguntas.find((x) => x.n === n), it = app.P.get(q.id), tot = ses.preguntas.length;
  const quedan = ses.preguntas.some((x) => !x.corregida);
  vista.innerHTML = `
    <div class="cabeza"><span class="num">${n}/${tot}</span><span class="etiqueta" style="--c:var(--t-${it.tipo})">${esc(NOMBRE_TIPO[it.tipo])}</span></div>
    ${puntos(ses, n)}
    ${bloqueCorreccion(n)}
    <button class="btn prim" id="sig">${revision ? (n < tot ? `Siguiente corrección (${n + 1}/${tot})` : "Ver resumen") : quedan ? "Siguiente" : "Ver resumen"}</button>`;
  zoomImgs();
  $("#sig").onclick = () => (revision ? (n < tot ? ir("correccion", n + 1, true) : ir("resumen")) : ir(quedan ? "pregunta" : "resumen"));
  activarReevaluar((m) => ir("correccion", m, revision));
  if (!quedan) app.verMedallas().then(celebrar);
}

// ---------- hoja: las 10 preguntas en una pantalla, dictado seguido ----------
function hoja(irA = null) {
  const ses = app.sesion();
  if (!ses) return ir("inicio");
  const tot = ses.preguntas.length, pend = ses.preguntas.filter((q) => !q.corregida);
  const bor = { ...(ses.borradores ?? {}) };
  const ac = ses.preguntas.filter((q) => q.resultado === "correcta").length;
  const cabecera = pend.length
    ? `<h1>${esc(ses.sesion)} · ${tot} preguntas</h1><p class="suave">Escribe la respuesta de cada pregunta y pulsa «Corregir» al final.${ses.preguntas.some((q) => app.P.get(q.id).capitales) ? " En país y capital, di las dos cosas." : ""}</p>`
    : `<h1>${ac}/${tot} aciertos</h1><p>Aquí tienes las ${tot} correcciones. <a href="#" data-ir="resumen">Ver resumen</a></p>`;
  vista.innerHTML = `${cabecera}
    ${ses.preguntas.map((q) => {
      const it = app.P.get(q.id);
      return `<section class="preg tarjeta" id="p${q.n}" data-n="${q.n}">
        <div class="cabeza"><span class="num">${q.n}/${tot}</span><span class="etiqueta" style="--c:var(--t-${it.tipo})">${esc(NOMBRE_TIPO[it.tipo])}${q.modo === "repaso" ? " · repaso" : ""}</span></div>
        ${q.corregida ? "" : `<p class="pregunta corta">${esc(textoCorto(it))}</p>${imgsHTML(it)}`}
        ${q.corregida ? bloqueCorreccion(q.n) : `<input class="caja" id="r${q.n}" data-n="${q.n}" type="text" enterkeyhint="next" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="${it.tipo === "pais" ? "País y capital" : it.tipo === "estado" ? "Nombre del estado" : "Tu respuesta"}" value="${esc(bor[q.n] ?? "")}">`}
      </section>`;
    }).join("")}
    ${pend.length ? `<div class="espaciador"></div>
    <div class="dock">
      <div class="oido" id="oido"></div>
      <button class="btn prim" id="corregir">Corregir</button>
    </div>` : `<button class="btn prim" data-ir="resumen">Ver resumen</button>`}`;
  zoomImgs();
  activarReevaluar((n) => hoja(n));
  if (irA) document.getElementById("p" + irA)?.scrollIntoView({ block: "start" });
  if (!pend.length) { app.verMedallas().then(celebrar); return; }

  let tGuardar = null;
  const guardarBor = () => { clearTimeout(tGuardar); tGuardar = setTimeout(() => app.guardarBorradores(bor).catch(() => {}), 400); };
  const cajas = () => [...vista.querySelectorAll("input.caja")];
  cajas().forEach((c) => (c.oninput = () => { bor[c.dataset.n] = c.value; c.classList.toggle("llena", !!c.value.trim()); guardarBor(); }));
  cajas().forEach((c) => { c.classList.toggle("llena", !!c.value.trim()); c.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const sig = cajas().find((x) => !x.value.trim() && x !== c); sig ? sig.focus() : $("#corregir").focus(); } }; });

  const oido = $("#oido");
  const contar = () => { const n = cajas().filter((c) => c.value.trim()).length; oido.textContent = `${n} de ${pend.length} respondidas`; };
  cajas().forEach((c) => c.addEventListener("input", contar)); contar();
  $("#corregir").onclick = async () => {
    const vacias = cajas().filter((c) => !c.value.trim());
    if (vacias.length && !confirm(`Hay ${vacias.length} sin responder (${vacias.map((c) => c.dataset.n).join(", ")}). ¿Las cuento como «no lo sé»?`)) { vacias[0].focus(); return; }
    $("#corregir").disabled = true;
    try {
      for (const c of cajas()) { const r = await app.responder(Number(c.dataset.n), c.value.trim() || "no lo sé"); ultimaRetro = null; }
      await app.guardarBorradores({});
      hoja(); window.scrollTo(0, 0);
    } catch (e) { $("#corregir").disabled = false; avisar("No se pudo corregir: " + e.message, null, null, 8000); }
  };
}

// ---------- resumen ----------
function resumen() {
  const ses = app.sesion();
  if (!ses) return ir("inicio");
  const ac = ses.preguntas.filter((q) => q.resultado === "correcta").length;
  const ic = { correcta: "✅", parcial: "🟠", casi: "🟡", incorrecta: "❌", vacia: "❌" };
  const nuevos = ses.preguntas.filter((q) => q.modo === "nuevo").length;
  const vuelven = ses.preguntas.filter((q) => q.resultado !== "correcta").length;
  vista.innerHTML = `
    <h1>${ac}/${ses.preguntas.length} aciertos</h1>
    <p>${nuevos ? `${nuevos} pregunta${nuevos > 1 ? "s" : ""} nueva${nuevos > 1 ? "s" : ""}. ` : ""}${vuelven ? `${vuelven === 1 ? "La que fallaste vuelve" : `Las ${vuelven} que fallaste vuelven`} mañana.` : "¡Sin fallos!"}</p>
    <div class="tarjeta"><ul class="lista">${ses.preguntas.map((q) => {
      const it = app.P.get(q.id);
      return `<li><span class="ic">${ic[q.resultado] ?? "·"}</span><span class="tx"><b>${q.n}.</b> ${esc(it.capitales ? `${it.nombre} (${it.capitales.map((c) => c.nombre).join(" / ")})` : it.nombre)}<br>
        <span class="suave">${esc(MODO[q.modo])} · vuelve ${q.proxima_revision ? (difDias(q.proxima_revision, app.hoy()) <= 1 ? "" : "el ") + esc(fechaCorta(q.proxima_revision, app.hoy())) : "–"}</span></span>
        ${q.resultado !== "correcta" ? `<button class="btn" style="width:auto;margin:0;padding:6px 10px" data-re="${q.n}">Revisar</button>` : ""}</li>`;
    }).join("")}</ul></div>
    <button class="btn" id="vercorr">Ver las correcciones una a una</button>
    <button class="btn prim" data-ir="inicio">Volver al inicio</button>
    <button class="btn" data-ir="progreso">Descargar copia del progreso</button>`;
  $("#vercorr").onclick = () => { ultimaRetro = null; ir("hoja"); };
  app.verMedallas().then(celebrar);
  vista.querySelectorAll("[data-re]").forEach((b) => (b.onclick = () => { ultimaRetro = null; ir("hoja", Number(b.dataset.re)); }));
}

// ---------- estadísticas ----------
// ---------- modo desafío ----------
const corazones = (n) => "❤️".repeat(Math.max(0, n)) + "🤍".repeat(Math.max(0, VIDAS - n));
function tarjetaDesafio() {
  const rec = app.records(), mejor = Object.entries(DIFICULTADES).filter(([k]) => rec[k]).map(([k, n]) => `${n} <b>${rec[k].puntos}</b>`).join(" · ");
  return `<button class="tarjeta desafio-card" data-ir="desafio">
      <span class="ico">🎮</span>
      <span class="tx"><b>Modo desafío</b><small>${mejor ? "Récord: " + mejor : "3 vidas. ¿Hasta dónde llegas?"}</small></span>
      <span class="ir">Jugar</span></button>`;
}
function desafio() {
  const cfg = app.datos.prefs?.desafio ?? {}, dif = cfg.dificultad ?? "facil", sel = cfg.tipos?.length ? cfg.tipos : app.tiposTodos, rec = app.records();
  const DESC = { facil: "Lo más conocido", media: "Ya te defiendes", dificil: "Todo el atlas" };
  vista.innerHTML = `
    <h1>Modo desafío</h1>
    <p class="suave">+1 punto por acierto. 3 vidas. No cuenta para tus repasos: juega sin miedo.</p>
    <section class="tarjeta ajuste"><h2>Dificultad</h2>
      <div class="opciones dif">${Object.entries(DIFICULTADES).map(([k, n]) => `<button class="opcion" data-d="${k}" aria-pressed="${k === dif}"><b>${n}</b><span>${DESC[k]} · ${app.poolDesafio(k, sel).length} preguntas${rec[k] ? ` · récord ${rec[k].puntos}` : ""}</span></button>`).join("")}</div></section>
    <section class="tarjeta ajuste"><h2>Categorías</h2>
      <ul class="interruptores">${app.tiposTodos.map((T) => `<li style="--c:var(--t-${T})"><label><i class="punto"></i><span class="tx"><b>${esc(NOMBRE_CAT[T] ?? T)}</b></span><input type="checkbox" role="switch" data-t="${T}" ${sel.includes(T) ? "checked" : ""} ${sel.includes(T) && sel.length === 1 ? "disabled" : ""}><i class="sw"></i></label></li>`).join("")}</ul></section>
    <button class="btn prim grande" id="jugar">¡A jugar!</button>`;
  const guardarY = async (p) => { const y = window.scrollY; await app.guardarPrefs({ desafio: { dificultad: dif, tipos: sel, ...p } }); desafio(); window.scrollTo(0, y); };
  vista.querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => guardarY({ dificultad: b.dataset.d })));
  vista.querySelectorAll("input[data-t]").forEach((c) => (c.onchange = () => {
    const t = [...vista.querySelectorAll("input[data-t]:checked")].map((x) => x.dataset.t);
    if (!t.length) { c.checked = true; return; }
    guardarY({ tipos: t });
  }));
  $("#jugar").onclick = () => { partida = app.nuevaPartida(dif, sel); ir("juego"); };
}
function juego(fb = null) {
  if (!partida) return ir("desafio");
  const p = partida, cab = `<div class="marcador"><span class="vidas" aria-label="${p.vidas} vidas">${corazones(p.vidas)}</span><span class="pts"><b>${p.puntos}</b> puntos</span></div>`;
  if (fb) { // corrección de la última respuesta
    const it = fb.it;
    vista.innerHTML = `${cab}
      <div class="resultado ${fb.ok ? "ok" : "mal"}"><h2>${fb.ok ? "✅ ¡+1!" : p.vidas ? "💔 Pierdes una vida" : "💔 Sin vidas"}</h2>
        ${fb.ok ? `<p><b>${esc(fb.correcta)}</b></p>` : `<p>Era <b>${esc(fb.correcta)}</b>.</p><p class="suave">Tu respuesta: «${esc(fb.resp)}»</p>`}</div>
      ${imgsHTML(it, true)}
      <button class="btn prim" id="sig">${p.fin ? "Ver resultado" : "Siguiente"}</button>`;
    zoomImgs();
    $("#sig").onclick = () => (p.fin ? ir("finJuego") : juego());
    $("#sig").focus();
    return;
  }
  const it = app.P.get(p.cola[p.idx]);
  vista.innerHTML = `${cab}
    <div class="cabeza"><span class="num">${p.idx + 1}</span><span class="etiqueta" style="--c:var(--t-${it.tipo})">${esc(NOMBRE_TIPO[it.tipo])}</span></div>
    <p class="pregunta">${esc(textoCorto(it))}</p>
    ${imgsHTML(it)}
    <form class="respuesta" id="f" autocomplete="off">
      <input id="r" type="text" enterkeyhint="send" autocomplete="off" autocorrect="off" autocapitalize="sentences" spellcheck="false" placeholder="${it.tipo === "pais" ? "País, capital" : it.tipo === "estado" ? "Nombre del estado" : "Tu respuesta"}" aria-label="Tu respuesta">
      <button class="btn prim" type="submit">Comprobar</button>
    </form>
    <button class="btn" id="nose">No lo sé</button>
    <button class="btn peligro" id="salir">Abandonar partida</button>`;
  zoomImgs();
  const enviar = (txt) => { const r = app.responderDesafio(p, txt); juego({ ...r, resp: txt }); window.scrollTo(0, 0); };
  $("#f").onsubmit = (e) => { e.preventDefault(); const v = $("#r").value.trim(); if (!v) return $("#r").focus(); enviar(v); };
  $("#nose").onclick = () => enviar("no lo sé");
  $("#salir").onclick = () => { if (confirm("¿Abandonar la partida? Se guarda tu puntuación si es récord.")) { p.fin = true; ir("finJuego"); } };
  setTimeout(() => $("#r")?.focus(), 50);
}
async function finJuego() {
  if (!partida) return ir("inicio");
  const p = partida, previo = app.records()[p.dificultad]?.puntos ?? 0, record = await app.cerrarPartida(p), todo = p.idx >= p.cola.length && p.vidas > 0;
  vista.innerHTML = `
    <section class="tarjeta ruta fin-juego">
      <p class="fecha">Modo desafío · ${DIFICULTADES[p.dificultad]}</p>
      <p class="cifra-grande"><b>${p.puntos}</b><span>${p.puntos === 1 ? "punto" : "puntos"}</span></p>
      <p class="titular">${todo ? "¡Lo has acertado todo! 🤯" : record ? "¡Nuevo récord! 🏆" : previo ? `Tu récord: ${previo}` : "¡Buena partida!"}</p>
      <button class="btn prim" id="otra">Otra partida</button>
      <button class="btn" data-ir="desafio">Cambiar dificultad</button>
      <button class="btn" data-ir="inicio">Volver al inicio</button>
    </section>`;
  if (record || todo) lanzarConfeti();
  $("#otra").onclick = () => { partida = app.nuevaPartida(p.dificultad, p.tipos); ir("juego"); };
}
function lanzarConfeti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = document.createElement("div"); c.className = "confeti"; c.style.position = "fixed"; c.style.zIndex = 41;
  const col = ["#e0353b", "#1e6e9e", "#ffd000", "#23866b", "#e2772c", "#5a5fc8"];
  c.innerHTML = Array.from({ length: 60 }, (_, i) => `<i style="left:${Math.random() * 100}%;background:${col[i % 6]};animation-duration:${1.6 + Math.random() * 1.6}s;animation-delay:${Math.random() * .4}s"></i>`).join("");
  document.body.append(c); setTimeout(() => c.remove(), 4000);
}

// ---------- entrenamiento: flujo continuo de 4 opciones, sales cuando quieras ----------
function tarjetaEntreno() {
  const n = app.srs.enAprendizajeTotal(app.estado() ?? { items: {} }, app.tipos);
  return `<button class="tarjeta desafio-card entreno-card" data-ir="entreno">
      <span class="ico">🧠</span>
      <span class="tx"><b>Entrenamiento</b><small>${n ? `Elige entre 4 con tus <b>${n}</b> a medio aprender. Sal cuando quieras` : "Elige entre 4 y adelántate a lo que viene"}</small></span>
      <span class="ir">Entrenar</span></button>`;
}
/** Lo acertado hoy en el entrenamiento (para mandarlo al final la próxima vez). */
function acertadosHoy() { const e = app.datos.prefs?.entreno_hoy; return new Set(e?.fecha === app.hoy() ? e.ok : []); }
async function anotarAcierto(id) {
  const e = app.datos.prefs?.entreno_hoy, ok = e?.fecha === app.hoy() ? e.ok : [];
  if (!ok.includes(id)) await app.guardarPrefs({ entreno_hoy: { fecha: app.hoy(), ok: [...ok, id] } });
}
function empezarEntreno(modo) {
  const cola = colaEntreno({ estado: app.estado(), P: app.P, activos: app.tipos, excluir: app.excluidos(), proximos: app.proximosNuevos(), acertadosHoy: acertadosHoy(), modo, vecinos });
  if (!cola.length && modo === "medio") return empezarEntreno("proximos");
  if (!cola.length) { avisar("Ahora mismo no hay nada que entrenar.", null, null, 4000); return ir("inicio"); }
  ronda = { ...nuevaRonda(cola), modo, rng: crearAzar("entreno-" + Date.now()) };
  ir("entrenoPregunta");
}
function entreno() { empezarEntreno("medio"); }
/** Imagen de la pregunta; si hay vista cercana y de contexto, en un carrusel deslizable con pestañas. */
function carruselEntreno(it) {
  const im = imagenes?.[it.id] ?? {};
  if (!im.q) return imgsHTML(it);
  if (!(it.imagenes === "cercana+contexto" && im.c)) return `<div class="imgs una-test"><figure><img src="${esc(im.q)}" alt="Imagen de la pregunta" decoding="async"></figure></div>`;
  return `<div class="carrusel">
      <div class="pestanas" role="tablist"><button role="tab" aria-selected="true" data-i="0">Cerca</button><button role="tab" aria-selected="false" data-i="1">Mapa general</button></div>
      <div class="pista-car">${[[im.q, "Vista cercana"], [im.c, "Mapa general"]].map(([src, alt]) => `<figure><img src="${esc(src)}" alt="${alt}" decoding="async"></figure>`).join("")}</div>
    </div>`;
}
function activarCarrusel() {
  const c = vista.querySelector(".carrusel"); if (!c) return;
  const pista = c.querySelector(".pista-car"), tabs = [...c.querySelectorAll("[data-i]")];
  const marcar = (i) => tabs.forEach((t, k) => t.setAttribute("aria-selected", String(k === i)));
  tabs.forEach((t) => (t.onclick = () => { pista.scrollTo({ left: pista.clientWidth * Number(t.dataset.i), behavior: "smooth" }); marcar(Number(t.dataset.i)); }));
  pista.addEventListener("scroll", () => marcar(Math.round(pista.scrollLeft / Math.max(1, pista.clientWidth))), { passive: true });
  pista.querySelectorAll("img").forEach((img) => (img.onclick = () => { $("#zoom img").src = img.src; $("#zoom").hidden = false; }));
}
function preguntaEntreno(it) {
  if (it.tipo === "pais") return "¿Qué país es?";
  if (it.tipo === "bandera") return "¿De qué país es esta bandera?";
  return textoCorto(it);
}
function entrenoPregunta() {
  if (!ronda) return ir("inicio");
  const id = ronda.cola[ronda.idx], it = app.P.get(id), repite = ronda.primera[id] === false;
  const v = variante(it, ronda.rng), { correcta, ops, texto } = preguntaVariante(it, v, app.items, vecinos, app.P, ronda.rng);
  const aciertos = Object.values(ronda.primera).filter(Boolean).length, quedan = ronda.cola.length - ronda.idx;
  const zona = zonaDe(it, vecinos), mapa = mapasZona[zona];
  vista.innerHTML = `
    <div class="marcador"><span class="pts">✓ <b>${aciertos}</b> · quedan ${quedan}</span>${mapa ? `<span class="zona-chip">📍 ${esc(mayus(zona))}</span>` : ""}<button class="btn salir" id="salir">Salir</button></div>
    ${repite ? `<p class="sello-ficha otra-vez">🔁 Otra vez: este lo fallaste antes</p>` : ""}
    ${texto ? `<p class="pregunta pregunta-texto">${esc(texto[0])}<b>${esc(texto[1])}</b>${esc(texto[2])}</p>` : `<p class="pregunta">${esc(preguntaEntreno(it))}</p>${carruselEntreno(it)}`}
    <div class="opciones-test">${ops.map((o) => `<button class="opcion-test" data-o="${esc(o)}">${esc(o)}</button>`).join("")}</div>
    <div id="fb"></div>`;
  zoomImgs(); activarCarrusel();
  $("#salir").onclick = () => salirEntreno();
  vista.querySelectorAll(".opcion-test").forEach((b) => (b.onclick = () => {
    const zonaId = (x) => zonaDe(app.P.get(x), vecinos);
    const ok = b.dataset.o === correcta, { fin } = responderRonda(ronda, id, ok, 4, zonaId);
    // Al cerrar una zona con varios países seguidos: mapa de la zona entera para fijarla
    const sigZona = fin ? null : zonaId(ronda.cola[ronda.idx]);
    let n = 0; for (let k = ronda.idx - 1; k >= 0 && zonaId(ronda.cola[k]) === zona; k--) n++;
    const cierre = mapa && sigZona !== zona && n >= 2;
    vista.querySelectorAll(".opcion-test").forEach((x) => { x.disabled = true; if (x.dataset.o === correcta) x.classList.add("bien"); });
    if (!ok) b.classList.add("mal");
    const pista = it.tipo === "pais" ? pistaPais(it.id) : it.tipo === "bandera" ? pistaPais("pc-" + it.iso) : "";
    $("#fb").innerHTML = `<div class="resultado ${ok ? "ok" : "mal"}"><h2>${ok ? "✅ ¡Eso es!" : `Era ${esc(correcta)}`}</h2>
        ${it.capitales ? `<p>${v === "mapa" ? "" : `${esc(it.nombre)} · `}Capital: <b>${esc(it.capitales.map((c) => c.nombre).join(" / "))}</b></p>` : ""}
        ${pista ? `<p class="suave">📍 ${esc(pista.trim())}</p>` : ""}${!ok ? `<p class="suave">Te lo volvemos a preguntar al final.</p>` : ""}</div>
      ${ok && v === "mapa" ? "" : imgsHTML(it, true)}
      <button class="btn prim" id="sig">${cierre ? "🗺️ Ver la zona entera" : fin ? "Ver resultado" : "Siguiente"}</button>`;
    if (ok) anotarAcierto(id); // acertado hoy (a la primera o al repetir): la próxima vez, al final de la cola
    const seguir = () => (fin ? ir("entrenoFin") : entrenoPregunta());
    zoomImgs(); $("#sig").onclick = () => (cierre ? mapaZona(zona, mapa, fin, seguir) : seguir());
    $("#sig").scrollIntoView({ block: "nearest", behavior: "smooth" });
  }));
}
const mayus = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** Pausa entre zonas del entrenamiento: el mapa con todos sus países y capitales. */
function mapaZona(zona, clave, fin, seguir) {
  vista.innerHTML = `
    <div class="marcador"><span class="pts">🗺️ ${esc(mayus(zona))}</span><button class="btn salir" id="salir">Salir</button></div>
    <p class="pregunta">Así encajan entre sí</p>
    <div class="imgs una-test mapa-zona"><figure><img src="img/zonas/zona-${esc(clave)}.webp" alt="Mapa de ${esc(zona)} con sus países y capitales" decoding="async"></figure></div>
    <p class="suave centro">Fíjate en quién linda con quién y dónde cae cada capital. Toca el mapa para ampliarlo.</p>
    <button class="btn prim" id="sig">${fin ? "Ver resultado" : "Siguiente zona"}</button>`;
  zoomImgs(); $("#salir").onclick = () => salirEntreno(); $("#sig").onclick = seguir;
}
function salirEntreno() {
  const ids = Object.keys(ronda?.primera ?? {}), bien = ids.filter((i) => ronda.primera[i]).length;
  ronda = null; ir("inicio");
  if (ids.length) avisar(`Entrenamiento: ${bien} de ${ids.length} a la primera.`, null, null, 4000);
}
function entrenoFin() {
  if (!ronda) return ir("inicio");
  const ids = Object.keys(ronda.primera), bien = ids.filter((i) => ronda.primera[i]), mal = ids.filter((i) => !ronda.primera[i]), medio = ronda.modo === "medio";
  vista.innerHTML = `
    <section class="tarjeta ruta fin-juego">
      <p class="fecha">Entrenamiento</p>
      <p class="titular">${medio ? "¡Vuelta completa! 🎉" : "¡Te has adelantado! 🚀"}</p>
      <p class="estado">${medio ? `Has repasado todos tus sitios a medio aprender: ${bien.length} de ${ids.length} a la primera.` : `${bien.length} de ${ids.length} a la primera.`}</p>
      ${mal.length ? `<p class="suave">Para la próxima: ${esc(lista(mal.slice(0, 8).map((i) => app.P.get(i).nombre)))}${mal.length > 8 ? "…" : ""}.</p>` : ""}
      ${medio ? `<button class="btn prim" id="otra">Otra vuelta</button><button class="btn" id="prox">Adelantarme con lo próximo</button>` : `<button class="btn prim" id="prox">Seguir adelantándome</button>`}
      <button class="btn" id="fin">Salir</button>
    </section>`;
  if (!mal.length) lanzarConfeti();
  $("#otra")?.addEventListener("click", () => empezarEntreno("medio"));
  $("#prox").onclick = () => empezarEntreno("proximos");
  $("#fin").onclick = () => { ronda = null; ir("inicio"); };
}

// ---------- ajustes ----------
function ajustes() {
  const N = app.preguntasSesion(), cada = app.corregirCada(), act = app.tipos, todas = app.estadisticasTodas().por_tipo;
  vista.innerHTML = `
    <h1>Ajustes</h1>
    <section class="tarjeta ajuste"><h2>Preguntas por sesión</h2>
      <div class="seg" role="radiogroup" aria-label="Preguntas por sesión">${[5, 10].map((n) => `<button role="radio" aria-checked="${n === N}" data-n="${n}">${n}</button>`).join("")}</div>
      <p class="suave">Con 5, una sesión dura un par de minutos. Si te apetece más, haz otra.</p></section>
    <section class="tarjeta ajuste"><h2>Corrección</h2>
      <div class="opciones">
        <button class="opcion" data-c="1" aria-pressed="${cada}"><b>Después de cada pregunta</b><span>Ves al momento si acertaste, con el mapa de la solución.</span></button>
        <button class="opcion" data-c="0" aria-pressed="${!cada}"><b>Todas al final</b><span>Respondes seguido y corriges la sesión entera al terminar.</span></button>
      </div></section>
    <section class="tarjeta ajuste"><h2>Categorías</h2>
      <ul class="interruptores">${app.tiposTodos.map((T) => { const on = act.includes(T), v = todas[T]; return `<li style="--c:var(--t-${T})"><label><i class="punto"></i><span class="tx"><b>${esc(NOMBRE_CAT[T] ?? T)}</b><small>${v.vistos} vistos de ${v.total}</small></span><input type="checkbox" role="switch" data-t="${T}" ${on ? "checked" : ""} ${on && act.length === 1 ? "disabled" : ""}><i class="sw"></i></label></li>`; }).join("")}</ul>
      <p class="suave">Pausar una categoría no borra nada: sus repasos esperan y vuelven cuando la reactives. Tiene que quedar al menos una.</p>
      ${(() => { const t = app.topeInfo(); return `<div class="tope-info"><p><b>Sitios a medio aprender a la vez: hasta ${t.tope}</b></p>
        <p class="suave">Se ajusta solo cada día: sube cuanto más juegas${t.porDia ? ` (ahora, unas ${t.porDia} preguntas al día)` : ""} y frena si aciertas menos del 80 %${t.acierto !== null ? ` (llevas un ${t.acierto} % esta semana)` : ""}. Así lo nuevo no tapa lo que estás aprendiendo. Máximo con tus categorías: ${t.maximo}.</p></div>`; })()}</section>
    <section class="tarjeta ajuste"><h2>Tu progreso</h2>
      <p class="suave">Se guarda solo en este móvil. Descarga una copia de vez en cuando o para pasarlo a otro dispositivo.</p>
      <button class="btn" data-ir="progreso">Descargar o cargar copia</button></section>
    <p class="pie">Los cambios se aplican desde la próxima sesión.</p>`;
  const guardarY = async (p) => { const y = window.scrollY; await app.guardarPrefs(p); ajustes(); window.scrollTo(0, y); };
  vista.querySelectorAll(".seg button").forEach((b) => (b.onclick = () => guardarY({ preguntas: Number(b.dataset.n) })));
  vista.querySelectorAll(".opcion").forEach((b) => (b.onclick = () => guardarY({ corregir_cada: b.dataset.c === "1" })));
  vista.querySelectorAll("input[data-t]").forEach((c) => (c.onchange = () => {
    const sel = [...vista.querySelectorAll("input[data-t]:checked")].map((x) => x.dataset.t);
    if (!sel.length) { c.checked = true; return; }
    guardarY({ tipos: sel });
  }));
}

function estadisticas() {
  const e = app.estadisticas();
  vista.innerHTML = `
    <h1>Estadísticas</h1>
    <div class="cifras">
      <div class="cifra"><b>${e.vistos}</b><span>vistos de ${e.total}</span></div>
      <div class="cifra"><b>${e.consolidados}</b><span>consolidados</span></div>
      <div class="cifra"><b>${e.aprendidos}</b><span>aprendidos</span></div>
      <div class="cifra"><b>${e.repasos_pendientes_hoy}</b><span>repasos hoy</span></div>
      <div class="cifra"><b>${e.racha_dias}</b><span>días de racha</span></div>
      <div class="cifra"><b>${e.acierto_total ?? "–"}${e.acierto_total != null ? "%" : ""}</b><span>acierto total</span></div>
    </div>
    <p class="suave">Acierto últimos 7 días: ${e.acierto_7_dias ?? "–"}${e.acierto_7_dias != null ? "%" : ""} · ${e.intentos} intentos. Consolidado = ${C.CONSOLIDADA_REPS} aciertos seguidos; aprendido = repaso a ${C.APRENDIDA_DIAS} días o más.</p>
    ${Object.keys(e.por_tipo).map((T) => { const v = e.por_tipo[T]; return `<div class="tarjeta"><h2>${esc(NOMBRE_TIPO[T])}</h2>
      <p>${v.vistos}/${v.total} vistos · ${v.consolidados} consolidados · ${v.aprendidos} aprendidos · acierto ${v.acierto ?? "–"}${v.acierto != null ? "%" : ""}</p>
      <table><tr><th>Nivel</th><th>Vistos</th><th>Consolidados</th><th></th></tr>
      ${Object.entries(v.niveles).map(([n, x]) => `<tr><td>N${n}</td><td>${x.vistos}/${x.total}</td><td>${x.consolidados}</td><td>${x.abierto ? "" : "🔒"}</td></tr>`).join("")}</table></div>`; }).join("")}
    ${e.puntos_debiles.length ? `<div class="tarjeta"><h2>Puntos débiles</h2><ul class="lista">${e.puntos_debiles.map((p) => `<li><span class="tx">${esc(p.nombre)} <span class="suave">· ${esc(NOMBRE_TIPO[p.tipo])}</span></span><span>${p.fallos} fallos</span></li>`).join("")}</ul></div>` : ""}`;
}

// ---------- progreso: descargar / cargar ----------
function descargar(nombre, texto) {
  const url = URL.createObjectURL(new Blob([texto], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: nombre });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function progreso() {
  const copias = app.tieneProgreso() ? await app.listarCopias() : [];
  const meta = app.datos.meta ?? {};
  vista.innerHTML = `
    <h1>Tu progreso</h1>
    <p>Se guarda solo en este navegador: no se sube a ningún sitio ni se sincroniza. Para pasarlo a otro móvil u ordenador, descárgalo aquí y cárgalo allí.</p>
    ${app.tieneProgreso() ? `<button class="btn prim" id="desc">⬇️ Descargar progreso</button>` : ""}
    <label class="btn ${app.tieneProgreso() ? "" : "prim"}">⬆️ Cargar / recuperar progreso<input type="file" id="fich" accept="application/json,.json"></label>
    <div id="previa"></div>
    ${meta.copia_previa ? `<button class="btn" id="deshacer">↩️ Deshacer la última carga</button>` : ""}
    ${copias.length ? `<details class="tarjeta"><summary>Copias automáticas en este dispositivo (${copias.length})</summary><ul class="lista">${copias.map((c) =>
      `<li><span class="tx">${esc(c.creada.slice(0, 16).replace("T", " "))} <span class="suave">· ${esc(c.motivo)}</span></span><button class="btn" style="width:auto;margin:0;padding:6px 10px" data-copia="${c.id}">Descargar</button></li>`).join("")}</ul></details>` : ""}
    <details class="tarjeta"><summary>Créditos y licencias</summary>
      <p>• Mapas: <b>Natural Earth</b> (dominio público).</p>
      <p>• Ríos San Lorenzo, Niemen y Ubangui: © colaboradores de <b>OpenStreetMap</b>, licencia ODbL 1.0.</p>
      <p>• Siete cordilleras y mesetas: <b>GMBA Mountain Inventory v2</b> (CC BY 4.0). Snethlage, M.A. et al. (2022), «A hierarchical inventory of the world's mountains for global comparative mountain science», <i>Scientific Data</i> 9:149, doi:10.1038/s41597-022-01256-y; GMBA-EarthEnv, doi:10.48601/earthenv-t9k2-1407.</p>
      <p>• Mar de Scotia y mar Cantábrico: <b>SeaVoX v19</b> (BODC/Marine Regions, CC BY 4.0, doi:10.14284/590); límite del Cantábrico según la división <b>ICES 8.c</b> (CC BY 4.0).</p>
      <p>• Ciudades de España: coordenadas de OpenStreetMap/Wikidata.</p>
      <p>• Vecinos y zonas de cada país: <b>mledoze/countries</b>, licencia ODbL 1.0.</p>
      <p>• Banderas: imágenes de flagcdn/Flagpedia. ${esc(app.items.filter((i) => i.atribucion).map((i) => i.atribucion).join(" "))}</p>
      <p>• Tipografía de titulares: <b>Inter Display</b>, © The Inter Project Authors, SIL Open Font License 1.1 (fonts/OFL.txt).</p>
      <p>• Curiosidades: escritas a mano en el proyecto; las de las ciudades del mundo, contrastadas con Wikipedia.</p>
    </details>
    <details class="tarjeta"><summary>Importante sobre tus datos</summary>
      <p>• Si borras los datos del navegador, usas navegación privada o cambias de móvil, el progreso de aquí se pierde. Descarga una copia a menudo.</p>
      <p>• Si usas la app en dos dispositivos, los cambios no se juntan solos: carga siempre la copia más reciente en el que vayas a usar.</p>
      <p>• Almacenamiento persistente: ${persistente === true ? "concedido ✅" : persistente === false ? "no concedido (instala la app en la pantalla de inicio)" : "no disponible"}.</p>
      <p>• La web es pública para quien tenga el enlace: el catálogo con las respuestas va en ella. Tu progreso no.</p>
    </details>`;
  if ($("#desc")) $("#desc").onclick = async () => { const ex = await app.exportar(); descargar(ex.nombre, ex.texto); await app.anotarExportacion(); avisar("Copia descargada: " + ex.nombre, null, null, 4000); };
  vista.querySelectorAll("[data-copia]").forEach((b) => (b.onclick = async () => { const c = await app.leerCopia(Number(b.dataset.copia)); descargar(c.nombre.replace(".json", "-copia-previa.json"), c.texto); }));
  if ($("#deshacer")) $("#deshacer").onclick = async () => {
    if (!confirm("¿Volver al progreso que tenías antes de la última carga?")) return;
    const r = await app.deshacerImportacion(); avisar(r.ok ? "Hecho: has vuelto al progreso anterior." : r.motivo, null, null, 5000); if (r.ok) ir("inicio");
  };
  $("#fich").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    const a = await app.analizarImportacion(await f.text());
    const caja = $("#previa");
    if (!a.ok) { caja.innerHTML = `<div class="error"><b>No se puede cargar «${esc(f.name)}».</b><br>${a.errores.map(esc).join("<br>")}<br>No se ha cambiado nada.</div>`; return; }
    const v = a.vista_previa, fila = (t, x, y) => `<tr><td>${t}</td><td>${esc(x ?? "–")}</td><td>${esc(y ?? "–")}</td></tr>`;
    caja.innerHTML = `<div class="tarjeta"><h2>Vista previa</h2>
      <p class="suave">«${esc(f.name)}» · ${esc(v.origen)}${v.exportado_en ? ` · exportado el ${esc(v.exportado_en.slice(0, 16).replace("T", " "))}` : ""}</p>
      <table><tr><th></th><th>Fichero</th><th>Ahora aquí</th></tr>
      ${fila("Ítems vistos", v.fichero.vistos, v.actual?.vistos)}${fila("Intentos", v.fichero.intentos, v.actual?.intentos)}
      ${fila("Acierto", v.fichero.acierto != null ? v.fichero.acierto + "%" : null, v.actual?.acierto != null ? v.actual.acierto + "%" : null)}
      ${fila("Consolidados", v.fichero.consolidados, v.actual?.consolidados)}${fila("Sesión", v.fichero.sesion, v.actual?.sesion)}</table>
      ${a.avisos.map((x) => `<div class="banda">${esc(x)}</div>`).join("")}
      ${v.actual ? `<p>Se sustituirá lo que tienes ahora. Antes se guarda una copia automática y podrás deshacerlo.</p>` : ""}
      <div class="fila"><button class="btn" id="cancelar">Cancelar</button><button class="btn prim" id="confirmar">Cargar este progreso</button></div></div>`;
    $("#cancelar").onclick = () => (caja.innerHTML = "");
    $("#confirmar").onclick = async () => {
      $("#confirmar").disabled = true;
      try { await app.aplicarImportacion(a.datos); avisar("Progreso cargado.", null, null, 4000); ir("inicio"); }
      catch (err) { caja.innerHTML = `<div class="error">No se pudo guardar: ${esc(err.message)}. Tus datos anteriores siguen intactos.</div>`; }
    };
  };
}

iniciar();
