#!/usr/bin/env python3
"""Mapas de zona para el entrenamiento: todos los países de una zona rotulados con su capital.

Uso: python3 tools/generar_mapas_zona.py <natural-earth-geojson> <salida> [zona ...]
Datos: Natural Earth (dominio público), países 10m y lugares poblados (capitales).
Escribe <salida>/zona-<clave>.png y <salida>/zonas.json ({zona_de_vecinos: clave}).
"""
import json, math, sys, os, re, unicodedata
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.path import Path
from matplotlib.patches import PathPatch
import matplotlib.patheffects as pe

NE, SAL = sys.argv[1], sys.argv[2]
SOLO = set(sys.argv[3:])
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cat = {i["id"]: i for i in json.load(open(f"{RAIZ}/data/catalogo.json"))["items"]}
vec = json.load(open(f"{RAIZ}/data/vecinos.json"))["paises"]

MAR, TIERRA, FRONTERA, TEXTO = "#cfe5f3", "#efe9dc", "#9c9686", "#1f2a36"
COLORES = ["#f6c6a8", "#bfe0b4", "#f3e19a", "#c9c3ea", "#f2b8c6", "#a9dcd6", "#e8cfa4", "#cfd9a0", "#b9d3ef", "#efc0a0"]

# El Pacífico va en un único mapa: sus zonas sueltas tienen 2-5 islas.
PACIFICO = {"la Polinesia", "la Melanesia", "la Micronesia", "Oceanía"}
def clave(z):
    if z in PACIFICO: return "oceania"
    s = unicodedata.normalize("NFD", z.lower()); s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z]+", "-", re.sub(r"^(el|la|los|las) ", "", s)).strip("-")
TITULO = {"oceania": "Oceanía y el Pacífico"}
# Encuadres a mano donde el automático no sirve (lon_min, lon_max, lat_min, lat_max); lon > 180 = cruzando el antimeridiano
VISTA = {"oceania": (110, 200, -48, 12), "europa-del-este": (20, 62, 40, 64), "norteamerica": (-130, -55, 12, 62),
         "norte-de-europa": (-25, 32, 50, 71.5), "sur-de-africa": (10, 36, -35.5, -16.5), "centroamerica": (-93, -76.5, 6.5, 19)}

paises = json.load(open(f"{NE}/10m/cultural/ne_10m_admin_0_countries.json"))["features"]
lugares = json.load(open(f"{NE}/10m/cultural/ne_10m_populated_places_simple.json"))["features"]
lagos = [f for f in json.load(open(f"{NE}/10m/physical/ne_10m_lakes.json"))["features"] if (f["properties"].get("scalerank") or 9) <= 3]

A3 = {"FRA": "fr", "NOR": "no", "KOS": "xk", "SOL": "so"}
def iso(f):
    p = f["properties"]
    for k in ("ISO_A2_EH", "ISO_A2", "WB_A2"):
        v = p.get(k)
        if v and v != "-99": return v.lower()
    return A3.get(p.get("ISO_A3") if p.get("ISO_A3") != "-99" else p.get("ADM0_A3"))

