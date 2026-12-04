// Tipos e utilitários de imagem/trecho compartilhados pela pesquisa.

export interface Trecho {
  titulo: string;
  url: string;
  conteudo: string;
}

/** Imagem da pesquisa. A descrição vira o texto alternativo; a URL não vai para o modelo. */
export interface Imagem {
  url: string;
  descricao: string;
}

function imagemHttps(url: string): boolean {
  return url.startsWith('https://') && url.length <= 500;
}

/** No máximo 4 imagens https. A descrição fica em 200 caracteres. */
export function filtrarImagens(lista: unknown): Imagem[] {
  if (!Array.isArray(lista)) return [];
  const out: Imagem[] = [];
  const vistas = new Set<string>();
  for (const item of lista) {
    if (out.length >= 4) break;
    if (!item || typeof item !== 'object') continue;
    const bruto = item as { url?: unknown; description?: unknown; descricao?: unknown };
    const url = typeof bruto.url === 'string' ? bruto.url.trim() : '';
    if (!imagemHttps(url) || vistas.has(url)) continue;
    vistas.add(url);
    const texto = typeof bruto.descricao === 'string' ? bruto.descricao
      : typeof bruto.description === 'string' ? bruto.description : '';
    out.push({ url, descricao: texto.slice(0, 200) });
  }
  return out;
}
