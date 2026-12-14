// Reconhece bases X-Ray e Knowledge Builder, monta o índice de IDs e a busca.

export const PREFIXOS = [
  'MOD', 'CMP', 'ENT', 'API', 'INT', 'RN', 'FLX', 'JOB', 'CTL', 'SEG', 'QLD', 'DEP', 'DOC', 'DIV', 'EVD', 'LAC',
  'FNT', 'TEM', 'TER', 'NUM', 'EVT', 'TAB', 'IMG', 'DGR', 'CNF', 'BXI',
];
export const RE_ID = new RegExp(`\\b(${PREFIXOS.join('|')})-(\\d{3,4})\\b`, 'g');
const RE_ID_INICIO = new RegExp(`^\\s*((?:${PREFIXOS.join('|')})-\\d{3,4})\\b`);

export const NOMES_PREFIXO = {
  MOD: 'Módulos', CMP: 'Componentes', ENT: 'Entidades', API: 'Pontos expostos', INT: 'Integrações',
  RN: 'Regras de negócio', FLX: 'Fluxos', JOB: 'Processos automáticos', CTL: 'Controles de segurança',
  SEG: 'Achados de segurança', QLD: 'Achados de qualidade', DEP: 'Dependências', DOC: 'Documentos',
  DIV: 'Divergências', EVD: 'Evidências', LAC: 'Lacunas', FNT: 'Fontes', TEM: 'Temas', TER: 'Termos',
  NUM: 'Números', EVT: 'Eventos', TAB: 'Tabelas', IMG: 'Imagens', DGR: 'Diagramas', CNF: 'Conflitos',
  BXI: 'Bases importadas',
};