def punto_etiqueta(geom, giro, caja=None):
    """Punto interior lejos del borde en el polígono más grande (aprox. del polo de inaccesibilidad)."""
    import numpy as np
    def area(xs, ys): return abs(sum(xs[i] * ys[i - 1] - xs[i - 1] * ys[i] for i in range(len(xs)))) / 2
    mejor = max((list(a) for a in anillos_desplazados(geom, giro)), key=lambda a: area(*a))
    xs, ys = np.array(mejor[0]), np.array(mejor[1]); pth = Path(np.c_[xs, ys])
    bx0, bx1, by0, by1 = xs.min(), xs.max(), ys.min(), ys.max()
    if caja: bx0, bx1, by0, by1 = max(bx0, caja[0]), min(bx1, caja[1]), max(by0, caja[2]), min(by1, caja[3])
    gx, gy = np.meshgrid(np.linspace(bx0, bx1, 40), np.linspace(by0, by1, 40))
    pts = np.c_[gx.ravel(), gy.ravel()]; dentro = pts[pth.contains_points(pts)]
    if not len(dentro): return float(xs.mean()), float(ys.mean())
    borde = np.c_[xs, ys][:: max(1, len(xs) // 400)]
    d = ((dentro[:, None, :] - borde[None, :, :]) ** 2).sum(-1).min(1)
    x, y = dentro[d.argmax()]; return float(x), float(y)
por_iso = {}
for f in paises:
    i = iso(f)
    if i and (i not in por_iso or f["properties"].get("TYPE") == "Sovereign country"): por_iso[i] = f
def polys(geom):
    if geom["type"] == "Polygon": return [geom["coordinates"]]
    return geom["coordinates"] if geom["type"] == "MultiPolygon" else []

def anillos_desplazados(geom, giro):
    for pol in polys(geom):
        for anillo in pol:
            d = 360 if giro and sum(p[0] for p in anillo) / len(anillo) < 0 else 0  # el anillo entero, no punto a punto
            xs = [p[0] + d for p in anillo]
            yield xs, [p[1] for p in anillo]

def path_de(geom, giro):
    v, c = [], []
    for xs, ys in anillos_desplazados(geom, giro):
        if len(xs) < 3: continue
        v += list(zip(xs, ys)); c += [Path.MOVETO] + [Path.LINETO] * (len(xs) - 2) + [Path.CLOSEPOLY]
    return Path(v, c) if v else None

capitales = {}
for f in lugares:
    p = f["properties"]
    i = (p.get("iso_a2") or "-99").lower() if p.get("iso_a2") != "-99" else A3.get(p.get("adm0_a3"))
    if p.get("featurecla", "").startswith("Admin-0 capital") and i:
        if i not in capitales or "alt" not in p["featurecla"]: capitales[i] = (p["longitude"], p["latitude"])
capitales.setdefault("bo", (-68.15, -16.5))  # La Paz (sede de gobierno) / Sucre

zonas = {}
for pid, v in vec.items():
    if pid in cat: zonas.setdefault(clave(v["zona"]), {"nombres": set(), "ids": []})["ids"].append(pid); zonas[clave(v["zona"])]["nombres"].add(v["zona"])
os.makedirs(SAL, exist_ok=True)
mapa_json = {}
for k, z in sorted(zonas.items()):
    for n in z["nombres"]: mapa_json[n] = k
    if SOLO and k not in SOLO: continue
    giro = k == "oceania"
    feats = [(pid, por_iso.get(pid[3:])) for pid in z["ids"]]
    falta = [pid for pid, f in feats if f is None]
    if falta: print("sin geometría:", k, falta)
    feats = [(pid, f) for pid, f in feats if f]
    # Encuadre: polígonos cerca del punto de etiqueta de cada país (fuera territorios de ultramar)
    if VISTA.get(k):
        x0, x1, y0, y1 = VISTA[k]
    else:
        xs, ys = [], []
        for pid, f in feats:
            lx, ly = punto_etiqueta(f["geometry"], giro)
            for ax, ay in anillos_desplazados(f["geometry"], giro):
                cx, cy = sum(ax) / len(ax), sum(ay) / len(ay)
                if abs(cx - lx) < 22 and abs(cy - ly) < 18: xs += ax; ys += ay
        x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    mx, my = max(2, (x1 - x0) * 0.08), max(2, (y1 - y0) * 0.1)
    x0, x1, y0, y1 = x0 - mx, x1 + mx, y0 - my, y1 + my
    asp = 1 / math.cos(math.radians((y0 + y1) / 2))
    W = 900; H = int(W * (y1 - y0) * asp / (x1 - x0)); H = max(480, min(H, 1150))
    if H == 480 or H == 1150:  # ajusta el encuadre al alto fijado, centrado
        need = (x1 - x0) * H / W / asp; c = (y0 + y1) / 2
        if need > y1 - y0: y0, y1 = c - need / 2, c + need / 2
        else:
            needx = (y1 - y0) * asp * W / H; c = (x0 + x1) / 2; x0, x1 = c - needx / 2, c + needx / 2
    fig = plt.figure(figsize=(W / 100, H / 100), dpi=100); fig.patch.set_facecolor(MAR)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_facecolor(MAR); ax.set_xlim(x0, x1); ax.set_ylim(y0, y1); ax.set_aspect(asp); ax.axis("off")
    for f in paises:
        p = path_de(f["geometry"], giro)
        if p: ax.add_patch(PathPatch(p, facecolor=TIERRA, edgecolor=FRONTERA, lw=0.5, zorder=1))
    ids = [pid for pid, _ in feats]
    for n, (pid, f) in enumerate(feats):
        # con sus enclaves arrendados (p. ej. Baikonur), que si no quedan como un agujero
        exteriores = [Path(list(zip(a, b))) for a, b in anillos_desplazados(f["geometry"], giro)]
        def dentro(g):
            a, b = next(anillos_desplazados(g["geometry"], giro)); c = (sum(a) / len(a), sum(b) / len(b))
            return any(e.contains_point(c) for e in exteriores)
        for g in [f] + [x for x in paises if x["properties"].get("TYPE") == "Lease" and dentro(x)]:
            p = path_de(g["geometry"], giro)
            if p: ax.add_patch(PathPatch(p, facecolor=COLORES[n % len(COLORES)], edgecolor="#6d6655" if g is f else COLORES[n % len(COLORES)], lw=0.9 if g is f else 1.6, zorder=2 if g is f else 2.1))
    for f in lagos:
        p = path_de(f["geometry"], giro)
        if p: ax.add_patch(PathPatch(p, facecolor=MAR, edgecolor="none", zorder=2.5))
    escala = (x1 - x0) / W  # grados por píxel
    halo = [pe.withStroke(linewidth=3.6, foreground="white")]
    ey = escala / asp  # grados de latitud por píxel
    etiquetas = []
    for n, (pid, f) in enumerate(feats):
        it = cat[pid]
        lx, ly = punto_etiqueta(f["geometry"], giro, (x0, x1, y0, y1))
        anillos = list(anillos_desplazados(f["geometry"], giro))
        ancho_px = max((max(a) - min(a)) for a, b in anillos) / escala
        alto_px = max((max(b) - min(b)) for a, b in anillos) / ey
        if max(ancho_px, alto_px) < 14:  # país diminuto: círculo para que se vea
            ax.add_patch(plt.Circle((lx, ly), 9 * escala, fill=False, ec="#8a0f1f", lw=1.4, zorder=3))
        cap = capitales.get(pid[3:]) if it.get("capitales") else None
        if cap:
            ax.plot([cap[0] + (360 if giro and cap[0] < 0 else 0)], [cap[1]], marker="o", ms=4.5, mfc="#8a0f1f", mec="white", mew=1, zorder=4)
        nom, capn = it["nombre"], (it["capitales"][0]["nombre"] if it.get("capitales") else "")
        w = max(len(nom) * 11.2, len(capn) * 8.2) + 8
        etiquetas.append({"x": lx / escala, "y": ly / ey, "x0": lx / escala, "y0": ly / ey, "w": w, "h": 40 if capn else 24, "nom": nom, "cap": capn})
    # Separar etiquetas que se pisan (en píxeles), empujando sobre todo en vertical
    for _ in range(400):
        movido = False
        for i in range(len(etiquetas)):
            for j in range(i + 1, len(etiquetas)):
                A, B = etiquetas[i], etiquetas[j]
                dx, dy = B["x"] - A["x"], B["y"] - A["y"]
                ox, oy = (A["w"] + B["w"]) / 2 + 4 - abs(dx), (A["h"] + B["h"]) / 2 + 3 - abs(dy)
                if ox > 0 and oy > 0:
                    movido = True
                    if oy <= ox * 1.5:
                        s_ = 1 if dy > 0 or (dy == 0 and j % 2) else -1; A["y"] -= s_ * oy / 2 * 0.6; B["y"] += s_ * oy / 2 * 0.6
                    else:
                        s_ = 1 if dx >= 0 else -1; A["x"] -= s_ * ox / 2 * 0.6; B["x"] += s_ * ox / 2 * 0.6
        for E in etiquetas:  # dentro del marco
            E["x"] = min(max(E["x"], x0 / escala + E["w"] / 2 + 4), x1 / escala - E["w"] / 2 - 4)
            E["y"] = min(max(E["y"], y0 / ey + E["h"] / 2 + 14), y1 / ey - E["h"] / 2 - 4)
        if not movido: break
    for E in etiquetas:
        X, Y = E["x"] * escala, E["y"] * ey
        if math.hypot(E["x"] - E["x0"], E["y"] - E["y0"]) > 14:
            ax.plot([E["x0"] * escala, X], [E["y0"] * ey, Y], color="#6d6655", lw=0.8, zorder=4.5)
        dy = (E["h"] / 2 - 12) * ey if E["cap"] else 0
        ax.text(X, Y + dy, E["nom"], ha="center", va="center", fontsize=16, fontweight="bold", color=TEXTO, zorder=5, path_effects=halo)
        if E["cap"]:
            ax.text(X, Y - 9 * ey, E["cap"], ha="center", va="center", fontsize=12.5, style="italic", color="#8a0f1f", zorder=5, path_effects=halo)
    titulo = TITULO.get(k) or sorted(z["nombres"])[0]
    ax.text(0.015, 0.975, titulo[0].upper() + titulo[1:], transform=ax.transAxes, ha="left", va="top", fontsize=19, fontweight="bold", color=TEXTO,
            bbox=dict(boxstyle="round,pad=0.4", fc="white", ec="none", alpha=0.9), zorder=6)
    ax.text(0.99, 0.01, "Natural Earth", transform=ax.transAxes, ha="right", va="bottom", fontsize=8, color="#6b7c8c", zorder=6)
    fig.savefig(f"{SAL}/zona-{k}.png", dpi=100, facecolor=MAR); plt.close(fig)
    print("ok", k, len(feats), W, H)
json.dump(mapa_json, open(f"{SAL}/zonas.json", "w"), ensure_ascii=False, indent=1)
