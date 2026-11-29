// Conexão Google (Fase 4 · etapa 4): OAuth do Gmail.
// O botão do topo saiu; a conversa chama `abrirConexaoGoogle` quando a ferramenta devolve a URL.
import { invoke } from '@tauri-apps/api/core';
import { jarvis } from './jarvis';

/** Abre a página do Google no navegador (URL do `google_conectar?acao=iniciar`). */
export async function abrirConexaoGoogle(url: string): Promise<void> {
  const alvo = url.trim();
  if (!alvo.startsWith('https://')) throw new Error('URL do Google inválida.');
  await invoke('abrir_link', { url: alvo });
}

/** Pede a URL ao servidor e abre no navegador (atalho se a ferramenta já não trouxe a URL). */
export async function iniciarEAbrirGoogle(): Promise<void> {
  const url = await jarvis.conexoes.iniciarGoogle();
  await abrirConexaoGoogle(url);
}
