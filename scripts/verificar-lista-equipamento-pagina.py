"""Verificação, na página a sério, do modo «Equipamento» do relatório (v4.73):
só a lista do que levar, em todas as abas e no relatório do Projeto.

    python scripts/verificar-lista-equipamento-pagina.py [URL]

Precisa de `pip install playwright` e do Microsoft Edge (canal msedge). Abre o
index.html por file:// (com --allow-file-access-from-files). Dados inventados
aqui, num contexto novo, sem nada guardado.

O que confirma:
  1. O botão «Equipamento» existe ao lado de Completo/Simplificado.
  2. Ecrã LED: modelo escolhido x tiles x ecrãs iguais, certo à mão.
  3. Uma aba sem equipamento (Distância de Visualização) diz isso, não fica vazia.
  4. TVs: modelo x quantidade. Projeção: projetor.
  5. Projeto: junta o ecrã LED do projeto com as TVs marcadas («Adicionar ao projeto»)
     e NÃO repete o mesmo aparelho.
  6. CSV: Categoria, Quantidade, Equipamento, Nota.
  7. Voltar a «Completo» devolve o relatório de sempre (sem a lista).
  8. O modo Equipamento não fica gravado de um dia para o outro.
  9. Sem erros na consola.
"""
import re
import sys
import pathlib
from playwright.sync_api import sync_playwright

RAIZ = pathlib.Path(__file__).resolve().parent.parent
URL = sys.argv[1] if len(sys.argv) > 1 else (RAIZ / "index.html").as_uri()
falhas = []


def confirmar(cond, msg):
    print(("  ok   " if cond else "  FALHA ") + msg)
    if not cond:
        falhas.append(msg)


def abrir(p):
    b = p.chromium.launch(channel="msedge", headless=True, args=["--allow-file-access-from-files"])
    ctx = b.new_context(service_workers="block", viewport={"width": 1100, "height": 900}, accept_downloads=True)
    pg = ctx.new_page()
    pg.erros = []
    pg.on("console", lambda m: pg.erros.append(m.text[:200]) if m.type == "error" and "/uso" not in m.text and "ERR_FAILED" not in m.text and "CORS" not in m.text else None)
    pg.on("pageerror", lambda e: pg.erros.append("PAGEERROR " + str(e)))
    pg.goto(URL)
    pg.wait_for_timeout(1200)
    pg.get_by_text("Abrir a calculadora completa").first.click()
    pg.wait_for_timeout(300)
    return b, pg


def aba(pg, modo):
    pg.click('button.tab[data-mode="%s"]' % modo)
    pg.evaluate("document.querySelectorAll('.panel details').forEach(d=>d.open=true)")


def escolher(pg, sel_id, n):
    """Escolhe a opção n (a partir de 1, saltando «Personalizado») e devolve o texto dela."""
    return pg.evaluate(
        """([id, n]) => { const s = document.getElementById(id);
            const ops = Array.from(s.options).filter(o => o.value !== 'custom' && o.value !== '');
            const o = ops[n - 1]; s.value = o.value; s.dispatchEvent(new Event('change', {bubbles:true}));
            return o.textContent; }""", [sel_id, n])


def texto_equip(pg, pre_id):
    return pg.evaluate("(id) => document.getElementById(id).parentNode.querySelector('pre.sumbox-equip').textContent", pre_id)


def modo(pg, qual):
    pg.evaluate("(m) => document.querySelector('.rel-modo-btn[data-modo=' + m + ']').click()", qual)
    pg.wait_for_timeout(150)


