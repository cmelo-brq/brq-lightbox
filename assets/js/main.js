// BRQ Lightbox — leitor de bases do BRQ Software X-Ray e do BRQ Knowledge Builder.
// JavaScript puro, sem framework. Tudo roda no navegador.
import { lerArrastados, lerLista, lerExemplo, tipoMime } from './loader.js';
import {
  reconhecer, montarVersao, buscar, contarPorPrefixo, severidades, compararVersoes, NOMES_PREFIXO, normalizar,
} from './bases.js';
import { renderizar, finalizar, trechoDoId, urlDoArquivo, liberarUrls } from './markdown.js';

const $ = (s, el = document) => el.querySelector(s);
const el = (tag, cls, texto) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (texto != null) n.textContent = texto;
  return n;
};

const estado = {
  ctx: null,
  bases: [],
  base: null,
  versaoId: null,
  conteudo: null,
  cache: new Map(),
  vista: { tipo: 'painel' },
  gaveta: { pilha: [] },
};

const ROTULO_TIPO = { xray: 'Base X-Ray', kb: 'Knowledge Builder', md: 'Markdown' };
const TAG_TIPO = { xray: 'tag tag-roxo', kb: 'tag tag-verde', md: 'tag border-[1.5px] border-black/14 py-[9px]' };
const PAINEL_PREFIXOS = {
  xray: ['MOD', 'RN', 'ENT', 'API', 'INT', 'FLX', 'JOB', 'CTL', 'SEG', 'QLD', 'DEP', 'DIV', 'EVD', 'LAC'],
  kb: ['FNT', 'TEM', 'ENT', 'TER', 'NUM', 'EVT', 'TAB', 'IMG', 'DGR', 'CNF', 'BXI', 'LAC'],
  md: [],
};
const DESTAQUE = { xray: 'EVD', kb: 'FNT' };

// ================================================================ abertura de bases
async function abrir(lerEntradas) {
  mostrar('#carregando', true);
  try {
    const entradas = await lerEntradas();
    if (!entradas.length) throw new Error('Não encontrei arquivos aí. Tente arrastar a pasta da base ou o .zip.');
    const { bases, porCaminho, textos } = await reconhecer(entradas);
    if (!bases.length) throw new Error('Não encontrei uma base do X-Ray ou do Knowledge Builder (procurei pelo 00-LEIA-PRIMEIRO.md).');
    liberarUrls();
    estado.ctx = { porCaminho, textos };
    estado.bases = bases;
    estado.cache.clear();
    $('#abertura').hidden = true;
    $('#leitor').hidden = false;
    document.title = 'BRQ Lightbox';
    selecionarBase(bases[0].chave, null, { vista: { tipo: 'painel' }, substituir: true });
    if (bases.filter((b) => !b.importada).length > 1) avisar(`${bases.length} bases encontradas: escolha no seletor do topo.`);
    else if (bases[0].tipo === 'md') avisar('Não reconheci o formato do X-Ray nem do Knowledge Builder: mostrando os arquivos Markdown.');
  } catch (err) {
    avisar(err.message || 'Não consegui abrir a base.');
  } finally {
    mostrar('#carregando', false);
  }
}

function selecionarBase(chave, versaoId, { vista = { tipo: 'painel' }, substituir = false } = {}) {
  const base = estado.bases.find((b) => b.chave === chave) || estado.bases[0];
  estado.base = base;
  estado.versaoId = versaoId || base.atual;
  const k = `${base.chave}@${estado.versaoId}`;
  if (!estado.cache.has(k)) estado.cache.set(k, montarVersao(base, estado.versaoId, estado.ctx));
  estado.conteudo = estado.cache.get(k);
  desenharTopo();
  desenharLateral();
  fecharGaveta();
  navegar(vista, { substituir });
}

function conteudoDaVersao(versaoId) {
  const k = `${estado.base.chave}@${versaoId}`;
  if (!estado.cache.has(k)) estado.cache.set(k, montarVersao(estado.base, versaoId, estado.ctx));
  return estado.cache.get(k);
}

// ================================================================ topo
function desenharTopo() {
  const sel = $('#selBase');
  sel.replaceChildren(...estado.bases.map((b) => {
    const o = el('option', null, `${b.titulo}${b.importada ? ' (importada)' : ''} · ${ROTULO_TIPO[b.tipo]}`);
    o.value = b.chave;
    o.selected = b === estado.base;
    return o;
  }));
  sel.disabled = estado.bases.length < 2;

  const v = $('#selVersao');
  const versoes = estado.base.versoes.filter((x) => x.id);
  v.hidden = !versoes.length;
  v.replaceChildren(...versoes.map((x) => {
    const o = el('option', null, x.id + (x.id === estado.base.atual ? ' · atual' : ''));
    o.value = x.id;
    o.selected = x.id === estado.versaoId;
    return o;
  }));
}

