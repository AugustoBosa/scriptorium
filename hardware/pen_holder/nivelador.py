"""Nivelador da mesa da Mega S: encaixa na morsa no lugar do porta-caneta (mesmos pinos e ímãs). 2026-12-01.

Uma vareta de ponta esférica corre na mesa, apertada por elástico. O topo dela empurra uma alavanca 10:1 com
ponteiro sobre uma escala em arco: 1 traço = 0,1 mm na mesa; traço longo a cada 5 = 0,5 mm = 1 volta do parafuso.

  python nivelador.py                       -> peças (saida/nivelador/), mesa .3mf e nivelar.gcode
  python nivelador.py ler C FE FD TD TE [FE2] -> voltas de cada parafuso (leituras em traços; abaixo do zero = +)
  python nivelador.py --teste               -> só o auto-teste do cálculo

Peças: adaptador (placa da morsa + mostrador + guia), alavanca, vareta, trava (anel no topo da vareta), eixo (pivô).
Montagem: vareta por cima na guia, trava no topo; alavanca no eixo com o nariz sobre a trava; elástico entre o pino
da alavanca e o do mostrador (2 ou 3 voltas, até a ponta apertar a mesa sem o ponteiro pular).
Mesmos eixos do pen_holder.py: X largura, -Y frente, Z para cima, origem no eixo da caneta, z = 0 na base da placa.
"""
import math
import sys

_argv, sys.argv = sys.argv, sys.argv[:1]          # pen_holder lê a variante em argv[1]
import pen_holder as ph
sys.argv = _argv
from pen_holder import (BICO_Y, CABECA_W, IMAS, IMA_D, IMA_H, FOLGA_IMA_D, FOLGA_IMA_H, TRILHO_D, FOLGA_TRILHO,
                        Y_PLACA, Y_COSTAS, Y_CAB, Z_BICO, PAREDE, caixa, cil_y, cil_z, prisma)
from build123d import Compound, Plane, Pos, Rot, Sphere, export_stl

# ---------- alavanca e vareta ----------
RAZAO = 10
A = 4.5                          # braço curto: pivô até o nariz (em X)
R = A * RAZAO                    # braço longo: pivô até a ponta do ponteiro
XROD = -23                       # vareta à esquerda do eixo da caneta: o mostrador cabe na largura do cabeçote
XP = XROD + A                    # pivô
CURSO_V = 2.6                    # a vareta anda ±2,6 (bola bate embaixo da guia / trava bate em cima)
ESCALA = 2.0                     # escala: ±2 mm = ±4 voltas
GUIA_H = 25                      # guia da vareta (mesmo comprimento do bloco: a ponta anda ~±0,1)
FURO_V = TRILHO_D + FOLGA_TRILHO # Ø4,15 (teste 2026-11-29)
BOLA_D = 6
Z_BOLA = -CURSO_V - math.sqrt((BOLA_D / 2) ** 2 - (FURO_V / 2) ** 2)  # centro da bola: ela entala no furo (z = 0) com a vareta +2,6
Z_PONTA_V = Z_BOLA - BOLA_D / 2  # ponta da vareta, no meio do curso
TRAVA_D, TRAVA_H = 6, 3          # anel no topo: segura a vareta e é onde o nariz apoia
FOLGA_TRAVA = 0.0                # CALIBRAR: anel justo na vareta (furo impresso sai menor)
ZTOP = GUIA_H + CURSO_V + TRAVA_H  # topo da trava no meio do curso
NARIZ_R = 2                      # nariz: pino para a frente na altura do pivô, apoiado na trava (fora do plano do cubo)
ZP = ZTOP + NARIZ_R              # com o nariz na altura do pivô, vareta = A·sen(t) e ponteiro = R·sen(t): 10:1 exato
EIXO_D, FOLGA_EIXO, FOLGA_EIXO_FIXO = 3, 0.3, 0.0  # CALIBRAR: alavanca gira solta; o eixo entra justo no adaptador
CUBO_D = 8
BARRA = 4                        # altura da barra da alavanca
# ---------- planos em Y ----------
MOSTRADOR_T = 3
Y_MOSTRADOR = Y_PLACA - MOSTRADOR_T          # face da frente do mostrador (escala)
YLB = Y_MOSTRADOR - 0.4                       # costas da alavanca
ALAV_T = 3
YLF = YLB - ALAV_T                            # frente da alavanca
YR = YLF - 0.4 - TRAVA_D / 2                  # vareta na frente da alavanca: a trava não bate no cubo
PINO_EL, PINO_EL_L = 3, 4                     # pinos do elástico (Ø, comprimento até a cabeça)
X_EL = XP + 14                                # pino do elástico na alavanca (x, zp)
# ---------- escala ----------
TRACO_W, TRACO_P = 0.5, 0.5                   # largura e fundo dos traços
TRACO_R = (R + 0.6, R + 3, R + 4.5, R + 6)    # início; fim do curto, do longo (1 volta) e do zero
XD0, XD1 = XROD - 5, XP + R + 7               # mostrador em X
ZD1 = ZP + R * math.sin(math.radians(36)) + 4 # topo do mostrador (ponteiro no fim do curso)
ELASTICO_L, VOLTAS_EL = 85, 2                 # usuário: elástico de dinheiro de 8,5 cm (achatado), dobrado em 2 voltas
PINOS_EL = [(XD0 + 3, ZD1 - 3), (X_EL + 18.5, ZD1 - 3)]  # 2 pinos no alto do mostrador: o elástico faz um V até a alavanca
                                              # (2 pinos só cabem 22 mm acima da alavanca; o elástico pede ~50)
