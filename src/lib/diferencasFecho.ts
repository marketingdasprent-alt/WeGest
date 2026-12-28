import type { ContratoExtra, ContratoRenting } from '@/types/contratoRenting';

/** Vai na descrição da cobrança, com os rótulos: é por ela que se sabe o que já foi faturado. */
export const ASSUNTO_DIFERENCAS = 'Diferenças do fecho';

/** Quando é que o fecho avaliou cada diferença (colunas do contrato). */
export interface AvaliacaoFecho {
  km: string | null;
  combustivel: string | null;
}

export interface LinhaDiferenca {
  /** Tipo de artigo da fatura (ver FATURA_ARTIGO_TIPOS). */
  tipo: 'Extra' | 'Combustível';
  descricao: string;
  /** Sem IVA. */
  valor: number;
  rotulo: string;
}

export interface DiferencasPorFaturar {
  linhas: LinhaDiferenca[];
  total: number;
  taxaIva: number;
  /** Há outra fatura emitida depois do fecho: pode já incluir isto. */
  confirmarFaturaPosterior: boolean;
}

interface CobrancaDoContrato {
  id: string;
  valor_total: number | null;
  estado: string;
  created_at: string | null;
  descricao: string | null;
}

const ORIGENS = [
  { prefixo: 'Km excedente no fecho', tipo: 'Extra', avaliacao: 'km', rotulo: 'km extra' },
  {
    prefixo: 'Combustível em falta no fecho',
    tipo: 'Combustível',
    avaliacao: 'combustivel',
    rotulo: 'combustível',
  },
] as const;

const arredondar = (n: number) => Math.round(n * 100) / 100;
const instante = (data: string) => new Date(data).getTime();

/**
 * Diferenças que o fecho lançou num contrato que já estava faturado: não entraram
 * na fatura do contrato e ainda não têm uma só delas. Compara-se com a data em que
 * o fecho avaliou, não com o created_at da linha, que muda ao gravar o contrato.
 */
export function diferencasPorFaturar(input: {
  contrato: Pick<ContratoRenting, 'estado_financeiro' | 'facturado_em' | 'regime' | 'taxa_iva'>;
  avaliacao: AvaliacaoFecho;
  extras: Pick<ContratoExtra, 'extra_nome' | 'total'>[];
  cobrancas: CobrancaDoContrato[];
  /** Total já creditado (notas de crédito ativas) por id de cobrança. */
  creditado: Record<string, number>;
}): DiferencasPorFaturar | null {
  const { contrato, avaliacao, extras, cobrancas, creditado } = input;
  if (contrato.estado_financeiro !== 'facturado' && contrato.estado_financeiro !== 'pago') {
    return null;
  }

  const facturadoEm = contrato.facturado_em;
  // Uma fatura creditada por inteiro vale o mesmo que anulada.
  const ativas = cobrancas.filter((c) => {
    const credito = creditado[c.id] ?? 0;
    return c.estado !== 'anulada' && !(credito > 0 && credito >= (c.valor_total ?? 0) - 0.005);
  });
  // Fora do rent-a-car os preços já trazem o IVA, como na fatura do contrato.
  const taxaIva = contrato.taxa_iva ?? (contrato.regime === 'tvde' ? 6 : 23);
  const semIva = (v: number) =>
    contrato.regime === 'rent_a_car' ? v : arredondar(v / (1 + taxaIva / 100));
  const linhas: LinhaDiferenca[] = [];
  let confirmarFaturaPosterior = !facturadoEm;

  for (const extra of extras) {
    const origem = ORIGENS.find((o) => extra.extra_nome.startsWith(o.prefixo));
    const avaliadoEm = origem && avaliacao[origem.avaliacao];
    if (!origem || !avaliadoEm || extra.total <= 0) continue;
    if (facturadoEm && instante(facturadoEm) >= instante(avaliadoEm)) continue;

    const posteriores = ativas.filter(
      (c) => c.created_at && instante(c.created_at) >= instante(avaliadoEm)
    );
    const deDiferencas = (c: CobrancaDoContrato) => !!c.descricao?.includes(ASSUNTO_DIFERENCAS);
    if (posteriores.some((c) => deDiferencas(c) && c.descricao?.includes(origem.rotulo))) continue;
    // As faturas de diferenças dizem o que levam; só as outras deixam dúvida.
    if (posteriores.some((c) => !deDiferencas(c))) confirmarFaturaPosterior = true;

    linhas.push({
      tipo: origem.tipo,
      descricao: extra.extra_nome,
      valor: semIva(extra.total),
      rotulo: origem.rotulo,
    });
  }

  if (linhas.length === 0) return null;
  const total = arredondar(linhas.reduce((s, l) => s + l.valor, 0));
  return { linhas, total, taxaIva, confirmarFaturaPosterior };
}
