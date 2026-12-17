import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const publico = (caminho: string) => resolve(process.cwd(), 'public', caminho);

// A Cloudflare Pages usa o 404.html mais próximo do caminho pedido; sem nenhum, devolve o
// index.html com 200. Em 17/12/2026 esse HTML ficou na cache no lugar de 9 ficheiros .js.
describe('ficheiros em falta na Cloudflare Pages', () => {
  it('um /assets/* em falta dá 404 em vez do index.html', () => {
    expect(existsSync(publico('assets/404.html'))).toBe(true);
  });

  it('não há 404.html na raiz: as rotas da app deixavam de abrir por link direto', () => {
    expect(existsSync(publico('404.html'))).toBe(false);
  });
});
