// Markdown da base -> HTML seguro, com IDs clicáveis, links internos, imagens locais e diagramas.
import { Marked } from '../vendor/marked.esm.js';
import DOMPurify from '../vendor/purify.es.mjs';
import { RE_ID, ancoraUnica, slug } from './bases.js';

const marked = new Marked({ gfm: true, breaks: false });

// Nada é carregado de fora: imagens remotas viram link, nada de iframes, estilos ou formulários.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'IMG') {
    // o navegador não busca nada sozinho: a imagem local vira blob depois; a remota vira link
    const src = node.getAttribute('src') || '';
    node.removeAttribute('src');
    node.removeAttribute('srcset');
    if (/^(https?:)?\/\//i.test(src)) node.setAttribute('data-remota', src);
    else if (src) node.setAttribute('data-src', src);
  }
  if (node.tagName === 'A') {
    const href = node.getAttribute('href') || '';
    if (/^https?:/i.test(href)) {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  }
});
const PURIFY = { FORBID_TAGS: ['style', 'iframe', 'form', 'input', 'button', 'object', 'embed'], FORBID_ATTR: ['style'] };

const SEV = { 'CRÍTICA': 'critica', CRITICA: 'critica', ALTA: 'alta', 'MÉDIA': 'media', MEDIA: 'media', BAIXA: 'baixa' };

// ---------------------------------------------------------------- caminhos
export function resolver(dir, alvo) {
  const partes = (dir ? dir.split('/') : []).concat(alvo.split('/'));
  const saida = [];
  for (const p of partes) {
    if (!p || p === '.') continue;
    if (p === '..') {
      if (saida.length && saida[saida.length - 1] !== '..') saida.pop();
      else saida.push('..');
    } else saida.push(p);
  }
  return saida.join('/');
}

function dirDe(rel) {
  return rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
}

