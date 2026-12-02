#!/usr/bin/env python3
"""Converte uma fonte de contorno (TTF/OTF, de preferência fina) em fonte de traço único (SVG font).

Método: rasteriza cada glifo, esqueletiza (skimage), vira grafo, poda espinhos,
liga os ramos em traços contínuos pela menor curva nos cruzamentos, estende as pontas
(o esqueleto encolhe meia espessura) e simplifica. Saída no mesmo formato de fontes/*.svg.

Uso: python scripts/tracar-fonte.py FONTE.ttf SAIDA.svg "Nome" [--wght 100] [--credito "..."] [--preview prev.png]
"""
import argparse, math, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as ndi
from skimage.morphology import skeletonize
from fontTools.ttLib import TTFont

EM = 1000           # px por em na rasterização = unidades da fonte de saída
BASE, PADX = 1350, 600
NB = [(-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1)]

LATIM = (
    [chr(c) for c in range(32, 127)]
    + list("ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöùúûüýÿßªº«»‘’“”–—…€¡¿°·")
)


def crossing(p, r, c):
    h, w = p.shape
    v = [1 if 0 <= r + dr < h and 0 <= c + dc < w and p[r + dr, c + dc] else 0 for dr, dc in NB]
    return sum(1 for i in range(8) if v[i] == 0 and v[(i + 1) % 8] == 1), sum(v)


def rdp(pts, eps):
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    ab = b - a
    n = np.hypot(*ab)
    d = np.abs((ab[0] * (pts - a)[:, 1] - ab[1] * (pts - a)[:, 0])) / n if n > 1e-9 else np.hypot(*(pts - a).T)
    i = int(np.argmax(d))
    if d[i] > eps:
        return np.vstack([rdp(pts[: i + 1], eps)[:-1], rdp(pts[i:], eps)])
    return np.vstack([a, b])


def suaviza(pts, s=2.0):
    if len(pts) < 5:
        return pts
    out = pts.copy()
    fixo = pts[0].copy(), pts[-1].copy()
    closed = np.allclose(pts[0], pts[-1])
    for k in (0, 1):
        out[:, k] = ndi.gaussian_filter1d(pts[:, k], s, mode="wrap" if closed else "nearest")
    if closed:
        out[-1] = out[0]
    else:
        out[0], out[-1] = fixo
    return out


