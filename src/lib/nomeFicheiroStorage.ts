/**
 * Nome de ficheiro aceite como caminho no Storage da Supabase, que recusa
 * acentos, "º" e travessões ("Invalid key"). O nome original continua a ser o
 * que se mostra (`nome_ficheiro`).
 */
export function nomeFicheiroStorage(nome: string): string {
  const limpo = (texto: string) =>
    texto
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');

  const ponto = nome.lastIndexOf('.');
  const base = limpo(ponto > 0 ? nome.slice(0, ponto) : nome).slice(0, 100) || 'ficheiro';
  const extensao = ponto > 0 ? limpo(nome.slice(ponto + 1)).toLowerCase() : '';
  return extensao ? `${base}.${extensao}` : base;
}
