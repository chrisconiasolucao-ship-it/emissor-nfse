# Design do Teu Emissor (visual F)

Fonte única das decisões visuais. Os valores vivem em `src/app/globals.css` (`:root`). Direção registrada em `.impeccable/surfaces/src-app-app-layout-tsx.md`.

## Mundo
- Modo: ferramenta de trabalho (Operate), uso no computador.
- Casca: faixa laranja no topo só na produção restrita (na produção real não há faixa, pedido do José 30/11/2026), menu lateral grafite fixo com a marca Teu Emissor (mão com visto em degradê verde→petróleo + "teu / EMISSOR" em Montserrat 800, `src/components/marca.tsx`, `public/marca/simbolo.png`; em fundo escuro o símbolo vai num quadrado branco), área de trabalho clara com cartões brancos de borda fina.
- Assinatura: nos cartões de empresa do painel, as barras do logo viram o faturamento autorizado dos últimos 6 meses, com o mês atual em azul.

## Tela de entrar
Duas colunas: painel claro (#F5FAF9) com brilhos verde e petróleo, a arte original do logo (`public/marca/logo-completo.png`) no centro e o lema "Teu emissor. Tua rotina. Tua liberdade." (José, 30/11/2026); formulário branco à direita. Na produção restrita aparece a pílula âmbar "Produção restrita". No celular o painel encolhe e o lema vai numa linha.

## Cores (tokens)
Paleta da arte do José (30/11/2026): verde #42D388 → petróleo #2E9CAB no símbolo (`--verde-marca`, `--petroleo-marca`), azul-marinho #0B2347 no texto da marca e no menu. Botões usam um petróleo mais escuro para o texto branco ter contraste.

| Token | Valor | Uso |
|---|---|---|
| `--primaria` | #1B7A8C | ação principal, item selecionado, foco |
| `--primaria-escura` | #135F6E | hover da ação |
| `--primaria-clara` | #E2F3F2 | seleção, foco suave |
| `--grafite` | #0B2347 | menu lateral, indicador de destaque |
| `--grafite-2` | #17345F | hover no menu, sigla neutra |
| `--fundo` | #F2F4F7 | fundo da área de trabalho |
| `--cartao` | #FFFFFF | cartões |
| `--texto` / `--suave` | #1C232C / #5F6B7A | texto e texto secundário |
| `--borda` / `--borda-forte` | #DDE2E9 / #C9D0DA | bordas de cartão e de campo |
| `--ok` / `--alerta` / `--erro` | #16794A / #A35A00 / #C0281C | estados (com fundos `-claro`) |

Petróleo só em ação e seleção; estados nunca usam o azul. Ainda sem tema escuro.

## Tipografia
Inter (next/font), 14,5px no corpo; h1 24px/700; números com `tabular-nums`. Código de tributação em monoespaçada (`.codigo`, formato 01.07.01).

## Componentes
- `.cartao` (raio 10px, borda 1px, sem sombra); `.indicador` / `.indicador.destaque`; `.empresa` com `.contagens`, `.barras`, `.empresa-pe`.
- Estados de nota: `.selo.<situacao>` em pílula (autorizada verde, na fila/enviando âmbar, rejeitada vermelho, cancelada/substituída riscada).
- Filtros em pílula (`.filtro[aria-current]`), tabelas dentro de cartão (`.tabela`), linha rejeitada tingida (`tr.com-erro`).
- Nova nota: três passos (`PassosNota`) com lista sempre visível e busca (`EscolherLista`), "Cadastrar novo" no fim da lista, item escolhido em `.escolhido` com "Trocar"; resumo fixo à direita.
- Botões: `button`/`.botao` (azul), `.secundario` (contorno), `.perigo` (vermelho), `.mini`.
