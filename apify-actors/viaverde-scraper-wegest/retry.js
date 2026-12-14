// Corre `tentar(n)` até `tentativas` vezes. `aoFalhar` limpa antes da próxima
// (ex.: fechar o browser preso), e não é chamado depois da última falha.
export async function comNovasTentativas(tentar, { tentativas, aoFalhar = async () => {} }) {
  let ultimoErro;
  for (let n = 1; n <= tentativas; n++) {
    try {
      return await tentar(n);
    } catch (err) {
      ultimoErro = err;
      if (n < tentativas) await aoFalhar(err, n);
    }
  }
  throw ultimoErro;
}