// ================================================================ navegação lateral
function desenharLateral() {
  const { conteudo, base } = estado;
  const nav = $('#lateral');
  nav.replaceChildren();

  const cab = el('div', 'border-b border-black/14 px-5 py-5');
  cab.append(el('span', TAG_TIPO[base.tipo], ROTULO_TIPO[base.tipo]));
  cab.append(el('p', 'display mt-3 text-[22px] leading-tight break-words', base.titulo));
  cab.append(el('p', 'mono mt-1.5 break-all text-[11px] text-gray-800', base.nome + (estado.versaoId ? `@${estado.versaoId}` : '')));
  nav.append(cab);

  const lista = el('nav', 'px-3 py-4');
  lista.setAttribute('aria-label', 'Documentos');
  lista.append(itemNav('Painel', { tipo: 'painel' }, '◆'));
  const anterior = versaoAnterior();
  if (anterior) lista.append(itemNav(`O que mudou desde ${anterior}`, { tipo: 'mudancas' }, '±'));

  const grupos = new Map();
  for (const rel of conteudo.ordem) {
    const nome = grupoDe(rel);
    if (!grupos.has(nome)) grupos.set(nome, []);
    grupos.get(nome).push(rel);
  }
  for (const [nome, rels] of grupos) {
    lista.append(el('p', 'mono mt-6 mb-2 px-3 text-[11px] text-gray-800', nome));
    for (const rel of rels) {
      const d = conteudo.docs.get(rel);
      const num = d.nomeArquivo.match(/^(\d{2})-/);
      const idTit = d.nomeArquivo.match(/^([A-Z]+-\d{3,4})/);
      lista.append(itemNav(d.titulo, { tipo: 'doc', rel }, num ? num[1] : idTit ? idTit[1] : '·'));
    }
  }

  const visiveis = conteudo.arquivos.filter((a) => !/(^|\/)_apoio\//.test(a.rel) && !/\.(md)$/i.test(a.rel));
  const apoio = conteudo.arquivos.filter((a) => /(^|\/)_apoio\//.test(a.rel));
  if (visiveis.length) {
    lista.append(el('p', 'mono mt-6 mb-2 px-3 text-[11px] text-gray-800', 'Arquivos'));
    for (const a of visiveis.slice(0, 300)) lista.append(itemNav(a.rel.split('/').pop(), { tipo: 'arquivo', rel: a.rel }, extensao(a.rel)));
  }
  if (apoio.length) {
    const det = el('details', 'mt-6');
    const sum = el('summary', 'mono cursor-pointer px-3 text-[11px] text-gray-800', `Arquivos de máquina (${apoio.length})`);
    det.append(sum);
    for (const a of apoio.slice(0, 300)) det.append(itemNav(a.rel.replace(/^.*_apoio\//, ''), { tipo: 'arquivo', rel: a.rel }, extensao(a.rel)));
    lista.append(det);
  }
  nav.append(lista);
  const rodape = el('p', 'mono flex items-center gap-2 border-t border-black/14 px-5 py-4 text-[11px] text-gray-800');
  rodape.innerHTML = '<span class="inline-block size-2 rounded-full bg-verde" aria-hidden="true"></span>Lido no seu navegador · nada é enviado';
  nav.append(rodape);
  marcarAtivo();
}

function grupoDe(rel) {
  if (rel.startsWith('../')) return 'Histórico da base';
  if (!rel.includes('/')) return 'Documentos';
  const pasta = rel.split('/')[0];
  return { modulos: 'Módulos', temas: 'Temas', fontes: 'Fontes', importadas: 'Bases importadas' }[pasta] || pasta;
}

function extensao(rel) {
  return (rel.split('.').pop() || '').slice(0, 4).toUpperCase();
}

function itemNav(texto, vista, marca) {
  const a = el('a', 'item-nav');
  a.href = hashDe(vista);
  a.dataset.vista = JSON.stringify(vista);
  const m = el('span', 'mono marca', marca);
  const t = el('span', 'min-w-0 break-words', texto);
  a.append(m, t);
  return a;
}

function marcarAtivo() {
  const atual = JSON.stringify(normalizarVista(estado.vista));
  for (const a of document.querySelectorAll('#lateral .item-nav')) {
    const ativo = a.dataset.vista === atual;
    a.classList.toggle('ativo', ativo);
    if (ativo) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

function normalizarVista(v) {
  if (v.tipo === 'doc') return { tipo: 'doc', rel: v.rel };
  if (v.tipo === 'arquivo') return { tipo: 'arquivo', rel: v.rel };
  return { tipo: v.tipo };
}

function versaoAnterior() {
  const { base, versaoId } = estado;
  if (base.tipo !== 'kb' || !versaoId) return null;
  const reg = base.registro?.versoes?.find((x) => x.versao === versaoId);
  if (reg?.anterior && base.versoes.some((v) => v.id === reg.anterior)) return reg.anterior;
  const i = base.versoes.findIndex((v) => v.id === versaoId);
  return i > 0 ? base.versoes[i - 1].id : null;
}

// ================================================================ rotas (hash)
// Em alguns visualizadores (quadros isolados) o histórico é bloqueado: a navegação continua sem ele.
function mudarHash(hash, substituir) {
  try {
    if (substituir) history.replaceState(null, '', hash);
    else history.pushState(null, '', hash);
  } catch { /* segue sem histórico */ }
}

function hashDe(v) {
  const enc = encodeURIComponent;
  if (v.tipo === 'doc') return `#/doc/${enc(v.rel)}${v.ancora ? `/${enc(v.ancora)}` : ''}`;
  if (v.tipo === 'arquivo') return `#/arquivo/${enc(v.rel)}`;
  if (v.tipo === 'busca') return `#/busca/${enc(v.q || '')}`;
  return `#/${v.tipo}`;
}

function vistaDoHash() {
  const partes = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const [tipo, a, b] = partes;
  if (tipo === 'doc' && estado.conteudo?.docs.has(a)) return { tipo, rel: a, ancora: b || '' };
  if (tipo === 'arquivo' && a) return { tipo, rel: a };
  if (tipo === 'busca') return { tipo, q: a || '' };
  if (tipo === 'mudancas') return { tipo };
  return { tipo: 'painel' };
}

function navegar(vista, { substituir = false, rolar = true } = {}) {
  estado.vista = vista;
  const hash = hashDe(vista);
  if (location.hash !== hash) mudarHash(hash, substituir);
  desenharVista(rolar);
  fecharMenu();
}

window.addEventListener('popstate', () => {
  if (!estado.conteudo) return;
  estado.vista = vistaDoHash();
  desenharVista(true);
});

// ================================================================ vistas
async function desenharVista(rolar) {
  const main = $('#principal');
  const v = estado.vista;
  main.replaceChildren();
  marcarAtivo();
  if (v.tipo !== 'busca' && document.activeElement !== $('#busca')) $('#busca').value = '';
  if (v.tipo === 'doc') await vistaDoc(main, v, rolar);
  else if (v.tipo === 'arquivo') await vistaArquivo(main, v);
  else if (v.tipo === 'busca') vistaBusca(main, v);
  else if (v.tipo === 'mudancas') vistaMudancas(main);
  else vistaPainel(main);
  if (rolar && !(v.tipo === 'doc' && v.ancora)) window.scrollTo({ top: 0 });
}

function moldura(main, largura = 'max-w-[1180px]') {
  const w = el('div', `mx-auto w-full ${largura} px-5 py-10 sm:px-10 lg:px-14 lg:py-14`);
  main.append(w);
  return w;
}

// ---------------------------------------------------------------- painel
function vistaPainel(main) {
  const { base, conteudo } = estado;
  const w = moldura(main);
  const leia = conteudo.docs.get('00-LEIA-PRIMEIRO.md');
  const fm = leia?.fm || {};

  const topo = el('div', 'flex flex-wrap items-center gap-3');
  topo.append(el('span', TAG_TIPO[base.tipo], ROTULO_TIPO[base.tipo]));
  if (base.importada) topo.append(el('span', 'tag border-[1.5px] border-black/14 py-[9px]', 'Importada'));
  if (estado.versaoId) topo.append(el('span', 'mono text-gray-800', `${base.nome}@${estado.versaoId}`));
  w.append(topo);
  w.append(el('h1', 'display mt-6 text-[clamp(44px,6vw,84px)] leading-[0.96] break-words', base.titulo));
  const contexto = leia ? primeiraLinha(leia.corpo) : '';
  if (contexto) w.append(el('p', 'mt-5 max-w-[60ch] text-xl text-gray-800', contexto));

  const meta = el('dl', 'mono mt-8 flex flex-wrap gap-x-8 gap-y-3 border-t border-black/14 pt-5 text-xs');
  const pares = [
    ['Commit', fm.commit ? String(fm.commit).slice(0, 7) : null],
    ['Gerada em', dataBr(fm.gerado_em)],
    ['Confiança', fm.confianca],
    ['Contrato', fm.xray_versao || fm.kb_versao],
    ['Documentos', String(conteudo.docs.size)],
  ];
  for (const [k, val] of pares) {
    if (!val) continue;
    const d = el('div', 'flex gap-2');
    d.append(el('dt', 'text-gray-800', k), el('dd', null, val));
    meta.append(d);
  }
  w.append(meta);

  // números
  const contagem = contarPorPrefixo(conteudo.ids);
  const prefixos = PAINEL_PREFIXOS[base.tipo].filter((p) => contagem[p]);
  if (prefixos.length) {
    w.append(el('h2', 'mono mt-14 mb-4 text-gray-800', 'Números da base'));
    const grade = el('div', 'grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5');
    const sev = base.tipo === 'xray' ? severidades(conteudo) : null;
    for (const p of prefixos) {
      const escuro = p === DESTAQUE[base.tipo];
      const card = el('button', `flex min-h-[132px] cursor-pointer flex-col gap-3 rounded-md p-5 text-left transition-colors ${escuro ? 'bg-black text-white hover:bg-gray-900' : 'bg-gray-200 hover:bg-gray-300'}`);
      card.type = 'button';
      card.append(el('b', 'display text-[40px] leading-none', String(contagem[p])));
      card.append(el('span', `mt-auto text-[15px] leading-snug ${escuro ? 'text-gray-400' : 'text-gray-800'}`, NOMES_PREFIXO[p]));
      if (p === 'SEG' && sev) {
        const linha = el('span', 'flex flex-wrap gap-1.5');
        for (const [nome, n] of Object.entries(sev)) {
          if (!n) continue;
          linha.append(el('span', `sev sev-${normalizar(nome)}`, `${n} ${nome}`));
        }
        if (linha.childElementCount) card.append(linha);
      }
      card.addEventListener('click', () => abrirPrefixo(p));
      grade.append(card);
    }
    w.append(grade);
  }

  // começar por aqui + documentos
  const docsTopo = conteudo.ordem.filter((r) => !r.includes('/'));
  if (leia) {
    const c = el('a', 'mt-14 flex flex-col gap-3 rounded-lg bg-black p-7 text-white transition-colors hover:bg-gray-900 sm:flex-row sm:items-center sm:p-9');
    c.href = hashDe({ tipo: 'doc', rel: '00-LEIA-PRIMEIRO.md' });
    c.dataset.vistaLink = JSON.stringify({ tipo: 'doc', rel: '00-LEIA-PRIMEIRO.md' });
    const t = el('div', 'min-w-0');
    t.append(el('span', 'mono text-gray-400', 'Comece por aqui'));
    t.append(el('p', 'display mt-2 text-[clamp(26px,2.6vw,34px)] leading-tight', leia.titulo));
    if (leia.fm.resumo) t.append(el('p', 'mt-2 text-base text-gray-400', leia.fm.resumo));
    c.append(t, el('span', 'btn btn-light pointer-events-none shrink-0 sm:ml-auto', 'Ler →'));
    w.append(c);
  }
  if (docsTopo.length) {
    w.append(el('h2', 'mono mt-14 mb-2 text-gray-800', 'Documentos'));
    const ul = el('ul', 'grid border-b border-black/14 md:grid-cols-2 md:gap-x-10');
    for (const rel of docsTopo) {
      if (rel === '00-LEIA-PRIMEIRO.md') continue;
      const d = conteudo.docs.get(rel);
      const li = el('li', 'border-t border-black/14');
      const a = el('a', 'group flex gap-4 py-4');
      a.href = hashDe({ tipo: 'doc', rel });
      a.dataset.vistaLink = JSON.stringify({ tipo: 'doc', rel });
      a.append(el('span', 'mono w-8 shrink-0 pt-1 text-gray-800', (d.nomeArquivo.match(/^\d+/) || ['·'])[0]));
      const t = el('span', 'min-w-0');
      t.append(el('span', 'display block text-[21px] leading-tight group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4', d.titulo));
      if (d.fm.resumo) t.append(el('span', 'mt-1 block text-[15px] leading-snug text-gray-800', d.fm.resumo));
      a.append(t);
      li.append(a);
      ul.append(li);
    }
    w.append(ul);
  }

  // versões da KB
  if (base.tipo === 'kb' && base.versoes.length) {
    w.append(el('h2', 'mono mt-14 mb-2 text-gray-800', 'Versões seladas'));
    const tab = el('div', 'tabela');
    const t = el('table', 'w-full text-left text-[15px]');
    t.innerHTML = '<thead><tr><th>Versão</th><th>Selada em</th><th>Fontes</th><th>Situação das fontes</th><th></th></tr></thead>';
    const tb = el('tbody');
    for (const v of [...base.versoes].reverse()) {
      const reg = base.registro?.versoes?.find((x) => x.versao === v.id) || {};
      const tr = el('tr');
      const sit = reg.situacao_fontes ? Object.entries(reg.situacao_fontes).map(([k, n]) => `${n} ${k}`).join(', ') : '—';
      tr.append(el('td', 'mono', v.id + (v.id === base.atual ? ' · atual' : '')), el('td', null, dataBr(reg.selada_em) || '—'), el('td', null, reg.fontes_ativas ?? '—'), el('td', null, sit));
      const td = el('td', 'text-right');
      if (v.id !== estado.versaoId) {
        const b = el('button', 'btn btn-line-dark min-h-9 cursor-pointer px-3.5 py-2 text-[11px]', 'Abrir');
        b.type = 'button';
        b.addEventListener('click', () => selecionarBase(base.chave, v.id));
        td.append(b);
      } else td.append(el('span', 'mono text-[11px] text-gray-800', 'Aberta'));
      tr.append(td);
      tb.append(tr);
    }
    t.append(tb);
    tab.append(t);
    w.append(tab);
  }

  // bases importadas dentro desta
  const importadas = estado.bases.filter((b) => b.importada && b.raizBase.startsWith(`${conteudo.raiz}/`));
  if (importadas.length) {
    w.append(el('h2', 'mono mt-14 mb-3 text-gray-800', 'Bases importadas'));
    const linha = el('div', 'flex flex-wrap gap-3');
    for (const b of importadas) {
      const btn = el('button', 'btn btn-line-dark cursor-pointer', `${b.titulo} · ${ROTULO_TIPO[b.tipo]}`);
      btn.type = 'button';
      btn.addEventListener('click', () => selecionarBase(b.chave));
      linha.append(btn);
    }
    w.append(linha);
  }
}

function primeiraLinha(corpo) {
  const linha = corpo.split(/\r?\n/).find((l) => l.trim() && !/^(#|>|\||```|-)/.test(l.trim()));
  return linha ? linha.replace(/\*\*|`/g, '').trim() : '';
}

function abrirPrefixo(p) {
  // abre o documento que define a maior parte dos IDs com esse prefixo
  const votos = new Map();
  for (const [id, e] of estado.conteudo.ids) if (id.startsWith(`${p}-`)) votos.set(e.rel, (votos.get(e.rel) || 0) + 1);
  const [rel] = [...votos].sort((a, b) => b[1] - a[1])[0] || [];
  if (rel) navegar({ tipo: 'doc', rel });
}

// ---------------------------------------------------------------- documento
async function vistaDoc(main, v, rolar) {
  const { conteudo } = estado;
  const doc = conteudo.docs.get(v.rel);
  const grade = el('div', 'mx-auto grid w-full max-w-[1240px] gap-10 px-5 py-10 sm:px-10 lg:px-14 lg:py-14 xl:grid-cols-[minmax(0,1fr)_220px]');
  main.append(grade);
  const col = el('article', 'min-w-0');
  grade.append(col);

  const topoDoc = el('div', 'flex items-start gap-4');
  const trilha = el('p', 'mono flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pt-2 text-[11px] text-gray-800');
  trilha.append(el('span', null, estado.base.nome + (estado.versaoId ? `@${estado.versaoId}` : '')), el('span', null, '/'), el('span', 'break-all', doc.rel));
  const imprimir = el('button', 'btn btn-line-dark ml-auto min-h-9 shrink-0 cursor-pointer px-3.5 py-2 text-[11px] print:hidden', 'Imprimir / PDF');
  imprimir.type = 'button';
  imprimir.addEventListener('click', () => window.print());
  topoDoc.append(trilha, imprimir);
  col.append(topoDoc);

  const corpo = renderizar(doc, conteudo);
  // o título vem do próprio Markdown quando ele abre com "# ..." (ex.: "# TEM-001 — Orçamento")
  let h1 = corpo.firstElementChild?.tagName === 'H1' ? corpo.firstElementChild : null;
  if (h1) h1.remove();
  else h1 = el('h1', null, doc.titulo);
  h1.className = 'display mt-4 text-[clamp(40px,5vw,64px)] leading-[0.98] break-words';
  col.append(h1);
  if (doc.fm.resumo) col.append(el('p', 'mt-4 max-w-[62ch] text-xl text-gray-800', doc.fm.resumo));

  const chips = el('div', 'mt-6 flex flex-wrap items-center gap-2');
  const fm = doc.fm;
  const lista = [
    fm.gerado_em && `Gerado em ${dataBr(fm.gerado_em)}`,
    fm.confianca && `Confiança ${fm.confianca}`,
    fm.commit && `Commit ${String(fm.commit).slice(0, 7)}`,
    fm.versao && `Versão ${fm.versao}`,
    Array.isArray(fm.fontes) && fm.fontes.length && `Fontes: ${fm.fontes.join(', ')}`,
  ].filter(Boolean);
  for (const c of lista) chips.append(el('span', 'chip', c));
  col.append(chips);
  corpo.classList.add('mt-10');
  col.append(corpo);

  // anterior / próximo
  const i = conteudo.ordem.indexOf(doc.rel);
  const nav = el('nav', 'mt-16 grid gap-3 border-t border-black/14 pt-6 sm:grid-cols-2');
  nav.setAttribute('aria-label', 'Documentos vizinhos');
  for (const [rel, rotulo, alinhar] of [[conteudo.ordem[i - 1], '← Anterior', ''], [conteudo.ordem[i + 1], 'Próximo →', 'sm:text-right sm:col-start-2']]) {
    if (!rel) continue;
    const a = el('a', `group flex flex-col gap-1 rounded-md p-4 hover:bg-gray-100 ${alinhar}`);
    a.href = hashDe({ tipo: 'doc', rel });
    a.dataset.vistaLink = JSON.stringify({ tipo: 'doc', rel });
    a.append(el('span', 'mono text-[11px] text-gray-800', rotulo), el('span', 'display text-xl leading-tight', conteudo.docs.get(rel).titulo));
    nav.append(a);
  }
  col.append(nav);

  // nesta página
  const h2s = doc.titulos.filter((t) => t.nivel === 2);
  if (h2s.length > 2) {
    const aside = el('aside', 'hidden xl:block print:hidden');
    const box = el('div', 'sticky top-24');
    box.append(el('p', 'mono mb-3 text-[11px] text-gray-800', 'Nesta página'));
    const ul = el('ul', 'flex flex-col border-l border-black/14');
    for (const t of h2s.slice(0, 40)) {
      const li = el('li');
      const a = el('a', 'block py-1.5 pl-4 text-[14px] leading-snug text-gray-800 hover:text-black', t.texto);
      a.href = '#';
      a.dataset.ancora = t.ancora;
      li.append(a);
      ul.append(li);
    }
    box.append(ul);
    aside.append(box);
    grade.append(aside);
  }

  document.title = `${doc.titulo} · ${estado.base.titulo} · BRQ Lightbox`;
  if (v.ancora && rolar) irParaAncora(v.ancora);
  await finalizar(corpo, doc, conteudo, estado.ctx);
  if (v.ancora && rolar) irParaAncora(v.ancora, false);
}

function irParaAncora(ancora, destacar = true) {
  const alvo = document.getElementById(ancora);
  if (!alvo) return;
  alvo.scrollIntoView({ block: 'start' });
  window.scrollBy(0, -88);
  if (destacar) {
    alvo.classList.remove('alvo');
    void alvo.offsetWidth;
    alvo.classList.add('alvo');
  }
}

// ---------------------------------------------------------------- arquivo
async function vistaArquivo(main, v) {
  const { conteudo } = estado;
  const arq = conteudo.arquivos.find((a) => a.rel === v.rel);
  const w = moldura(main, 'max-w-[1080px]');
  if (!arq) {
    w.append(el('p', null, 'Arquivo não encontrado nesta versão.'));
    return;
  }
  const nome = arq.rel.split('/').pop();
  w.append(el('p', 'mono text-[11px] text-gray-800 break-all', arq.rel));
  w.append(el('h1', 'display mt-4 text-[clamp(32px,4vw,52px)] leading-tight break-words', nome));
  w.append(el('p', 'mono mt-3 text-gray-800', `${extensao(nome)} · ${tamanho(arq.size)}`));
  const url = await urlDoArquivo(conteudo, arq.rel, estado.ctx);
  const baixar = el('a', 'btn btn-dark mt-6', 'Baixar o arquivo');
  baixar.href = url;
  baixar.download = nome;
  w.append(baixar);

  const tipo = tipoMime(nome);
  const vis = el('div', 'mt-8');
  if (tipo.startsWith('image/')) {
    const img = el('img', 'max-w-full rounded-md border border-black/14 bg-white');
    img.src = url;
    img.alt = nome;
    vis.append(img);
  } else if (/^(text|application\/json)/.test(tipo) || /\.(txt|csv|json|log|yml|yaml)$/i.test(nome)) {
    let texto = await estado.ctx.porCaminho.get(arq.path).text();
    if (/\.json$/i.test(nome)) { try { texto = JSON.stringify(JSON.parse(texto), null, 2); } catch { /* mantém */ } }
    const pre = el('pre', 'arquivo-texto');
    pre.textContent = texto.length > 300000 ? `${texto.slice(0, 300000)}\n\n… (arquivo grande: baixe para ver tudo)` : texto;
    vis.append(pre);
  } else {
    vis.append(el('p', 'text-gray-800', 'Este tipo de arquivo não tem pré-visualização aqui. Baixe para abrir no programa certo (Excel, por exemplo).'));
  }
  w.append(vis);
  document.title = `${nome} · BRQ Lightbox`;
}

function tamanho(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

// ---------------------------------------------------------------- busca
function vistaBusca(main, v) {
  const w = moldura(main, 'max-w-[980px]');
  const q = v.q || '';
  const res = buscar(estado.conteudo, q);
  w.append(el('p', 'mono text-gray-800', 'Busca'));
  w.append(el('h1', 'display mt-3 text-[clamp(36px,4.4vw,56px)] leading-tight break-words', q ? `“${q}”` : 'Buscar na base'));
  w.append(el('p', 'mt-3 text-gray-800', q ? `${res.length === 60 ? 'Mais de 60' : res.length} ${res.length === 1 ? 'resultado' : 'resultados'} em ${estado.base.titulo}.` : 'Digite um termo ou um ID (por exemplo RN-003).'));
  const ul = el('ul', 'mt-8 border-b border-black/14');
  const termos = normalizar(q).split(/\s+/).filter(Boolean);
  for (const r of res) {
    const li = el('li', 'border-t border-black/14');
    const a = el('a', 'group block py-5');
    const vista = { tipo: 'doc', rel: r.secao.rel, ancora: r.secao.ancora };
    a.href = hashDe(vista);
    a.dataset.vistaLink = JSON.stringify(vista);
    a.append(el('span', 'mono text-[11px] text-gray-800', r.secao.doc.titulo));
    a.append(el('span', 'display mt-1.5 block text-[22px] leading-tight group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4', r.secao.titulo));
    const p = el('p', 'mt-2 text-[15px] leading-relaxed text-gray-800');
    p.append(...destacar(r.trecho, termos));
    a.append(p);
    li.append(a);
    ul.append(li);
  }
  w.append(ul);
}

function destacar(texto, termos) {
  if (!termos.length) return [texto];
  const norm = normalizar(texto);
  const marcas = [];
  for (const t of termos) {
    let i = norm.indexOf(t);
    while (i !== -1) { marcas.push([i, i + t.length]); i = norm.indexOf(t, i + t.length); }
  }
  marcas.sort((a, b) => a[0] - b[0]);
  const saida = [];
  let pos = 0;
  for (const [ini, fim] of marcas) {
    if (ini < pos) continue;
    saida.push(texto.slice(pos, ini));
    saida.push(el('mark', null, texto.slice(ini, fim)));
    pos = fim;
  }
  saida.push(texto.slice(pos));
  return saida;
}

// ---------------------------------------------------------------- mudanças entre versões
function vistaMudancas(main) {
  const w = moldura(main, 'max-w-[980px]');
  const ant = versaoAnterior();
  if (!ant) { w.append(el('p', null, 'Esta é a primeira versão: não há com o que comparar.')); return; }
  const dif = compararVersoes(conteudoDaVersao(ant), estado.conteudo);
  w.append(el('p', 'mono text-gray-800', `${estado.base.nome} · ${ant} → ${estado.versaoId}`));
  w.append(el('h1', 'display mt-3 text-[clamp(36px,4.4vw,56px)] leading-tight', `O que mudou desde ${ant}`));
  w.append(el('p', 'mt-3 max-w-[62ch] text-gray-800', 'Comparação feita aqui no navegador entre as duas versões seladas: IDs que entraram ou saíram e documentos novos, alterados ou removidos.'));

  const bloco = (titulo, itens, desenhar) => {
    w.append(el('h2', 'mono mt-12 mb-3 text-gray-800', `${titulo} (${itens.length})`));
    if (!itens.length) { w.append(el('p', 'text-gray-800', 'Nenhum.')); return; }
    const caixa = el('div', 'flex flex-wrap gap-2');
    itens.forEach((x) => caixa.append(desenhar(x)));
    w.append(caixa);
  };
  const chipId = (id) => {
    const def = estado.conteudo.ids.get(id);
    const b = el('button', 'idref', id);
    b.type = 'button';
    b.dataset.id = id;
    if (def) b.title = def.titulo;
    return b;
  };
  const linkDoc = (rel) => {
    const a = el('a', 'chip hover:bg-black hover:text-white', estado.conteudo.docs.get(rel)?.titulo || rel);
    a.href = hashDe({ tipo: 'doc', rel });
    a.dataset.vistaLink = JSON.stringify({ tipo: 'doc', rel });
    return a;
  };
  bloco('IDs novos', dif.idsNovos, chipId);
  bloco('IDs que saíram', dif.idsRemovidos, (id) => el('span', 'idref idref-ausente', id));
  bloco('Documentos novos', dif.novos, linkDoc);
  bloco('Documentos alterados', dif.alterados, linkDoc);
  bloco('Documentos removidos', dif.removidos, (rel) => el('span', 'chip', rel));
}

// ================================================================ gaveta (definição de um ID)
function abrirId(id, modo = 'novo') {
  const entrada = estado.conteudo.ids.get(id);
  if (!entrada) { avisar(`${id} não é definido nesta base.`); return; }
  const g = estado.gaveta;
  if (modo === 'empilhar' && g.atual && g.atual !== id) g.pilha.push(g.atual);
  if (modo === 'novo') g.pilha = [];
  g.atual = id;

  $('#gaveta-tipo').textContent = `${NOMES_PREFIXO[id.split('-')[0]] || 'ID'}`;
  tituloComSeveridade($('#gaveta-titulo'), entrada.titulo && entrada.titulo !== id ? `${id} · ${entrada.titulo}` : id);
  $('#gaveta-origem').textContent = `Definido em ${entrada.doc.titulo}`;
  const corpo = $('#gaveta-corpo');
  const trecho = trechoDoId(entrada, estado.conteudo);
  // o título já está no topo da gaveta
  const primeiro = trecho.firstElementChild;
  if (primeiro && /^H[1-6]$/.test(primeiro.tagName)) primeiro.remove();
  corpo.replaceChildren(trecho);
  finalizar(trecho, entrada.doc, estado.conteudo, estado.ctx);
  $('[data-acao="gaveta-voltar"]').hidden = !g.pilha.length;

  const gaveta = $('#gaveta');
  gaveta.classList.remove('translate-x-full');
  gaveta.removeAttribute('inert');
  gaveta.setAttribute('aria-hidden', 'false');
  gaveta.querySelector('.overflow-y-auto').scrollTop = 0;
  $('[data-acao="gaveta-fechar"]').focus({ preventScroll: true });
}

function tituloComSeveridade(alvo, texto) {
  const m = texto.match(/\[(CRÍTICA|CRITICA|ALTA|MÉDIA|MEDIA|BAIXA)\]\s*/i);
  if (!m) { alvo.textContent = texto; return; }
  const sev = el('span', `sev sev-${normalizar(m[1])}`, m[1].toUpperCase());
  alvo.replaceChildren(texto.slice(0, m.index), sev, ' ', texto.slice(m.index + m[0].length));
}

function fecharGaveta() {
  const gaveta = $('#gaveta');
  if (!gaveta) return;
  const estavaAberta = gaveta.getAttribute('aria-hidden') === 'false';
  gaveta.classList.add('translate-x-full');
  gaveta.setAttribute('inert', '');
  gaveta.setAttribute('aria-hidden', 'true');
  estado.gaveta = { pilha: [] };
  if (estavaAberta && estado.ultimoFoco && document.contains(estado.ultimoFoco)) estado.ultimoFoco.focus({ preventScroll: true });
}

// ================================================================ menu (celular)
function abrirMenu() {
  $('#lateral').classList.remove('-translate-x-full');
  $('#veu').classList.remove('hidden');
  $('[data-acao="menu"]').setAttribute('aria-expanded', 'true');
}
function fecharMenu() {
  $('#lateral').classList.add('-translate-x-full');
  $('#veu').classList.add('hidden');
  $('[data-acao="menu"]')?.setAttribute('aria-expanded', 'false');
}

// ================================================================ utilidades
function mostrar(sel, sim) {
  const n = $(sel);
  n.classList.toggle('hidden', !sim);
  n.classList.toggle('grid', sim);
}

let temporizadorAviso;
function avisar(msg) {
  const a = $('#aviso');
  a.textContent = msg;
  a.classList.remove('hidden');
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => a.classList.add('hidden'), 5200);
}

function dataBr(iso) {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!m) return String(iso);
  return `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}`;
}

// ================================================================ eventos
function ligarEventos() {
  // cliques: IDs, links internos, ações
  document.addEventListener('click', (e) => {
    const alvo = e.target.closest('[data-id], [data-doc], [data-arquivo], [data-ancora], [data-vista], [data-vista-link], [data-acao], [data-exemplo]');
    if (!alvo) return;
    if (alvo.dataset.exemplo) {
      abrir(() => lerExemplo(alvo.dataset.exemplo));
      return;
    }
    if (alvo.dataset.acao) {
      const acao = alvo.dataset.acao;
      const acoes = {
        'escolher-pasta': () => $('#inPasta').click(),
        'escolher-zip': () => $('#inZip').click(),
        trocar: () => $('#inPasta').click(),
        menu: () => abrirMenu(),
        'fechar-tudo': () => { fecharMenu(); fecharGaveta(); },
        'gaveta-fechar': () => fecharGaveta(),
        'gaveta-voltar': () => {
          const anterior = estado.gaveta.pilha.pop();
          if (anterior) abrirId(anterior, 'voltar');
        },
        'gaveta-abrir': () => {
          const ent = estado.conteudo.ids.get(estado.gaveta.atual);
          if (!ent) return;
          fecharGaveta();
          navegar({ tipo: 'doc', rel: ent.rel, ancora: ent.ancora });
        },
        inicio: null,
      };
      if (acoes[acao]) { e.preventDefault(); acoes[acao](); }
      return;
    }
    e.preventDefault();
    const dentroDaGaveta = !!alvo.closest('#gaveta');
    if (alvo.dataset.id) {
      if (!dentroDaGaveta) estado.ultimoFoco = alvo;
      abrirId(alvo.dataset.id, dentroDaGaveta ? 'empilhar' : 'novo');
    } else if (alvo.dataset.doc) {
      if (dentroDaGaveta) fecharGaveta();
      navegar({ tipo: 'doc', rel: alvo.dataset.doc, ancora: alvo.dataset.ancora || '' });
    } else if (alvo.dataset.arquivo) {
      if (dentroDaGaveta) fecharGaveta();
      navegar({ tipo: 'arquivo', rel: alvo.dataset.arquivo });
    } else if (alvo.dataset.vista || alvo.dataset.vistaLink) {
      navegar(JSON.parse(alvo.dataset.vista || alvo.dataset.vistaLink));
    } else if (alvo.dataset.ancora) {
      irParaAncora(alvo.dataset.ancora);
      if (estado.vista.tipo === 'doc') mudarHash(hashDe({ ...estado.vista, ancora: alvo.dataset.ancora }), true);
    }
  });

  // seletores do topo
  $('#selBase').addEventListener('change', (e) => selecionarBase(e.target.value));
  $('#selVersao').addEventListener('change', (e) => {
    const vista = estado.vista.tipo === 'doc' ? { tipo: 'doc', rel: estado.vista.rel } : { tipo: 'painel' };
    selecionarBase(estado.base.chave, e.target.value, { vista });
    if (vista.tipo === 'doc' && !estado.conteudo.docs.has(vista.rel)) navegar({ tipo: 'painel' }, { substituir: true });
  });

  // busca: ID exato abre a definição; texto mostra os resultados
  let espera;
  const busca = $('#busca');
  busca.addEventListener('input', () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      const q = busca.value.trim();
      if (q.length >= 2) navegar({ tipo: 'busca', q }, { substituir: estado.vista.tipo === 'busca', rolar: false });
    }, 180);
  });
  $('#formBusca').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = busca.value.trim();
    const id = q.toUpperCase();
    if (estado.conteudo.ids.has(id)) { estado.ultimoFoco = busca; abrirId(id); return; }
    if (q) navegar({ tipo: 'busca', q });
  });

  // teclado
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if ($('#gaveta').getAttribute('aria-hidden') === 'false') fecharGaveta();
      else fecharMenu();
    }
    const digitando = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if (e.key === '/' && !digitando && !$('#leitor').hidden) {
      e.preventDefault();
      busca.focus();
      busca.select();
    }
  });

  // escolher pasta ou .zip
  $('#inPasta').addEventListener('change', (e) => { const f = e.target.files; abrir(() => lerLista(f)); e.target.value = ''; });
  $('#inZip').addEventListener('change', (e) => { const f = e.target.files; abrir(() => lerLista(f)); e.target.value = ''; });

  // arrastar e soltar em qualquer lugar da página
  let profundidade = 0;
  const sob = $('#sobreposicao');
  const temArquivos = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!temArquivos(e)) return;
    e.preventDefault();
    profundidade += 1;
    sob.classList.remove('hidden');
    sob.classList.add('grid');
  });
  window.addEventListener('dragover', (e) => { if (temArquivos(e)) e.preventDefault(); });
  window.addEventListener('dragleave', () => {
    profundidade = Math.max(0, profundidade - 1);
    if (!profundidade) { sob.classList.add('hidden'); sob.classList.remove('grid'); }
  });
  window.addEventListener('drop', (e) => {
    if (!temArquivos(e)) return;
    e.preventDefault();
    profundidade = 0;
    sob.classList.add('hidden');
    sob.classList.remove('grid');
    const dt = e.dataTransfer;
    // as entradas precisam ser lidas agora, antes do evento terminar
    const pronto = lerArrastados(dt);
    abrir(() => pronto);
  });
}

ligarEventos();
