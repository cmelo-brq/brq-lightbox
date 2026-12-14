// Leitura dos arquivos: pasta arrastada, pasta escolhida, .zip ou exemplo.
// Tudo acontece no navegador; nenhum arquivo é enviado para lugar nenhum.
import { unzipSync } from '../vendor/fflate.js';

const IGNORAR = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|__MACOSX)(\/|$)|(^|\/)~\$/i;
const decoder = new TextDecoder('utf-8');

// Uma entrada: caminho com "/" e leitura sob demanda.
function entradaDeArquivo(path, file) {
  return {
    path,
    size: file.size,
    text: () => file.text(),
    blob: () => Promise.resolve(file),
  };
}

function entradaDeBytes(path, bytes) {
  return {
    path,
    size: bytes.length,
    text: () => Promise.resolve(decoder.decode(bytes)),
    blob: () => Promise.resolve(new Blob([bytes], { type: tipoMime(path) })),
  };
}

export function tipoMime(path) {
  const ext = path.split('.').pop().toLowerCase();
  return {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    svg: 'image/svg+xml', md: 'text/markdown', txt: 'text/plain', json: 'application/json', csv: 'text/csv',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf',
  }[ext] || 'application/octet-stream';
}

function limpar(path) {
  return path.replace(/\\/g, '/').replace(/^\/+/, '');
}

function filtrar(entradas) {
  return entradas.filter((e) => e.path && !IGNORAR.test(e.path) && !e.path.endsWith('/'));
}

// .zip -> entradas
export async function lerZip(fileOuBlob, nome = 'base.zip') {
  const bytes = new Uint8Array(await fileOuBlob.arrayBuffer());
  let arquivos;
  try {
    arquivos = unzipSync(bytes);
  } catch (err) {
    throw new Error(`Não consegui abrir o arquivo ${nome}. Ele é um .zip válido?`);
  }
  return filtrar(Object.entries(arquivos).map(([p, b]) => entradaDeBytes(limpar(p), b)));
}

// <input type="file" webkitdirectory> ou <input type="file"> com vários arquivos
export async function lerLista(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 1 && /\.zip$/i.test(files[0].name)) return lerZip(files[0], files[0].name);
  return filtrar(files.map((f) => entradaDeArquivo(limpar(f.webkitRelativePath || f.name), f)));
}

// Arrastar e soltar (pastas inteiras ou um .zip)
export async function lerArrastados(dataTransfer) {
  const itens = Array.from(dataTransfer.items || []);
  const raizes = itens
    .filter((i) => i.kind === 'file')
    .map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null))
    .filter(Boolean);

  if (!raizes.length) return lerLista(dataTransfer.files);

  const saida = [];
  for (const raiz of raizes) {
    if (raiz.isFile && /\.zip$/i.test(raiz.name)) {
      const file = await new Promise((ok, erro) => raiz.file(ok, erro));
      saida.push(...(await lerZip(file, file.name)));
    } else {
      await percorrer(raiz, '', saida);
    }
  }
  return filtrar(saida);
}

async function percorrer(entry, prefixo, saida) {
  const caminho = prefixo ? `${prefixo}/${entry.name}` : entry.name;
  if (IGNORAR.test(caminho)) return;
  if (entry.isFile) {
    const file = await new Promise((ok, erro) => entry.file(ok, erro));
    saida.push(entradaDeArquivo(caminho, file));
    return;
  }
  const leitor = entry.createReader();
  // readEntries devolve em lotes: ler até vir vazio
  for (;;) {
    const lote = await new Promise((ok, erro) => leitor.readEntries(ok, erro));
    if (!lote.length) break;
    for (const filho of lote) await percorrer(filho, caminho, saida);
  }
}

// Exemplo hospedado junto com o app: exemplos/*.json (arquivos da base num JSON) ou exemplos/*.zip
export async function lerExemplo(url) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('Não consegui carregar o exemplo.');
  if (!/\.json$/i.test(url)) return lerZip(await resp.blob(), url.split('/').pop());
  const { arquivos = {} } = await resp.json();
  const encoder = new TextEncoder();
  return filtrar(Object.entries(arquivos).map(([path, a]) => {
    const bytes = a.base64 != null
      ? Uint8Array.from(atob(a.base64), (c) => c.charCodeAt(0))
      : encoder.encode(a.texto || '');
    return entradaDeBytes(limpar(path), bytes);
  }));
}
