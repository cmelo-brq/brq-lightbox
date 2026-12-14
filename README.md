# BRQ Lightbox

Leitor de bases do **BRQ Software X-Ray** e do **BRQ Knowledge Builder**: <https://cmelo-brq.github.io/brq-lightbox/>

A pessoa arrasta a pasta `xray-<projeto>` ou `kb-<nome>` (ou o .zip) e navega pela base no navegador:
painel com os números, documentos na ordem certa, diagramas Mermaid desenhados, busca em tudo e IDs
clicáveis (`RN-003`, `EVD-008`, `FNT-001`…) que abrem a definição e a prova ao lado do texto. Nas bases do
Knowledge Builder dá para trocar de versão e ver o que mudou desde a anterior.

Serve para quem não usa o Claude (gerente, cliente, auditor) ler a base gerada pelas skills.

**Nada é enviado.** Os arquivos são lidos no navegador; o app não chama nenhum servidor nem carrega
imagens externas da base.

## Rodar localmente

O app usa módulos JavaScript, então precisa de um servidor (abrir o `index.html` direto pelo explorador
de arquivos não funciona). Na pasta do repositório:

```
python -m http.server 8000
```

e abra <http://localhost:8000>. Com Node: `npx serve .`

## Publicar no GitHub Pages

Em **Settings → Pages**, escolha *Deploy from a branch*, branch `main`, pasta `/ (root)`. Não há build no
servidor: o site é estático.

## Estrutura

```
index.html               abertura (soltar a base, exemplos) e leitor
assets/js/main.js        telas: painel, documento, arquivo, busca, mudanças entre versões, painel lateral de IDs
assets/js/loader.js      leitura de pasta arrastada, pasta escolhida e .zip
assets/js/bases.js       reconhece X-Ray e KB, frontmatter, índice de IDs, busca, comparação de versões
assets/js/markdown.js    Markdown seguro (marked + DOMPurify), IDs clicáveis, links internos, imagens, Mermaid
assets/vendor/           bibliotecas incluídas (ver LEIA-ME.md)
assets/css/app.css       CSS gerado pelo Tailwind (não edite à mão)
src/tailwind.css         tokens do BRQ Design System e estilos do leitor
exemplos/                bases fictícias para o botão "Abra um exemplo"
```

## Gerar o CSS

Depois de mudar `src/tailwind.css` ou usar classes novas do Tailwind no HTML ou no JS (precisa de Node.js 18+):

```
npm install
npm run build
```

## Como o app entende a base

Segue os contratos das skills (`references/estrutura-da-base.md` de cada uma):

- **Reconhecimento:** procura `00-LEIA-PRIMEIRO.md`. Frontmatter com `xray_versao` é X-Ray; com `kb_versao` é
  Knowledge Builder (as pastas `vNNN/` viram versões e o `versoes.json` indica a atual). Bases dentro de
  `importadas/` aparecem no seletor como importadas.
- **IDs:** definidos por um título que começa com o ID (`## RN-003 …`, `# TEM-001 — …`), pela linha de uma tabela
  cuja primeira coluna é `ID`, ou pelo campo `ids` do frontmatter (aceita faixas como `NUM-001..NUM-084`).
- **Bases de exemplo:** `exemplos/` traz duas bases fictícias (Faturamento-X e Projeto Atlas) só para demonstração.
  Os botões "Abra um exemplo" leem os `.json`; os `.zip` com o mesmo conteúdo servem para testar o arrastar e soltar.