# ---------- mesa da Mega S (MEDIR) ----------
VOLTA = 0.5                      # 1 volta do parafuso = 0,5 mm (usuário)
MESA = 210                       # curso X/Y do bico
MARGEM = 15                      # distância dos pontos medidos até a borda
PARAFUSOS_MESA = {"FE": (0, 0), "FD": (210, 0), "TD": (210, 210), "TE": (0, 210)}  # MEDIR: parafusos em coordenadas da mesa
GIRO_BAIXA, GIRO_SOBE = "horário", "anti-horário"  # MEDIR (olhando a roda por baixo): qual sentido baixa a mesa
Z_SEGURO = 30
Z_APROX = 3                      # a descida final (de Z_NIV + 3 até Z_NIV) é lenta: dá tempo de parar se o ponteiro bater embaixo
DX, DY = XROD, YR - (Y_CAB + BICO_Y)          # vareta em relação ao bico (DY usa BICO_Y, MEDIR)
Z_NIV = Z_BICO - Z_PONTA_V                     # Z do bico com a vareta no meio do curso (mesa perfeita)
AQUI = ph.AQUI
SAIDA = AQUI / "saida" / "nivelador"


def esticado(t):
    """Elástico no V (pino da alavanca + 2 pinos do mostrador), alavanca girada t: comprimento ÷ comprimento solto."""
    pts = [(XP + (X_EL - XP) * math.cos(t), ZP + (X_EL - XP) * math.sin(t)), *PINOS_EL]
    volta = sum(math.dist(pts[i], pts[i - 1]) for i in range(3))
    return volta / (2 * ELASTICO_L / VOLTAS_EL)


def d_de(t):
    """Quanto a vareta sobe (mm) com a alavanca girada t rad (anti-horário visto de frente)."""
    return -A * math.sin(t)


def t_de(d):
    """Inverso de d_de por bisseção (d_de é decrescente em ±0,9 rad)."""
    a, b = -0.9, 0.9
    for _ in range(60):
        m = (a + b) / 2
        a, b = (m, b) if d_de(m) > d else (a, m)
    return (a + b) / 2


def girar(s, t):
    """Alavanca girada t rad em volta do pivô."""
    return Pos(XP, 0, ZP) * Rot(0, -math.degrees(t), 0) * Pos(-XP, 0, -ZP) * s


def pino_el(x, z, y1):
    """Pino do elástico para a frente, de y1 até YLF - PINO_EL_L, com cabeça de 1 mm."""
    y0 = YLF - PINO_EL_L
    return cil_y(x, z, y0, y1, PINO_EL) + cil_y(x, z, y0 - 1, y0 + 0.01, PINO_EL + 2)