def tracar_componente(sk, dist):
    """sk: bool esqueleto de uma componente. Devolve lista de traços (arrays Nx2, x,y em px)."""
    ys, xs = np.nonzero(sk)
    pix = set(zip(ys.tolist(), xs.tolist()))
    if not pix:
        return []
    cn = {}
    for (r, c) in pix:
        cn[(r, c)] = crossing(sk, r, c)
    node_of = {}
    nodes = []  # (x,y,tipo) tipo 'p' ponta | 'j' junção
    jpix = [p for p in pix if cn[p][0] >= 3]
    if jpix:
        jm = np.zeros(sk.shape, bool)
        for r, c in jpix:
            jm[r, c] = True
        lab, n = ndi.label(jm, structure=np.ones((3, 3)))
        for i in range(1, n + 1):
            rr, cc = np.nonzero(lab == i)
            nodes.append([cc.mean(), rr.mean(), "j"])
            for r, c in zip(rr, cc):
                node_of[(r, c)] = len(nodes) - 1
    for p in pix:
        if p not in node_of and (cn[p][0] <= 1):
            nodes.append([p[1], p[0], "p"])
            node_of[p] = len(nodes) - 1

    def viz(p):
        r, c = p
        return [(r + dr, c + dc) for dr, dc in NB if (r + dr, c + dc) in pix]

    visited, edges = set(), []
    for p, ni in list(node_of.items()):
        for q in viz(p):
            if node_of.get(q) == ni or q in visited:
                continue
            if q in node_of:  # nós vizinhos distintos
                edges.append([ni, node_of[q], [tuple(nodes[ni][:2]), tuple(nodes[node_of[q]][:2])]])
                continue
            path = [tuple(nodes[ni][:2])]
            prev, cur, fim = p, q, None
            while True:
                visited.add(cur)
                path.append((cur[1], cur[0]))
                nxt = [t for t in viz(cur) if t != prev and t not in visited or (t in node_of and t != prev and node_of[t] != ni)]
                alvo = [t for t in nxt if t in node_of and not (node_of[t] == ni and len(path) < 4)]
                if alvo:
                    fim = node_of[alvo[0]]
                    path.append(tuple(nodes[fim][:2]))
                    break
                livres = [t for t in nxt if t not in visited and t not in node_of]
                if not livres:
                    fim = None
                    break
                prev, cur = cur, livres[0]
            if fim is None:  # beco sem saída: vira ponta
                nodes.append([path[-1][0], path[-1][1], "p"])
                fim = len(nodes) - 1
            edges.append([ni, fim, path])
    # laços puros (sem nós)
    for p in pix:
        if p in visited or p in node_of:
            continue
        path, prev, cur = [(p[1], p[0])], None, p
        visited.add(p)
        while True:
            nx = [t for t in viz(cur) if t not in visited]
            if not nx:
                break
            prev, cur = cur, nx[0]
            visited.add(cur)
            path.append((cur[1], cur[0]))
        path.append(path[0])
        if len(path) > 3:
            edges.append([-1, -1, path])

    w = 2 * float(np.median(dist[sk])) if sk.any() else 10
    thr = 1.2 * w + 6

    def comprimento(pt):
        a = np.array(pt, float)
        return float(np.hypot(*np.diff(a, axis=0).T).sum()) if len(a) > 1 else 0.0

    for _ in range(3):
        grau = {}
        for a, b, _p in edges:
            for n in (a, b):
                if n >= 0:
                    grau[n] = grau.get(n, 0) + 1
        mudou = False
        novo = []
        for e in edges:
            a, b, pt = e
            tp = [nodes[n][2] if n >= 0 else None for n in (a, b)]
            curto = comprimento(pt) < thr
            esp = ("p" in tp) and ("j" in tp)
            jn = a if tp[0] == "j" else b
            if curto and esp and grau.get(jn, 0) >= 3:
                grau[jn] -= 1
                mudou = True
                continue
            novo.append(e)
        edges = novo
        if not mudou:
            break

    # ligação por menor curva
    ends = {}  # nó -> [(idx_aresta, lado)]
    for i, (a, b, _pt) in enumerate(edges):
        for lado, n in ((0, a), (1, b)):
            if n >= 0:
                ends.setdefault(n, []).append((i, lado))

    def dire(i, lado):
        pt = np.array(edges[i][2], float)
        if lado == 1:
            pt = pt[::-1]
        k = min(len(pt) - 1, 14)
        v = pt[k] - pt[0]
        n = np.hypot(*v)
        return v / n if n > 1e-9 else v

    link = {}
    for n, lst in ends.items():
        if nodes[n][2] != "j" and len(lst) < 2:
            continue
        pares = []
        for x in range(len(lst)):
            for y in range(x + 1, len(lst)):
                if lst[x][0] == lst[y][0] and len(lst) > 2:
                    continue
                cosv = float(np.dot(dire(*lst[x]), dire(*lst[y])))
                pares.append((cosv, lst[x], lst[y]))
        pares.sort(key=lambda t: t[0])
        usado = set()
        for cosv, x, y in pares:
            lim = 1.0 if len(lst) == 2 else -0.45  # deg 2 sempre liga; cruzamentos só se quase retos
            if cosv <= lim and x not in usado and y not in usado:
                link[x], link[y] = y, x
                usado |= {x, y}

    usadas, tracos = set(), []

    def percorre(i, lado0):
        """segue a cadeia a partir da aresta i entrando pelo lado0; devolve (pontos, tipos das pontas)."""
        pts = []
        cur, lado = i, lado0
        seq = []
        while cur not in usadas:
            usadas.add(cur)
            pt = list(edges[cur][2])
            if lado == 1:
                pt = pt[::-1]
            pts.extend(pt if not pts else pt[1:])
            seq.append(cur)
            sai = (cur, 1 - lado)
            if sai in link:
                cur, lado = link[sai]
            else:
                break
        return pts, seq

    for i, (a, b, pt) in enumerate(edges):
        if i in usadas:
            continue
        # recua até o início da cadeia
        cur, lado = i, 0
        guard = 0
        while (cur, lado) in link and guard < 200:
            nxt = link[(cur, lado)]
            if nxt[0] == i:
                break
            cur, lado = nxt[0], 1 - nxt[1]
            guard += 1
        pts, seq = percorre(cur, lado)
        a0 = edges[seq[0]]
        pa = a0[0] if lado == 0 else a0[1]
        ult = edges[seq[-1]]
        ultlado = None
        tracos.append((np.array(pts, float), pa, ult))
    resultado = []
    for pts, pa, ult in tracos:
        if len(pts) < 2:
            continue
        resultado.append(pts)
    return resultado, w


