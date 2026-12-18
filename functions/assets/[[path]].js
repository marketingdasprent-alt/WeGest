// Cloudflare Pages: wegest.pt/assets/* (ficheiros do site, com o nome da versão).
// Sem isto, um ficheiro que não existe (de uma versão antiga, ou de uma nova que
// ainda não chegou a todos os servidores logo depois de publicar) recebia a página
// do site (index.html) com 200 e o cabeçalho de /assets/* "immutable, 1 ano": o
// navegador, o service worker e a cache da Cloudflare guardavam essa página no
// lugar do .js e a secção ficava em "Esta secção não conseguiu abrir" até alguém
// limpar tudo à mão. Agora um ficheiro em falta dá 404 sem cache: nada fica
// guardado errado e o site recarrega sozinho para a versão nova (versaoAntiga.ts).
export const onRequest = async ({ next }) => {
  const resposta = await next();
  const tipo = resposta.headers.get('content-type') ?? '';
  if (resposta.ok && tipo.includes('text/html')) {
    return new Response('Ficheiro não encontrado', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }
  return resposta;
};