def traco(k):
    t = t_de(k * 0.1)
    r1 = TRACO_R[3 if k == 0 else 2 if k % 5 == 0 else 1]
    c, s, w = math.cos(t), math.sin(t), TRACO_W / 2
    pts = [(XP + r * c - u * s, ZP + r * s + u * c) for r, u in ((TRACO_R[0], -w), (r1, -w), (r1, w), (TRACO_R[0], w))]
    return prisma(Plane.XZ, pts, Y_MOSTRADOR - 0.01, Y_MOSTRADOR + TRACO_P)


def adaptador():
    p = ph.placa_traseira()
    p += caixa(XD0, Y_MOSTRADOR, 0, XD1, Y_PLACA + 0.01, ZD1)                       # mostrador
    p += cil_y(XP, ZP, Y_MOSTRADOR, Y_COSTAS - 0.5, CUBO_D)                          # mancal do eixo atrás do mostrador
    p += caixa(XROD - FURO_V / 2 - PAREDE - 0.5, YR - FURO_V / 2 - PAREDE - 0.5, 0,
               XROD + FURO_V / 2 + PAREDE + 0.5, Y_MOSTRADOR + 0.01, GUIA_H)          # guia da vareta
    for x, z in PINOS_EL:
        p += pino_el(x, z, Y_MOSTRADOR + 0.01)
    p -= cil_z(XROD, YR, -1, GUIA_H + 1, FURO_V)
    p -= cil_y(XP, ZP, Y_MOSTRADOR - 1, Y_COSTAS - 1.5, EIXO_D + FOLGA_EIXO_FIXO)
    for x, z in IMAS:                                                                # o mancal não tampa as cavas
        p -= cil_y(x, z, Y_COSTAS - IMA_H - FOLGA_IMA_H, Y_COSTAS + 1, IMA_D + FOLGA_IMA_D)
    for k in range(-round(ESCALA * 10), round(ESCALA * 10) + 1):
        p -= traco(k)
    return p


def alavanca():
    p = cil_y(XP, ZP, YLF, YLB, CUBO_D)
    p += caixa(XP, YLF, ZP - BARRA / 2, XP + R - 6, YLB, ZP + BARRA / 2)
    p += prisma(Plane.XZ, [(XP + R - 6.01, ZP - BARRA / 2), (XP + R, ZP), (XP + R - 6.01, ZP + BARRA / 2)], YLF, YLB)  # agulha
    p += caixa(XROD, YLF, ZP - NARIZ_R, XP, YLB, ZP + NARIZ_R)                        # braço do nariz
    p += cil_y(XROD, ZP, YR - TRAVA_D / 2 - 0.5, YLB, 2 * NARIZ_R)                   # nariz
    p += pino_el(X_EL, ZP, YLF + 0.01)
    return p - cil_y(XP, ZP, YLF - 1, YLB + 1, EIXO_D + FOLGA_EIXO)


def vareta():
    return cil_z(XROD, YR, Z_BOLA, ZTOP, TRILHO_D) + Pos(XROD, YR, Z_BOLA) * Sphere(BOLA_D / 2)


def trava():
    return cil_z(XROD, YR, ZTOP - TRAVA_H, ZTOP, TRAVA_D) - cil_z(XROD, YR, ZTOP - TRAVA_H - 1, ZTOP + 1, TRILHO_D + FOLGA_TRAVA)


def eixo():
    y1 = Y_COSTAS - 2                                                                # 0,5 antes do fundo do furo
    return cil_y(XP, ZP, YLF - 0.3, y1, EIXO_D) + cil_y(XP, ZP, YLF - 1.8, YLF - 0.29, 2 * (A - NARIZ_R - 0.3))  # cabeça livra o nariz