def estende(pts, dist_img, w, closed):
    if closed or len(pts) < 3:
        return pts
    out = pts
    for fim in (0, 1):
        p = out if fim == 1 else out[::-1]
        k = min(len(p) - 1, 10)
        v = p[-1] - p[-1 - k]
        n = np.hypot(*v)
        if n < 1e-6:
            continue
        v /= n
        ext = w * 0.5 * 0.9
        novo = p[-1] + v * ext
        p = np.vstack([p, novo])
        out = p if fim == 1 else p[::-1]
    return out


def glifo(font, ch, wght_ok):
    W = int(font.getlength(ch)) + 2 * PADX
    img = Image.new("L", (max(W, 10), 2000), 0)
    ImageDraw.Draw(img).text((PADX, BASE), ch, font=font, fill=255, anchor="ls")
    a = np.array(img) > 127
    return a, font.getlength(ch)


def processa_glifo(a):
    if not a.any():
        return []
    lab, n = ndi.label(a, structure=np.ones((3, 3)))
    todos = []
    for i in range(1, n + 1):
        m = lab == i
        area = int(m.sum())
        rr, cc = np.nonzero(m)
        r0, r1, c0, c1 = max(rr.min() - 2, 0), rr.max() + 3, max(cc.min() - 2, 0), cc.max() + 3
        sub = m[r0:r1, c0:c1]
        dist = ndi.distance_transform_edt(sub)
        sk = skeletonize(sub)
        w = 2 * float(np.median(dist[sk])) if sk.any() else 6
        ext = max(rr.max() - rr.min(), cc.max() - cc.min())
        if ext < 2.8 * max(w, 4) or sk.sum() < 6:
            # pingo / acento curto: um traço mínimo pelo eixo maior
            pts = np.column_stack([cc, rr]).astype(float)
            ctr = pts.mean(0)
            u, s, vt = np.linalg.svd(pts - ctr, full_matrices=False)
            d = vt[0]
            proj = (pts - ctr) @ d
            meio = max((proj.max() - proj.min()) - w, 6.0) / 2
            todos.append((np.array([ctr - d * meio, ctr + d * meio]), True))
            continue
        res = tracar_componente(sk, dist)
        if not res:
            continue
        tr, w = res
        for pts in tr:
            pts = pts + np.array([c0 + 0.5, r0 + 0.5])
            closed = np.allclose(pts[0], pts[-1], atol=1.5)
            pts = suaviza(pts, 2.0)
            if not closed:
                pts = estende(pts, None, w, closed)
            todos.append((pts, False))
    return todos


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("fonte")
    ap.add_argument("saida")
    ap.add_argument("nome")
    ap.add_argument("--wght", type=float)
    ap.add_argument("--credito", default="")
    ap.add_argument("--preview")
    ap.add_argument("--eps", type=float, default=2.0)
    ar = ap.parse_args()

    tt = TTFont(ar.fonte)
    cmap = tt.getBestCmap()
    nm = tt["name"]
    copy = (nm.getDebugName(0) or "").replace("\n", " ")
    font = ImageFont.truetype(ar.fonte, EM)
    if ar.wght is not None:
        try:
            font.set_variation_by_axes([ar.wght])
        except Exception as e:  # fonte estática
            print("sem eixo wght:", e, file=sys.stderr)
    glifos, prev = {}, []
    for ch in LATIM:
        if ord(ch) not in cmap and ch != " ":
            continue
        a, adv = glifo(font, ch, True)
        if ch == " ":
            glifos[ch] = (adv, [])
            continue
        trs = processa_glifo(a)
        saida = []
        for pts, _dot in trs:
            p = np.column_stack([pts[:, 0] - PADX, BASE - pts[:, 1]])
            p = rdp(p, ar.eps)
            if len(p) >= 2:
                saida.append(p)
        glifos[ch] = (adv, saida)
    xs = glifos.get("x", (0, []))[1]
    xh = round(max((p[:, 1].max() for p in xs), default=500))
    caps = glifos.get("H", (0, []))[1]
    ch_ = round(max((p[:, 1].max() for p in caps), default=700))

    def esc(c):
        return "&#x%x;" % ord(c)

    out = [
        '<?xml version="1.0" encoding="UTF-8" ?>',
        '<svg xmlns="http://www.w3.org/2000/svg" version="1.1">',
        "<metadata>",
        f"Font name: {ar.nome}",
        "Fonte de traço único gerada por scripts/tracar-fonte.py (esqueletização do contorno).",
        f"Derivada de: {ar.credito or copy}",
        f"Direitos originais: {copy}",
        "Licença: SIL Open Font License 1.1 (https://openfontlicense.org) — ver fontes/OFL.txt.",
        "Obra derivada modificada: o nome original da fonte não é usado como nome desta.",
        "</metadata>",
        "<defs>",
        f'<font id="{ar.nome.replace(" ", "")}" horiz-adv-x="{round(glifos["n"][0]) if "n" in glifos else 500}">',
        f'<font-face font-family="{ar.nome}" units-per-em="{EM}" ascent="800" descent="-200" cap-height="{ch_}" x-height="{xh}"/>',
        f'<missing-glyph horiz-adv-x="{round(glifos["n"][0]) if "n" in glifos else 500}"/>',
    ]
    for ch, (adv, trs) in glifos.items():
        d = " ".join(
            "M " + " L ".join(f"{x:.0f} {y:.0f}" for x, y in p) for p in trs
        )
        d_attr = f' d="{d}"' if d else ""
        out.append(f'<glyph unicode="{esc(ch)}" horiz-adv-x="{round(adv)}"{d_attr}/>')
    out += ["</font>", "</defs>", "</svg>"]
    open(ar.saida, "w", encoding="utf-8").write("\n".join(out) + "\n")

    if ar.preview:
        texto = ["Aquela raposa ágil saltou sobre o cão", "Coração, Ações & Mãos: ÁÉÍÓÚ ãõ çÇ 0123"]
        S = 0.09
        img = Image.new("RGB", (1500, 280), "white")
        dr = ImageDraw.Draw(img)
        y0 = 90
        for lin in texto:
            x0 = 20
            for ch in lin:
                if ch not in glifos:
                    continue
                adv, trs = glifos[ch]
                for p in trs:
                    pts = [(x0 + x * S, y0 - y * S) for x, y in p]
                    dr.line(pts, fill="black", width=2)
                x0 += adv * S
            y0 += 100
        img.save(ar.preview)
    print(f"{ar.nome}: {len(glifos)} glifos, x={xh}, cap={ch_}")


if __name__ == "__main__":
    main()
