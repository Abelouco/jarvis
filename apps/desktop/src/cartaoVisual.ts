/** Cor e mini cartão da aba Finanças. Sem DOM, para o teste conferir a string. */

export function gradienteDoCartao(hex: string): string {
  const cor = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#1d4ed8';
  return `linear-gradient(145deg, color-mix(in srgb, ${cor} 78%, white) 0%, ${cor} 48%, color-mix(in srgb, ${cor} 42%, black) 100%)`;
}

function corDoCartao(c: string | null | undefined): string {
  return c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : '#1d4ed8';
}

function estiloFosco(cor: string): string {
  return cor.toLowerCase() === '#1c1c1e' ? 'border:1px solid rgba(255,255,255,.72);' : '';
}

/** Mini cartão 32×22: gradiente da cor e a bandeira por cima. */
export function htmlMiniCartao(conta: { color?: string | null }, bandeiraUrl = ''): string {
  const cor = corDoCartao(conta.color);
  const img = bandeiraUrl ? `<img alt="" src="${bandeiraUrl}" />` : '';
  const fosco = cor.toLowerCase() === '#1c1c1e' ? ' fn-mini-fosco' : '';
  return `<span class="fn-mini${fosco}" style="background:${gradienteDoCartao(cor)};${estiloFosco(cor)}">${img}</span>`;
}

/** Bolinha da cor do cartão nos menus. */
export function htmlBolinhaCartao(conta: { color?: string | null }): string {
  const cor = corDoCartao(conta.color);
  const fosco = cor.toLowerCase() === '#1c1c1e' ? ' fn-mini-fosco' : '';
  return `<span class="fn-bolinha${fosco}" style="background:${gradienteDoCartao(cor)};${estiloFosco(cor)}"></span>`;
}