# ---------- G-code e cálculo ----------
def pontos():
    """Pontos medidos (coordenadas da mesa sob a vareta), limitados ao que o bico alcança."""
    x0, x1 = max(MARGEM, DX), min(MESA - MARGEM, MESA + DX)
    y0, y1 = max(MARGEM, DY), min(MESA - MARGEM, MESA + DY)
    return {"C": ((x0 + x1) / 2, (y0 + y1) / 2), "FE": (x0, y0), "FD": (x1, y0), "TD": (x1, y1), "TE": (x0, y1)}


NOMES = {"C": "centro", "FE": "frente esq", "FD": "frente dir", "TD": "tras dir", "TE": "tras esq", "FE2": "frente esq de novo"}


def gcode():
    p = pontos()
    bico = lambda k: (p[k][0] - DX, p[k][1] - DY)
    for k in p:
        assert all(0 <= v <= MESA for v in bico(k)), f"ponto {k} fora do curso do bico"
    g = ["; nivelar.gcode: nivelador da mesa (pen_holder/nivelador.py) para a Anycubic i3 Mega S. Sem aquecer nada.",
         "; 1. Comece SEM o nivelador: a maquina faz home e para no centro, 30 mm acima da mesa.",
         "; 2. Encaixe o nivelador e o elastico; continue.",
         f"; 3. A mesa sobe devagar nos ultimos {Z_APROX} mm. Se o ponteiro bater no fim de baixo da escala, PARE a impressao",
         ";    (a medida do bico ainda e provisoria) e me passe quanto faltou.",
         "; 4. Em cada parada (M0), anote os tracos do ponteiro: abaixo do zero = +. Continue no display.",
         "; 5. No fim: python nivelador.py ler C FE FD TD TE FE2",
         f"; vareta a dx={DX:.1f} dy={DY:.1f} do bico; Z de leitura {Z_NIV:.2f}", "G21", "G90", "M412 S0",
         "G28", f"G0 Z{Z_SEGURO} F500", "G0 X105 Y105 F6000", "M0 Encaixe o nivelador"]
    c = bico("C")
    g += [f"G0 X{c[0]:.1f} Y{c[1]:.1f} F6000", f"G1 Z{Z_NIV + Z_APROX:.2f} F300", "M0 Vai descer devagar: olhe o ponteiro",
          f"G1 Z{Z_NIV:.2f} F30"]                                   # 0,5 mm/s
    for k in ("C", "FE", "FD", "TD", "TE", "FE2"):                 # perímetro, voltando ao primeiro canto
        x, y = bico(k[:2])
        g += [f"G1 X{x:.1f} Y{y:.1f} F1200", "G4 S1", f"M0 Leia {NOMES[k]}"]
    g += [f"G0 Z{Z_SEGURO} F500", "M0 Retire o nivelador", "G0 X0 Y200 F6000", "M84", ""]
    return "\n".join(g)


def alturas_parafusos(leituras):
    """leituras: dict C, FE, FD, TD, TE em traços (0,1 mm; abaixo do zero = mesa mais alta).
    Bilinear nos 4 cantos medidos, extrapolada até os parafusos. Devolve ({parafuso: mm}, centro medido - previsto)."""
    p = pontos()
    (x0, y0), (x1, y1) = p["FE"], p["TD"]
    h = {k: leituras[k] * 0.1 for k in ("FE", "FD", "TD", "TE", "C")}

    def bil(x, y):
        u, v = (x - x0) / (x1 - x0), (y - y0) / (y1 - y0)
        return h["FE"] * (1 - u) * (1 - v) + h["FD"] * u * (1 - v) + h["TD"] * u * v + h["TE"] * (1 - u) * v
    return {k: bil(*xy) for k, xy in PARAFUSOS_MESA.items()}, h["C"] - bil(*p["C"])


def voltas(leituras, ref="FE"):
    """Voltas (arredondadas a 1/8) para cada parafuso ficar na altura do de referência; + = baixar a mesa."""
    hs, curva = alturas_parafusos(leituras)
    return {k: round((v - hs[ref]) / VOLTA * 8) / 8 for k, v in hs.items()}, curva