with sync_playwright() as p:
    b, pg = abrir(p)

    # 1. o botão existe
    confirmar(pg.evaluate("document.querySelectorAll('.rel-modo-btn[data-modo=equip]').length") > 5, "o botão «Equipamento» existe em cada resumo")

    # 2. Ecrã LED: 10 x 10 tiles, 2 ecrãs = 200
    aba(pg, "led")
    nome_led = escolher(pg, "l-model", 1)
    pg.fill("#l-mx", "10")
    pg.fill("#l-my", "10")
    pg.fill("#l-qty", "2")
    pg.evaluate("document.activeElement && document.activeElement.blur()")
    pg.wait_for_timeout(400)
    modelo_led = pg.evaluate("(() => { const s = document.getElementById('l-model'); return s.value; })()")
    t = texto_equip(pg, "l-sum")
    print("   [LED]", t.replace("\n", " | "))
    confirmar(t.startswith("LISTA DE EQUIPAMENTO"), "LED: a lista começa pelo título")
    confirmar(re.search(r"Ecrã LED\n\s+200× ", t) is not None, "LED: 10×10 tiles × 2 ecrãs = 200 unidades")
    confirmar("explicar" not in t and "Resolução" not in t and "Peso" not in t, "LED: sem resolução, peso nem amperagem (só equipamento)")
    modo(pg, "equip")
    visivel = pg.evaluate("getComputedStyle(document.querySelector('#l-sum').parentNode.querySelector('pre.sumbox-equip')).display")
    escondido = pg.evaluate("getComputedStyle(document.getElementById('l-sum')).display")
    confirmar(visivel == "block" and escondido == "none", "LED: com o modo ligado vê-se a lista e esconde-se o relatório completo")

    # 3. aba sem equipamento
    aba(pg, "visualizacao")
    t = texto_equip(pg, "v-sum")
    confirmar("Sem equipamento nesta aba" in t, "Distância de Visualização: diz que não tem equipamento")

    # 4. TVs
    aba(pg, "tv")
    nome_tv = escolher(pg, "tv-model", 1)
    pg.fill("#tv-qty", "3")
    pg.evaluate("document.activeElement && document.activeElement.blur()")
    pg.wait_for_timeout(400)
    t = texto_equip(pg, "tv-sum")
    print("   [TV]", t.replace("\n", " | "))
    confirmar(re.search(r"TVs\n\s+3× ", t) is not None, "TVs: 3 unidades do modelo escolhido")

    # 4b. Projeção
    aba(pg, "projecao")
    escolher(pg, "p-projmodel", 1)
    pg.wait_for_timeout(400)
    t = texto_equip(pg, "p-sum")
    print("   [PROJ]", t.replace("\n", " | "))
    confirmar(re.search(r"Projeção\n\s+1× ", t) is not None, "Projeção: o projetor escolhido")

    # 5. Projeto: LED do projeto + TVs marcadas
    aba(pg, "tv")
    pg.evaluate("document.getElementById('tv-addproject').checked = true; document.getElementById('tv-addproject').dispatchEvent(new Event('change', {bubbles:true}))")
    aba(pg, "projeto")
    escolher(pg, "proj-led-model", 1)
    pg.evaluate("document.querySelector('#proj-led-sizemode-seg .seg-btn[data-sizemode=tiles]') && document.querySelector('#proj-led-sizemode-seg .seg-btn[data-sizemode=tiles]').click()")
    pg.fill("#proj-led-mx", "8")
    pg.fill("#proj-led-my", "5")
    pg.evaluate("document.activeElement && document.activeElement.blur()")
    pg.wait_for_timeout(500)
    t = texto_equip(pg, "proj-sum")
    print("   [PROJETO]", t.replace("\n", " | "))
    confirmar(re.search(r"Ecrã LED\n\s+40× ", t) is not None, "Projeto: o ecrã LED do projeto (8×5 = 40)")
    confirmar(re.search(r"TVs\n\s+3× ", t) is not None, "Projeto: as TVs marcadas «Adicionar ao projeto» entram")
    confirmar(t.count(nome_tv.split(" — ")[0][:12]) >= 1, "Projeto: o modelo da TV está lá")
    tc = texto_equip(pg, "proj-items-sum")
    confirmar("TVs" in tc and "Ecrã LED" not in tc, "«Copiar checklist»: só as abas marcadas (TVs), sem o LED do projeto")

    # 6. CSV
    csv = pg.evaluate("(t) => textSummaryToCsv(t + marcaDaApp())", t)
    linhas = csv.replace("﻿", "").split("\r\n")
    print("   [CSV]", linhas[:4])
    confirmar(linhas[0] == "Categoria,Quantidade,Equipamento,Nota", "CSV: cabeçalho Categoria, Quantidade, Equipamento, Nota")
    confirmar(any(l.startswith("Ecrã LED,40,") for l in linhas) and any(l.startswith("TVs,3,") for l in linhas), "CSV: uma linha por aparelho, com a quantidade")
    confirmar(not any("©" in l for l in linhas), "CSV: a marca d'água não é uma linha de equipamento")

    # 7. voltar a Completo
    modo(pg, "completo")
    completo = pg.evaluate("document.getElementById('proj-sum').textContent")
    confirmar("LISTA DE EQUIPAMENTO" not in completo and "PROJETO:" in completo, "Completo: o relatório de sempre, sem a lista")
    copiado = pg.evaluate("textoDoResumo(document.getElementById('proj-sum'))")
    confirmar("LISTA DE EQUIPAMENTO" not in copiado, "Completo: copiar leva o relatório completo")
    modo(pg, "equip")
    copiado = pg.evaluate("textoDoResumo(document.getElementById('proj-sum'))")
    confirmar(copiado.startswith("LISTA DE EQUIPAMENTO"), "Equipamento: copiar leva só a lista")
    confirmar(pg.evaluate("relatorioModoAtual()") == "equip", "o modo atual é conhecido (para o nome dos ficheiros)")

    # 8. não fica gravado
    gravado = pg.evaluate("localStorage.getItem('calc-relatorio-modo')")
    confirmar(gravado != "equip", "o modo Equipamento não fica gravado (valor: %r)" % gravado)

    # 9. consola
    confirmar(not pg.erros, "sem erros na consola %s" % (pg.erros[:3],))
    b.close()

print("\n%s" % ("FALHAS: %d" % len(falhas) if falhas else "tudo certo"))
sys.exit(1 if falhas else 0)