// ---------------------------------------------------------------- frontmatter
export function separarFrontmatter(texto) {
  const t = texto.replace(/^﻿/, '');
  const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { fm: {}, corpo: t };
  const fm = {};
  for (const linha of m[1].split(/\r?\n/)) {
    const kv = linha.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*(#.*)?$/);
    if (!kv) continue;
    const [, chave, bruto] = kv;
    fm[chave] = valorYaml(bruto);
  }
  return { fm, corpo: t.slice(m[0].length) };
}

function valorYaml(bruto) {
  if (!bruto) return '';
  if (bruto.startsWith('[') || bruto.startsWith('"')) {
    try { return JSON.parse(bruto); } catch { /* segue */ }
  }
  if (bruto.startsWith('[')) {
    return bruto.slice(1, -1).split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
  }
  return bruto.replace(/^'|'$/g, '');
}

// "NUM-001..NUM-084" -> NUM-001, NUM-002, ...
function expandirIds(lista) {
  const saida = [];
  for (const item of [].concat(lista || [])) {
    const faixa = String(item).match(/^([A-Z]+)-(\d+)\s*\.\.\s*\1-(\d+)$/);
    if (faixa) {
      const [, p, a, b] = faixa;
      const largura = a.length;
      for (let n = +a; n <= +b && n - +a < 5000; n += 1) saida.push(`${p}-${String(n).padStart(largura, '0')}`);
    } else if (/^[A-Z]+-\d+$/.test(item)) {
      saida.push(item);
    }
  }
  return saida;
}

export function slug(texto) {
  return texto
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'secao';
}

export function normalizar(texto) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// ---------------------------------------------------------------- reconhecimento
// Recebe as entradas lidas e devolve a lista de bases encontradas.
export async function reconhecer(entradas) {
  const porCaminho = new Map(entradas.map((e) => [e.path, e]));
  // lê todos os .md e .json pequenos de uma vez (necessário para índice e busca)
  const textos = new Map();
  await Promise.all(entradas.map(async (e) => {
    if (/\.(md|json)$/i.test(e.path) && e.size < 15 * 1024 * 1024) textos.set(e.path, await e.text());
  }));

  const leias = entradas.map((e) => e.path).filter((p) => /(^|\/)00-LEIA-PRIMEIRO\.md$/i.test(p));
  const bases = [];
  const kbPorRaiz = new Map();

  for (const leia of leias) {
    const dir = leia.includes('/') ? leia.slice(0, leia.lastIndexOf('/')) : '';
    const { fm } = separarFrontmatter(textos.get(leia) || '');
    const pasta = dir.split('/').pop() || 'base';
    const importada = /(^|\/)importadas\//.test(dir);
    const ehKb = fm.kb_versao || (/^v\d{3}$/.test(pasta) && !fm.xray_versao);

    if (ehKb) {
      const raiz = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '';
      const nomeKb = fm.base || raiz.split('/').pop() || 'kb';
      if (!kbPorRaiz.has(raiz)) {
        const regTexto = textos.get(raiz ? `${raiz}/versoes.json` : 'versoes.json');
        let registro = null;
        try { registro = regTexto ? JSON.parse(regTexto) : null; } catch { registro = null; }
        const base = { tipo: 'kb', nome: nomeKb, titulo: nomeKb, raizBase: raiz, importada, versoes: [], registro };
        kbPorRaiz.set(raiz, base);
        bases.push(base);
      }
      kbPorRaiz.get(raiz).versoes.push({ id: fm.versao || pasta, raiz: dir });
    } else {
      const tipo = fm.xray_versao || /^xray-/i.test(pasta) ? 'xray' : 'md';
      bases.push({
        tipo, nome: pasta, titulo: fm.sistema || pasta, raizBase: dir, importada,
        versoes: [{ id: null, raiz: dir }],
      });
    }
  }

  // nenhuma porta de entrada: mostra os .md que houver
  if (!bases.length && entradas.some((e) => /\.md$/i.test(e.path))) {
    const raiz = prefixoComum(entradas.map((e) => e.path));
    bases.push({ tipo: 'md', nome: raiz.split('/').pop() || 'arquivos', titulo: raiz.split('/').pop() || 'Arquivos', raizBase: raiz, importada: false, versoes: [{ id: null, raiz }] });
  }

  for (const b of bases) {
    b.versoes.sort((a, c) => String(a.id).localeCompare(String(c.id)));
    b.atual = b.registro?.atual && b.versoes.some((v) => v.id === b.registro.atual)
      ? b.registro.atual
      : b.versoes[b.versoes.length - 1].id;
    b.chave = `${b.tipo}:${b.raizBase}`;
  }
  // bases importadas por último
  bases.sort((a, c) => Number(a.importada) - Number(c.importada));
  return { bases, porCaminho, textos };
}

function prefixoComum(caminhos) {
  if (!caminhos.length) return '';
  const partes = caminhos[0].split('/').slice(0, -1);
  let n = partes.length;
  for (const c of caminhos) {
    const p = c.split('/');
    let i = 0;
    while (i < n && p[i] === partes[i]) i += 1;
    n = i;
  }
  return partes.slice(0, n).join('/');
}

// ---------------------------------------------------------------- conteúdo de uma versão
// Documentos, arquivos, IDs e seções de busca de uma versão (ou da base inteira, no X-Ray).
export function montarVersao(base, versaoId, ctx) {
  const versao = base.versoes.find((v) => v.id === versaoId) || base.versoes[0];
  const raiz = versao.raiz;
  const pref = raiz ? `${raiz}/` : '';
  const docs = new Map();
  const arquivos = [];

  for (const [path, entrada] of ctx.porCaminho) {
    if (raiz && !path.startsWith(pref)) continue;
    const rel = path.slice(pref.length);
    // dentro de uma KB, bases importadas também são abertas como base própria; continuam navegáveis aqui
    if (/\.md$/i.test(rel) && ctx.textos.has(path)) {
      docs.set(rel, criarDoc(rel, path, ctx.textos.get(path)));
    } else {
      arquivos.push({ rel, path, size: entrada.size });
    }
  }

  // arquivos da raiz da KB (VERSOES.md, versoes.json)
  if (base.tipo === 'kb' && base.raizBase !== raiz) {
    const prefBase = base.raizBase ? `${base.raizBase}/` : '';
    for (const nome of ['VERSOES.md', 'versoes.json']) {
      const path = prefBase + nome;
      if (!ctx.porCaminho.has(path)) continue;
      const rel = `../${nome}`;
      if (nome.endsWith('.md') && ctx.textos.has(path)) docs.set(rel, criarDoc(rel, path, ctx.textos.get(path)));
      else arquivos.push({ rel, path, size: ctx.porCaminho.get(path).size });
    }
  }

  arquivos.sort((a, b) => a.rel.localeCompare(b.rel));
  const ordem = ordenarDocs([...docs.keys()]);
  const ids = indexarIds(ordem.map((r) => docs.get(r)));
  const secoes = ordem.flatMap((r) => docs.get(r).secoes);
  return { base, versao, raiz, docs, ordem, arquivos, ids, secoes };
}

function criarDoc(rel, path, texto) {
  const { fm, corpo } = separarFrontmatter(texto);
  const h1 = corpo.match(/^#\s+(.+)$/m);
  const nomeArquivo = rel.split('/').pop().replace(/\.md$/i, '');
  const titulo = (fm.titulo && String(fm.titulo)) || (h1 ? h1[1].trim() : nomeArquivo);
  const doc = { rel, path, fm, corpo, titulo, nomeArquivo, titulos: [], secoes: [] };
  extrairEstrutura(doc);
  return doc;
}

// Títulos (com âncoras estáveis) e seções para a busca
function extrairEstrutura(doc) {
  const linhas = doc.corpo.split(/\r?\n/);
  const usados = new Set();
  let emCodigo = false;
  let atual = { titulo: doc.titulo, ancora: '', nivel: 1, linhas: [] };
  const secoes = [atual];
  for (const linha of linhas) {
    if (/^\s*(```|~~~)/.test(linha)) emCodigo = !emCodigo;
    const m = !emCodigo && linha.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) {
      const texto = m[2].replace(/[*_`]/g, '').trim();
      const ancora = ancoraUnica(texto, usados);
      doc.titulos.push({ nivel: m[1].length, texto, ancora });
      atual = { titulo: texto, ancora, nivel: m[1].length, linhas: [] };
      secoes.push(atual);
    } else {
      atual.linhas.push(linha);
    }
  }
  doc.secoes = secoes
    .map((s) => ({ rel: doc.rel, doc, titulo: s.titulo, ancora: s.ancora, texto: limparMarkdown(s.linhas.join('\n')) }))
    .filter((s) => s.texto.trim() || s.ancora);
  for (const s of doc.secoes) s.norm = normalizar(`${s.titulo}\n${s.texto}`);
}

export function ancoraUnica(texto, usados) {
  const id = texto.match(RE_ID_INICIO);
  let base = id ? id[1] : slug(texto);
  let ancora = base;
  let n = 2;
  while (usados.has(ancora)) { ancora = `${base}-${n}`; n += 1; }
  usados.add(ancora);
  return ancora;
}

function limparMarkdown(md) {
  return md
    .replace(/^\s*\|?[-:| ]+\|?\s*$/gm, '')
    .replace(/[|*`>#]/g, ' ')
    .replace(/(^|\s)_+|_+(\s|$)/g, '$1$2')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

// Ordem de leitura: arquivos numerados, depois pastas conhecidas, depois o resto
function ordenarDocs(rels) {
  const peso = (r) => {
    if (r.startsWith('../')) return [9, r];
    if (!r.includes('/')) return [/^\d/.test(r) ? 0 : 1, r];
    const pasta = r.split('/')[0];
    const ordem = { modulos: 2, temas: 3, fontes: 4, importadas: 6, _apoio: 8 };
    return [ordem[pasta] ?? 5, r];
  };
  return rels.sort((a, b) => {
    const [pa, ra] = peso(a);
    const [pb, rb] = peso(b);
    return pa - pb || ra.localeCompare(rb, 'pt-BR', { numeric: true });
  });
}

// ---------------------------------------------------------------- índice de IDs
// Prioridade: título que começa pelo ID > linha de tabela no arquivo dono (frontmatter ids)
// > o próprio arquivo dono > linha de tabela "ID" em qualquer arquivo.
function indexarIds(docs) {
  const ids = new Map();
  const porTabela = new Map();
  const dono = new Map();

  for (const doc of docs) {
    if (doc.rel.startsWith('importadas/')) continue; // os IDs da base importada pertencem a ela
    for (const id of expandirIds(doc.fm.ids)) if (!dono.has(id)) dono.set(id, doc);
    for (const t of doc.titulos) {
      const m = t.texto.match(RE_ID_INICIO);
      if (m && !ids.has(m[1])) {
        ids.set(m[1], { id: m[1], rel: doc.rel, ancora: t.ancora, titulo: limparTitulo(t.texto, m[1]), tipo: 'titulo', doc });
      }
    }
    for (const linha of linhasDeTabelaComId(doc.corpo)) {
      if (!porTabela.has(linha.id)) porTabela.set(linha.id, []);
      porTabela.get(linha.id).push({ ...linha, doc });
    }
  }

  for (const [id, linhas] of porTabela) {
    if (ids.has(id)) continue;
    const docDono = dono.get(id);
    const doDono = docDono && linhas.find((l) => l.doc === docDono);
    if (doDono) ids.set(id, entradaLinha(id, doDono));
  }
  for (const [id, doc] of dono) {
    if (!ids.has(id)) ids.set(id, { id, rel: doc.rel, ancora: '', titulo: doc.titulo, tipo: 'arquivo', doc });
  }
  for (const [id, linhas] of porTabela) {
    if (!ids.has(id)) ids.set(id, entradaLinha(id, linhas[0]));
  }
  return ids;
}

function entradaLinha(id, l) {
  return { id, rel: l.doc.rel, ancora: id, titulo: l.titulo, tipo: 'linha', doc: l.doc, cabecalho: l.cabecalho, celulas: l.celulas };
}

function limparTitulo(texto, id) {
  return texto.replace(id, '').replace(/^[\s—–:-]+/, '').trim() || id;
}

function celulasDe(linha) {
  return linha.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
}

function linhasDeTabelaComId(md) {
  const saida = [];
  const linhas = md.split(/\r?\n/);
  for (let i = 0; i < linhas.length - 1; i += 1) {
    if (!/^\s*\|/.test(linhas[i]) || !/^\s*\|?\s*:?-{3,}/.test(linhas[i + 1])) continue;
    const cabecalho = celulasDe(linhas[i]);
    if (!/^id$/i.test(cabecalho[0] || '')) continue;
    for (let j = i + 2; j < linhas.length && /^\s*\|/.test(linhas[j]); j += 1) {
      const celulas = celulasDe(linhas[j]);
      const m = (celulas[0] || '').replace(/[*`]/g, '').match(/^([A-Z]+-\d{3,4})$/);
      if (m) {
        const titulo = (celulas[1] || '').replace(/[*`]/g, '');
        saida.push({ id: m[1], titulo: titulo || m[1], cabecalho, celulas });
      }
    }
  }
  return saida;
}

// ---------------------------------------------------------------- busca
export function buscar(conteudo, consulta, limite = 60) {
  const termos = normalizar(consulta).split(/\s+/).filter((t) => t.length > 1 || /\d/.test(t));
  if (!termos.length) return [];
  const resultados = [];
  for (const s of conteudo.secoes) {
    let pontos = 0;
    let ok = true;
    for (const t of termos) {
      const n = contar(s.norm, t);
      if (!n) { ok = false; break; }
      pontos += Math.min(n, 10) + (normalizar(s.titulo).includes(t) ? 8 : 0);
    }
    if (ok) resultados.push({ secao: s, pontos });
  }
  resultados.sort((a, b) => b.pontos - a.pontos);
  return resultados.slice(0, limite).map((r) => ({ ...r, trecho: trecho(r.secao.texto, termos) }));
}

function contar(texto, termo) {
  let n = 0;
  let i = texto.indexOf(termo);
  while (i !== -1 && n < 50) { n += 1; i = texto.indexOf(termo, i + termo.length); }
  return n;
}

function trecho(texto, termos) {
  const norm = normalizar(texto);
  let pos = -1;
  for (const t of termos) { pos = norm.indexOf(t); if (pos !== -1) break; }
  const ini = Math.max(0, pos - 80);
  const fim = Math.min(texto.length, (pos === -1 ? 0 : pos) + 180);
  return (ini > 0 ? '… ' : '') + texto.slice(ini, fim).replace(/\s+/g, ' ').trim() + (fim < texto.length ? ' …' : '');
}

// ---------------------------------------------------------------- números do painel
export function contarPorPrefixo(ids) {
  const c = {};
  for (const id of ids.keys()) {
    const p = id.split('-')[0];
    c[p] = (c[p] || 0) + 1;
  }
  return c;
}

export function severidades(conteudo) {
  const c = { 'CRÍTICA': 0, ALTA: 0, 'MÉDIA': 0, BAIXA: 0 };
  for (const [id, e] of conteudo.ids) {
    if (!id.startsWith('SEG-') || e.tipo !== 'titulo') continue;
    const t = e.doc.titulos.find((x) => x.ancora === e.ancora);
    const m = t && normalizar(t.texto).match(/\[(critica|alta|media|baixa)\]/);
    if (!m) continue;
    c[{ critica: 'CRÍTICA', alta: 'ALTA', media: 'MÉDIA', baixa: 'BAIXA' }[m[1]]] += 1;
  }
  return c;
}

// Diferenças entre duas versões de uma KB
export function compararVersoes(antes, depois) {
  const arquivosAntes = new Map([...antes.docs].map(([r, d]) => [r, d.corpo]));
  const arquivosDepois = new Map([...depois.docs].map(([r, d]) => [r, d.corpo]));
  const semCabecalho = (txt) => txt.replace(/@v\d{3}/g, '@vNNN');
  const novos = [];
  const removidos = [];
  const alterados = [];
  for (const [r, txt] of arquivosDepois) {
    if (r.startsWith('../')) continue;
    if (!arquivosAntes.has(r)) novos.push(r);
    else if (semCabecalho(arquivosAntes.get(r)) !== semCabecalho(txt)) alterados.push(r);
  }
  for (const r of arquivosAntes.keys()) if (!r.startsWith('../') && !arquivosDepois.has(r)) removidos.push(r);
  const idsNovos = [...depois.ids.keys()].filter((id) => !antes.ids.has(id)).sort();
  const idsRemovidos = [...antes.ids.keys()].filter((id) => !depois.ids.has(id)).sort();
  return { novos, removidos, alterados, idsNovos, idsRemovidos };
}