def teste():
    """Mesa sintética inclinada e torcida: as alturas extrapoladas batem com a mesa nos parafusos."""
    f = lambda x, y: 0.3 + 0.002 * x - 0.004 * y + 1e-5 * x * y
    lei = {k: f(*xy) / 0.1 for k, xy in pontos().items()}
    hs, curva = alturas_parafusos(lei)
    for k, (x, y) in PARAFUSOS_MESA.items():
        assert abs(hs[k] - f(x, y)) < 1e-9, k
    assert abs(curva) < 1e-9
    v, _ = voltas(lei)
    assert v["FE"] == 0 and v["FD"] == round((f(210, 0) - f(0, 0)) / VOLTA * 8) / 8
    assert abs(d_de(t_de(1.3)) - 1.3) < 1e-9 and abs(R * math.sin(t_de(0.01)) / 0.01 + RAZAO) < 0.1, "razão da alavanca"
    print("auto-teste ok")


def ler(args):
    chaves = ["C", "FE", "FD", "TD", "TE", "FE2"]
    assert len(args) in (5, 6), "uso: nivelador.py ler C FE FD TD TE [FE2]  (traços; abaixo do zero = +)"
    lei = dict(zip(chaves, map(float, args)))
    if "FE2" in lei and abs(lei["FE2"] - lei["FE"]) > 1:
        print(f"AVISO: frente esq mudou {abs(lei['FE2'] - lei['FE']):.0f} traços na volta: folga ou vareta presa; repita")
    v, curva = voltas(lei)
    print(f"{'parafuso':10s} {'voltas':>7s}  sentido")
    for k, n in v.items():
        sent = "—" if n == 0 else f"{GIRO_BAIXA} (baixa a mesa)" if n > 0 else f"{GIRO_SOBE} (sobe a mesa)"
        print(f"{NOMES[k]:10s} {abs(n):7.3f}  {sent}")
    print(f"centro: {curva / 0.1:+.1f} traços em relação ao plano dos cantos (+ = barriga para cima)")


