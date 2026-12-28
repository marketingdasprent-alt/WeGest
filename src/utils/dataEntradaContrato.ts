import { formatDateTime } from '@/utils/formatters';

const MINUTO = 60_000;

interface ContratoComInicio {
  regime?: string | null;
  data_inicio?: string | null;
}

/** Mensagem a mostrar quando a viatura entraria antes de ter saído, ou `null`
 *  se a data serve. Compara ao minuto, que é a precisão do campo no ecrã.
 *  No TVDE a data do fecho é gravada como fim do contrato, e a base exige que
 *  esse fim seja depois do início: a mesma data e hora também não serve. */
export function erroDataEntrada(
  contrato: ContratoComInicio | null | undefined,
  dataEntrada: string
): string | null {
  if (!contrato?.data_inicio) return null;
  const inicio = new Date(contrato.data_inicio).getTime();
  const entrada = new Date(dataEntrada).getTime();
  if (Number.isNaN(inicio) || Number.isNaN(entrada)) return null;

  const minutos = Math.floor(entrada / MINUTO) - Math.floor(inicio / MINUTO);
  const impossivel = contrato.regime === 'tvde' ? entrada <= inicio : minutos < 0;
  if (!impossivel) return null;
  if (minutos === 0) {
    return `A entrada tem de ser depois da saída, que foi a ${formatDateTime(contrato.data_inicio)}.`;
  }
  return `A viatura não pode entrar antes de sair. O contrato começou a ${formatDateTime(contrato.data_inicio)}.`;
}
