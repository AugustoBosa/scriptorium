# Scriptorium: gerador de caligrafia para pen plotter
[![en](https://img.shields.io/badge/lang-en-red.svg)](README.md) [![pt-br](https://img.shields.io/badge/lang-pt--br-green.svg)](README.pt-br.md)

Gerador online e grátis de **letra manuscrita de traço único** para **plotter de caneta** (ou impressora 3D adaptada como plotter). Escreve cartas, livros, grimórios e sigilos de D&D e exporta **SVG** e **G-code**.

**Usar online:** https://augustobosa.github.io/scriptorium/

Caligrafia de traço único para plotter de caneta. O app gera a letra com uma mão procedural e determinística (mesma seed, mesmo resultado), monta a página e exporta SVG e G-code.

- **Mão própria por personagem**: fontes de traço único misturadas e mutadas, com variação por ocorrência, encaixe, ligaduras, deriva lenta e cinemática da caneta.
- **Variações** (normal, apressado, raiva, cansaço...) mudam só a execução; a letra continua reconhecível.
- **Ornamento e arcano**: bordas, vinhas, capitulares, filigranas, sigilos e alfabeto arcano.

## Oficinas

O site tem dois caminhos, e a home (`#inicio`) mostra os dois lado a lado:

1. **Personagens** (quem escreve): `#personagens`. Tudo da letra mora no personagem: fontes, semente, mutação, tamanho e entrelinha (por perfil), identidade, execução e o gesto das notas na margem. Um personagem novo começa de três jeitos: da ficha de D&D (`#ficha`), da minha letra (`#letra`) ou em branco.
2. **Escrever** (o que escrever): as oficinas `#carta`, `#livro`, `#magias` e `#simbolos`. Cada uma só escolhe quem escreve e o perfil ("Escrito por …" em cima da prévia) e cuida do material: conteúdo, papel, margens, alinhamento, colunas e uma **escala da letra** (1 = o tamanho do perfil).

A faixa **Continuar** abre os materiais salvos mais recentes. A navegação fica à vista no cabeçalho (☰ no celular). As rotas antigas `#scroll` e `#grimorio` levam a `#magias`.

Todas as oficinas têm a mesma ordem de painéis: Personagem, conteúdo, Papel, painel próprio, Mesa e folha, Máquina. Cada tipo abre com um texto de exemplo e uma escala padrão própria.

- **Carta** (`#carta`): carta, anotação ou diário. Marcações no texto: `{nota: ...}`, `{~errado~>certo}`, `{_sublinhar_}`, `{o:circular}`. As notas vão para uma camada própria (margem, risco, sublinhado, laço), com caneta e personagem próprios. Sem posição, a nota vai para a margem de notas (anotação e diário) ou para o lugar livre mais perto da palavra, ligada por seta. `{nota@direita: ...}` fixa o lado (esquerda, direita, acima, abaixo) e `{nota@x,y: ...}` fixa a posição em mm; o painel Notas lista as notas (lado e ângulo de cada uma), e arrastar a nota na prévia grava a posição. `{nota@direita/30: ...}` ou `{nota@/30: ...}` fixam o ângulo. O gesto das notas (curva da seta, irregularidade, ponta, inclinação e girar para caber) é do personagem que anota, na seção "Notas na margem" do editor. No painel Notas fica só quem anota e a caneta.
- **Magias** (`#magias`): magias de D&D. Ligado "uma magia por página", cada magia vira um pergaminho avulso; desligado, as magias seguem como num grimório, com ou sem separador decorado entre elas (losango, asteriscos ou onda). O bloco marcado sai em alfabeto arcano, com chave opcional. O sigilo de cada magia codifica nível, escola, concentração, ritual e componentes.
- **Livro** (`#livro`): colunas, título corrente, numeração, reclamo, rubrica, capitular e borda. Usa o mesmo texto da Carta e aceita as mesmas marcações: notas soltas com seta, correções, sublinhados, laços e rabiscos nas margens, sem tocar a paginação, a borda nem a capitular.
- **Símbolos** (`#simbolos`): monta o sistema de símbolos do personagem, isto é, como os atributos da magia (nível, escola, dano, área, alcance, duração, salvaguarda, concentração, ritual, componentes) viram um sigilo. Modos: colar de cordas, glifo, anéis, lados/estrela e marcas na borda; 6 presets e uma folha-chave. O sistema fica salvo no personagem e a oficina Magias desenha os sigilos com ele. Modo "frases livres": cada frase vira um selo, um sigilo (método kamea, roda ou fusão) ou um círculo, com legenda, em grade (a rota antiga `#sigilos` leva para cá).
- **Imagem** (`#imagem`): transforma uma imagem (desenho ou foto) em hachuras por caneta mais contorno, uma camada por caneta (um G-code por cor). Modos: cores, desenho a traço (linha central da tinta) e gravura (contorno Canny e tom em camadas). Converte só no botão, num Web Worker, com estimativa de tempo e barra de progresso.
- **Minha letra** (`#letra`, parte do fluxo de personagem): a máquina plota as folhas de coleta (texto modelo por língua e letras soltas, com marcas de canto e código da folha) para você escrever à mão. A leitura da foto e a geração da fonte são as próximas etapas.

## Interface

- **Básico / Avançado**: o básico mostra o essencial; o avançado mostra os ajustes finos e a máquina.
- **Prévia viva**: cada controle mostra uma amostra ao passar o mouse ou focar. O que o controle altera aparece em vermelho; o resto, em tinta. Os controles de valor têm régua e escala de 10 mm, e os valores têm no máximo 2 casas depois da vírgula.
- **Personagens**: galeria com espécime e o editor completo da letra (Letra, Tamanho e linhas, Identidade, Execução, Notas na margem); a mão em uso vale para todas as oficinas.
- **Criar personagem** (`#ficha`): "Da ficha de D&D" abre uma ficha de D&D 5e (raça, classe, antecedente, atributos, alinhamento, idiomas). A ficha sugere a letra (3 propostas e mistura) e os perfis de escrita (diário, grimório, carta formal, uma escrita por idioma…); cada perfil pode ter letra e tamanho próprios. "Reabrir ficha" na galeria volta ao wizard.
- **Temas**: claro (manual do aventureiro) e vela (grimório iluminado, escuro).
- **Salvos no navegador**: personagens (`writer.personagens`), perfil de máquina (`writer.perfil`), preferências (`writer.ui`) e o trabalho em andamento de cada oficina (`trabalho.escrita`, `trabalho.simbolos`, `grimorio.estado`), no localStorage. No IndexedDB (`scriptorium`): os materiais da biblioteca e o `magias.json` importado. Nada vai para servidor.
- **Biblioteca** (`#biblioteca`): "Salvar na biblioteca" guarda o trabalho com nome (oficina, texto ou magias, ajustes e personagem). A aba abre, baixa (.json), renomeia e apaga; "Baixar cópia de tudo" leva personagens e materiais para outro navegador. A home mostra os mais recentes.
- **Mesa** (botão Mesa acima da prévia): a mesa da máquina vista de cima, com a frente embaixo, a origem X0 Y0, até onde a caneta alcança, a folha e o texto projetado no lugar onde a caneta vai escrever. Sem imposição, mostra a página atual; com imposição, a folha inteira, com o texto da passada em tinta e o das outras em cinza (passadas vazias ficam marcadas e não geram arquivo). "Ampliar" abre a cena em tela cheia.
- **Trajeto**: "mostrar trajeto" na prévia mostra a viagem no ar, início, fim e ordem de cada traço.
- **Texto**: pode ser digitado ou importado de um `.txt` de até 200 KB.

## Máquinas (`src/maquina/perfis.js`)

- **megaS**: Anycubic i3 Mega S como plotter, mesa 210 × 210 mm. É o único perfil testado no equipamento.
- **megaSTroca** e **megaSTrocaLado**: Mega S com o porta-caneta de troca automática (4 vagas, ímãs; modelo em `hardware/pen_holder`, branch `hardware-pen-holder`), preso na frente ou no lado direito do cabeçote. A caneta fica a 70 mm do bico (porta-caneta v5.1, medido numa plotagem real, ±5 mm), então a área útil cai para 210 × 124 mm na frente e 124 × 210 mm no lado (A6 cabe, A5 não); o G-code já desconta essa distância. Experimental: fora essa distância, as posições (`troca` em `src/maquina/perfis.js`) são estimativas do modelo 3D. A caneta de cada camada vai para a vaga da sua posição em `canetas` (preta = vaga 1, vermelha = vaga 2…). No lugar do `M0`, o G-code pega a primeira caneta, troca entre camadas e devolve a última.
- **p2s**: Bambu P2S, experimental. Janela útil de cerca de 207 × 200 mm. Nunca testada no equipamento.
- **personalizado**: perfil editável, a partir do megaS.

O papel máximo é a janela útil do perfil. Papel maior que a janela é bloqueado na exportação, com mensagem. Depois do header, a caneta sobe para `zLevantada` antes da 1ª viagem; `zLevantada` tem que ficar acima de `zEscrita`, senão a exportação recusa. A troca de caneta gera `M0` com aviso. A exportação é por página e por camada (SVG e G-code), ou por "Todas as páginas".

## Papéis (`src/materiais/documento.js`)

A3, A4, A5, A6, A7, A8, carta, ofício e personalizado, em retrato ou paisagem, com margens por lado. Todas as oficinas usam a mesma lista; o limite é a janela da máquina.

## Estrutura

- `src/motor/`: mão, ductus, escrita, cinemática.
- `src/ornamento/`: bordas, vinhas, capitulares, filigranas.
- `src/arcano/`: alfabeto, círculo, sigilo.
- `src/materiais/`: carta, livro, scroll (magias), sigilos (frases livres), notas, documento, exemplos (texto e visual padrão de cada tipo).
- `src/maquina/`: perfis, G-code, otimização do trajeto, imposição na mesa.
- `src/letra/`: folhas de coleta da Minha letra e textos modelo por língua (`linguas/`).
- `src/geo.js`: geometria comum (`dist`, `comprimento`, `clamp`, `ret`, `VAO`, `valido`, recortes, hachura). Não copiar esses helpers em outro arquivo.
- `src/ui/`: interface (DOM e CSS). Fora de `src/ui/` o código não usa DOM. Ajudantes de DOM e armazenamento em `src/ui/util.js`.
- `fontes/`: 206 fontes de traço único (EMS, Hershey, Relief, Mistral, TwinSans e 163 `Traco*` geradas de fontes OFL por `scripts/tracar-fonte.py`). Licenças em `fontes/LICENCAS.md`.
- `dados/`: dados das magias. Fica fora do git.
- `scripts/gerar-magias.mjs`: gera `dados/magias.json` a partir de 5etools (padrão: `../../dnd/data/spells`). A tradução é `dados/traducao-ptbr.txt` (uma linha `id|Nome|Resumo` por magia).
- `test/`: testes de unidade. `e2e/`: testes Playwright.

## Rodar

Requisito: Node 24 ou mais novo (o CI usa o 24 LTS). Depois de `npm ci`:

- `npm run dev`: servidor em `http://localhost:8765/`. A porta é fixa (`--strictPort`): se estiver ocupada, o comando falha.
- `npm test`: testes de unidade (`node --test`), com snapshots em `test/*.snapshot`.
- `npm run e2e`: Playwright (Chromium). O projeto `claro` roda tudo; o `vela` (tema escuro) roda só `visual.spec.js`. Sobe o `npm run dev` sozinho se ele não estiver rodando.
- `npm run build`: gera `dist/` e copia `fontes/` e `dados/` (se existirem).
- `npm run golden`: regrava os snapshots. Use só de propósito e revise o diff.

Roteiro manual da interface: `test/ui-smoke.md`.

## Publicação

`.github/workflows/pages.yml` publica no GitHub Pages a cada push em `main`: `npm ci`, `npm test`, `npm run build` e envio de `dist/`. Em pull request roda os mesmos testes e o build, sem publicar. Pré-requisito único no GitHub: Settings › Pages › Source = "GitHub Actions". `dados/` não vai para o Pages (está no `.gitignore`); sem `dados/magias.json`, a oficina Magias oferece importar o JSON ou criar magias em branco.