def gerar():
    import pen_holder as ph_
    SAIDA.mkdir(parents=True, exist_ok=True)
    pecas = {"adaptador": adaptador(), "alavanca": alavanca(), "vareta": vareta(), "trava": trava(), "eixo": eixo()}
    for nome, s in pecas.items():
        assert s.is_valid and s.volume > 0, nome
    # montagem no curso todo: nada se invade (encostar pode); o nariz segue a trava
    ad, eix = pecas["adaptador"], pecas["eixo"]
    for d in (-CURSO_V + 0.05, -ESCALA, 0, ESCALA, CURSO_V - 0.05):
        t = t_de(d)
        lv, vt = girar(pecas["alavanca"], t), Pos(0, 0, d) * Compound([pecas["vareta"], pecas["trava"]])
        for a, b, nome in ((lv, ad, "alavanca x adaptador"), (vt, ad, "vareta x adaptador"), (lv, eix, "alavanca x eixo"),
                           (vt, lv, "vareta x alavanca")):
            v = (a & b).volume
            assert v < 0.05, f"{nome} se invadem com a vareta em {d:+.2f} ({v:.3f} mm3)"
    assert (Pos(0, 0, CURSO_V + 0.1) * pecas["vareta"] & ad).volume > 0, "bola não para embaixo da guia"
    assert (Pos(0, 0, -CURSO_V - 0.1) * pecas["trava"] & ad).volume > 0, "trava não para em cima da guia"
    assert abs(R * math.sin(t_de(0.01)) / 0.01 + RAZAO) < 0.1, "razão da alavanca"
    est = [esticado(t_de(d)) for d in (-CURSO_V, 0, CURSO_V)]
    assert 1.05 <= min(est) and max(est) <= 1.5, f"elástico frouxo ou esticado demais no curso: {est}"
    print(f"elástico {ELASTICO_L / 10:.1f} cm em {VOLTAS_EL} voltas: estica {(est[0] - 1) * 100:.0f}% (vareta embaixo), "
          f"{(est[1] - 1) * 100:.0f}% (meio), {(est[2] - 1) * 100:.0f}% (vareta em cima)")
    assert XD1 <= CABECA_W / 2 + ph.FOLGA_X_FIM - 2 and XD0 >= -CABECA_W / 2, "mostrador passa da lateral do cabeçote"
    cabeca = [ph.morsa(), ph.mandibula(), ph.garra(1), ph.garra(-1)]
    todo = Compound([ad, pecas["alavanca"], pecas["vareta"], pecas["trava"], eix])
    for c in cabeca:
        assert (todo & c).volume < 0.01, "nivelador bate na morsa"
    imp_caixa, _, imp_carro, imp_port = ph.impressora()
    for corpo in (imp_caixa, imp_carro):
        assert (todo & corpo).volume < 0.05, "nivelador bate no cabeçote"
    for x in (-ph.CURSO_X / 2, ph.CURSO_X / 2):
        assert (Pos(x, 0, 0) * Compound([todo, *cabeca]) & imp_port).volume < 0.01, f"bate no pórtico em x={x:+.0f}"
    import json
    (SAIDA / "visor").mkdir(exist_ok=True)                       # malhas leves para a aba Nivelador do visor (antes das finas:
    for nome, s in pecas.items():                                # o OCC guarda a malha)
        export_stl(s, str(SAIDA / "visor" / f"{nome}.stl"), tolerance=0.15, angular_tolerance=0.5)
    (SAIDA / "visor" / "niv.json").write_text(json.dumps(dict(
        pecas=list(pecas), A=A, R=R, XP=XP, ZP=ZP, XROD=XROD, YR=YR, YLF=YLF, YEL=YLF - PINO_EL_L / 2 - 0.5, X_EL=X_EL, PINOS_EL=PINOS_EL, ELASTICO=f"{ELASTICO_L / 10:.1f}".replace('.', ','), VOLTAS_EL=VOLTAS_EL,
        CURSO=CURSO_V, ESCALA=ESCALA, Z_PONTA=Z_PONTA_V, PONTOS=pontos(), PARAFUSOS=PARAFUSOS_MESA, VOLTA=VOLTA, MESA=MESA,
        GIRO_BAIXA=GIRO_BAIXA, GIRO_SOBE=GIRO_SOBE, DX=DX, DY=DY, Z_NIV=Z_NIV)), encoding="utf8")
    for nome, s in pecas.items():
        export_stl(s, str(SAIDA / f"{nome}.stl"), tolerance=0.05, angular_tolerance=0.3)
        bb = s.bounding_box()
        print(f"{nome:10s} {bb.size.X:5.1f} x {bb.size.Y:5.1f} x {bb.size.Z:5.1f} mm  {s.volume / 1000:4.1f} cm3")
    export_stl(Compound([*cabeca, todo]), str(SAIDA / "montado.stl"), tolerance=0.2, angular_tolerance=0.5)
    ph_.SAIDA, ph_.MESAS = SAIDA, {"nivelador": [("adaptador", 1), ("alavanca", 1), ("vareta", 1), ("trava", 1), ("eixo", 1)]}
    ph_.DEITAR |= {"alavanca": Rot(-90, 0, 0), "vareta": Rot(180, 0, 0), "eixo": Rot(90, 0, 0)}  # alavanca deitada nas costas,
    ph_.mesas(pecas)                                                                            # vareta com a bola em cima, eixo de cabeça
    (SAIDA / "nivelar.gcode").write_text(gcode(), encoding="utf8")
    p = pontos()
    print(f"vareta a dx={DX:.1f} dy={DY:.1f} mm do bico (BICO_Y = {BICO_Y} MEDIR); Z de leitura {Z_NIV:.1f}")
    print(f"pontos medidos: X {p['FE'][0]:.0f}..{p['FD'][0]:.0f}, Y {p['FE'][1]:.0f}..{p['TE'][1]:.0f} "
          f"(o bico não leva a vareta mais para trás: os parafusos de trás são extrapolados)")
    print(f"ok: {SAIDA} (rode pen_holder.py para atualizar a aba Nivelador do visor)")


if __name__ == "__main__":
    teste()
    if sys.argv[1:2] == ["ler"]:
        ler(sys.argv[2:])
    elif sys.argv[1:2] != ["--teste"]:
        gerar()