// Procura um caminho citado no texto entre os documentos e arquivos da versão
function acharAlvo(conteudo, doc, alvo) {
  const limpo = decodeURIComponent(alvo.split('#')[0].replace(/^\.\//, '').trim());
  if (!limpo) return null;
  const candidatos = [resolver(dirDe(doc.rel), limpo), resolver('', limpo)];
  for (const c of candidatos) {
    if (conteudo.docs.has(c)) return { tipo: 'doc', rel: c, ancora: alvo.includes('#') ? alvo.split('#')[1] : '' };
    const arq = conteudo.arquivos.find((a) => a.rel === c);
    if (arq) return { tipo: 'arquivo', rel: c };
  }
  return null;
}

// ---------------------------------------------------------------- render
export function renderizar(doc, conteudo) {
  const html = DOMPurify.sanitize(marked.parse(doc.corpo), PURIFY);
  const el = document.createElement('div');
  el.className = 'doc';
  el.innerHTML = html;

  // âncoras dos títulos, na mesma ordem calculada no índice
  const titulos = [...el.querySelectorAll('h1,h2,h3,h4,h5,h6')];
  const usados = new Set();
  titulos.forEach((h, i) => {
    const previsto = doc.titulos[i];
    h.id = previsto && titulos.length === doc.titulos.length ? previsto.ancora : ancoraUnica(h.textContent, usados);
    usados.add(h.id);
    marcarSeveridade(h);
  });

  // tabelas: rolagem horizontal e âncora nas linhas que definem IDs
  for (const tabela of el.querySelectorAll('table')) {
    const envolve = document.createElement('div');
    envolve.className = 'tabela';
    tabela.replaceWith(envolve);
    envolve.appendChild(tabela);
    const th = tabela.querySelector('thead th');
    if (th && /^id$/i.test(th.textContent.trim())) {
      for (const tr of tabela.querySelectorAll('tbody tr')) {
        const id = tr.cells[0]?.textContent.trim();
        if (!id || !/^[A-Z]+-\d{3,4}$/.test(id) || el.querySelector(`[id="${id}"]`)) continue;
        tr.id = id;
        // esta linha é a definição: o ID fica em destaque; se a definição é outra, o ID vira link
        const def = conteudo.ids.get(id);
        if (def && def.tipo === 'linha' && def.rel === doc.rel) tr.cells[0].classList.add('id-def');
      }
    }
  }

  // blocos de código: rótulo da linguagem e diagramas Mermaid
  for (const code of el.querySelectorAll('pre > code')) {
    const pre = code.parentElement;
    const lang = (code.className.match(/language-([\w-]+)/) || [])[1] || '';
    if (lang === 'mermaid') {
      const div = document.createElement('div');
      div.className = 'diagrama';
      div.dataset.fonte = code.textContent;
      div.innerHTML = '<span class="mono">Desenhando o diagrama…</span>';
      pre.replaceWith(div);
      continue;
    }
    if (lang) pre.dataset.lang = lang === 'pseudo' ? 'pseudocódigo' : lang;
    if (lang === 'pseudo') pre.classList.add('pseudo');
  }

  // links do Markdown para outros arquivos da base
  for (const a of el.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    if (/^(https?:|mailto:)/i.test(href)) continue;
    if (href.startsWith('#')) {
      a.dataset.ancora = href.slice(1);
      continue;
    }
    const alvo = acharAlvo(conteudo, doc, href);
    if (alvo) marcarLink(a, alvo);
    else a.classList.add('quebrado');
    a.setAttribute('href', '#');
  }

  // caminhos citados em `código` viram links quando existem na base
  for (const code of el.querySelectorAll(':not(pre) > code')) {
    const txt = code.textContent.trim();
    if (!/[\w-]+\.[a-z0-9]{2,5}$/i.test(txt) || txt.includes(' ')) continue;
    const alvo = acharAlvo(conteudo, doc, txt);
    if (!alvo) continue;
    const a = document.createElement('a');
    a.href = '#';
    marcarLink(a, alvo);
    code.replaceWith(a);
    a.appendChild(code);
  }

  linkarIds(el, conteudo);
  return el;
}

function marcarLink(a, alvo) {
  if (alvo.tipo === 'doc') {
    a.dataset.doc = alvo.rel;
    if (alvo.ancora) a.dataset.ancora = alvo.ancora;
  } else {
    a.dataset.arquivo = alvo.rel;
  }
}

function marcarSeveridade(h) {
  const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
  const no = walker.nextNode();
  if (!no) return;
  const m = no.nodeValue.match(/\[(CRÍTICA|CRITICA|ALTA|MÉDIA|MEDIA|BAIXA)\]/i);
  if (!m) return;
  const antes = no.nodeValue.slice(0, m.index);
  const depois = no.nodeValue.slice(m.index + m[0].length);
  const sev = document.createElement('span');
  const chave = SEV[m[1].toUpperCase()] || 'baixa';
  sev.className = `sev sev-${chave}`;
  sev.textContent = m[1].toUpperCase();
  const frag = document.createDocumentFragment();
  frag.append(antes, sev, depois);
  no.replaceWith(frag);
}

// IDs no texto (RN-003, EVD-008, FNT-001…) viram botões que abrem a definição ao lado
export function linkarIds(raiz, conteudo) {
  const walker = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const pai = n.parentElement;
      if (!pai || pai.closest('a, pre, h1, h2, h3, h4, .id-def, .diagrama, button')) return NodeFilter.FILTER_REJECT;
      RE_ID.lastIndex = 0;
      return RE_ID.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const nos = [];
  while (walker.nextNode()) nos.push(walker.currentNode);
  for (const no of nos) {
    const frag = document.createDocumentFragment();
    let ult = 0;
    RE_ID.lastIndex = 0;
    let m;
    while ((m = RE_ID.exec(no.nodeValue))) {
      frag.append(no.nodeValue.slice(ult, m.index));
      const id = m[0];
      const def = conteudo.ids.get(id);
      const btn = document.createElement(def ? 'button' : 'span');
      btn.textContent = id;
      if (def) {
        btn.type = 'button';
        btn.className = 'idref';
        btn.dataset.id = id;
        btn.title = `${id} · ${def.titulo}`;
      } else {
        btn.className = 'idref idref-ausente';
        btn.title = 'Este ID não é definido nesta base';
      }
      frag.append(btn);
      ult = m.index + id.length;
    }
    frag.append(no.nodeValue.slice(ult));
    no.replaceWith(frag);
  }
}

// ---------------------------------------------------------------- trecho de um ID (painel lateral)
export function trechoDoId(entrada, conteudo) {
  const doc = entrada.doc;
  const completo = renderizar(doc, conteudo);
  const el = document.createElement('div');
  el.className = 'doc doc-compacto';

  if (entrada.tipo === 'titulo') {
    const h = completo.querySelector(`[id="${CSS.escape(entrada.ancora)}"]`);
    if (h) {
      const nivel = Number(h.tagName[1]);
      el.appendChild(h.cloneNode(true));
      let n = h.nextElementSibling;
      while (n && !(/^H[1-6]$/.test(n.tagName) && Number(n.tagName[1]) <= nivel)) {
        el.appendChild(n.cloneNode(true));
        n = n.nextElementSibling;
      }
    }
  } else if (entrada.tipo === 'linha') {
    const tr = completo.querySelector(`tr[id="${CSS.escape(entrada.id)}"]`);
    const ths = tr ? [...tr.closest('table').querySelectorAll('thead th')] : [];
    const dl = document.createElement('dl');
    dl.className = 'ficha';
    (tr ? [...tr.cells] : []).forEach((td, i) => {
      if (i === 0) return;
      const dt = document.createElement('dt');
      dt.textContent = ths[i]?.textContent || '';
      const dd = document.createElement('dd');
      dd.innerHTML = td.innerHTML;
      dl.append(dt, dd);
    });
    el.appendChild(dl);
  } else {
    // o próprio arquivo é o dono: mostra o resumo e o começo
    const p = document.createElement('p');
    p.className = 'lead-compacto';
    p.textContent = doc.fm.resumo || '';
    el.appendChild(p);
    [...completo.children].slice(0, 6).forEach((n) => el.appendChild(n.cloneNode(true)));
  }
  // remove ids duplicados do clone para não atrapalhar a navegação
  el.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  return el;
}

// ---------------------------------------------------------------- imagens e diagramas
const urlsCriadas = new Map();

export async function finalizar(el, doc, conteudo, ctx) {
  // imagens locais da base
  for (const img of el.querySelectorAll('img')) {
    if (img.dataset.remota) { substituirRemota(img); continue; }
    const src = img.dataset.src;
    if (!src) continue;
    delete img.dataset.src;
    const alvo = acharAlvo(conteudo, doc, src);
    if (alvo?.tipo === 'arquivo') {
      img.src = await urlDoArquivo(conteudo, alvo.rel, ctx);
    } else {
      img.alt = `${img.alt || 'Imagem'} (arquivo não encontrado na base)`;
      img.classList.add('quebrada');
    }
  }
  await desenharDiagramas(el);
}

function substituirRemota(img) {
  const a = document.createElement('a');
  a.href = img.dataset.remota;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = `${img.alt || 'Imagem externa'} (não carregada: abre fora do Lightbox)`;
  img.replaceWith(a);
}

export async function urlDoArquivo(conteudo, rel, ctx) {
  const path = conteudo.arquivos.find((a) => a.rel === rel)?.path || (conteudo.raiz ? `${conteudo.raiz}/${rel}` : rel);
  if (urlsCriadas.has(path)) return urlsCriadas.get(path);
  const entrada = ctx.porCaminho.get(path);
  if (!entrada) return '';
  const url = URL.createObjectURL(await entrada.blob());
  urlsCriadas.set(path, url);
  return url;
}

export function liberarUrls() {
  for (const url of urlsCriadas.values()) URL.revokeObjectURL(url);
  urlsCriadas.clear();
}

let mermaidPronto = null;
let contadorDiagrama = 0;

function carregarMermaid() {
  if (!mermaidPronto) {
    mermaidPronto = new Promise((ok, erro) => {
      const s = document.createElement('script');
      s.src = new URL('../vendor/mermaid.min.js', import.meta.url).href;
      s.onload = () => {
        window.mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          htmlLabels: false,
          flowchart: { htmlLabels: false },
          gantt: { fontSize: 14, sectionFontSize: 14, barHeight: 26, topPadding: 56, leftPadding: 96 },
          theme: 'base',
          fontFamily: 'Inter, system-ui, sans-serif',
          themeVariables: {
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: '15px',
            primaryColor: '#FFFFFF',
            primaryTextColor: '#000000',
            primaryBorderColor: '#000000',
            lineColor: '#4A4A4A',
            secondaryColor: '#EFEFEF',
            tertiaryColor: '#F5F5F5',
            clusterBkg: '#F5F5F5',
            clusterBorder: '#B8B8B8',
            noteBkgColor: '#EFEFEF',
            noteBorderColor: '#B8B8B8',
            actorBkg: '#FFFFFF',
            actorBorder: '#000000',
            signalColor: '#000000',
            labelBoxBkgColor: '#EFEFEF',
          },
        });
        ok(window.mermaid);
      };
      s.onerror = () => erro(new Error('Não consegui carregar o desenhista de diagramas.'));
      document.head.appendChild(s);
    });
  }
  return mermaidPronto;
}

async function desenharDiagramas(el) {
  const diagramas = [...el.querySelectorAll('.diagrama[data-fonte]')];
  if (!diagramas.length) return;
  let mermaid;
  try {
    mermaid = await carregarMermaid();
  } catch (err) {
    diagramas.forEach((d) => mostrarFonte(d, err.message));
    return;
  }
  for (const d of diagramas) {
    const fonte = d.dataset.fonte;
    delete d.dataset.fonte;
    try {
      contadorDiagrama += 1;
      const { svg } = await mermaid.render(`diagrama-${contadorDiagrama}`, fonte);
      // com securityLevel 'strict' o próprio Mermaid limpa os rótulos e desliga scripts e cliques
      d.innerHTML = svg;
    } catch (err) {
      mostrarFonte(d, 'Não foi possível desenhar este diagrama; abaixo está o texto original.', fonte);
    }
  }
}

function mostrarFonte(d, msg, fonte = d.dataset.fonte || '') {
  d.innerHTML = '';
  const p = document.createElement('p');
  p.className = 'mono aviso';
  p.textContent = msg;
  const pre = document.createElement('pre');
  pre.dataset.lang = 'mermaid';
  pre.textContent = fonte;
  d.append(p, pre);
}

export { slug };
