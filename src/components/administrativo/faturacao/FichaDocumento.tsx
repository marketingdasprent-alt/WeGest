import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { formatCurrency, formatDate } from '@/utils/formatters';
import { DocTipoBadge } from './DocTipoBadge';
import type { DocumentoRelacionado, LinhaFaturacao } from './documentosFiscais';

interface FichaDocumentoProps {
  /** Linha da lista; continua a dar cliente e contrato quando se mostra um documento ligado. */
  linha: LinhaFaturacao;
  /** Documento ligado que não está na lista (de outro período). */
  solto: DocumentoRelacionado | null;
}

interface CampoProps {
  titulo: string;
  children: ReactNode;
}

function Campo({ titulo, children }: CampoProps) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{titulo}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

function descricaoDoValor(l: LinhaFaturacao): string {
  if (l.docTipo === 'fatura_recibo')
    return `Fatura ${formatCurrency(l.valor)} · Recibo ${formatCurrency(l.credito ?? 0)} · liquidada`;
  return l.credito != null ? 'A crédito do cliente' : 'A débito do cliente';
}

/** Os dados do documento aberto no painel. */
export function FichaDocumento({ linha, solto }: FichaDocumentoProps) {
  const docTipo = solto?.docTipo ?? linha.docTipo;
  const numero = solto?.numero ?? linha.numeroDoc;
  const anulado = solto ? solto.anulado : linha.anulado;
  const valor = solto ? solto.valor : (linha.credito ?? linha.debito ?? linha.valor);
  const data = solto ? solto.data : linha.createdAt;
  const motivo = solto ? (solto.documento?.anulacao?.motivo ?? null) : linha.motivo;
  const eAnulamento = docTipo.startsWith('anulamento_');
  return (
    <div className="space-y-5">
      <div>
        <DocTipoBadge docTipo={docTipo} />
        <p className="mt-2 text-sm text-muted-foreground">
          {numero}
          {anulado && <strong className="font-semibold text-foreground"> (anulado)</strong>}
        </p>
        {valor != null && (
          <p
            className={cn(
              'text-3xl font-semibold tabular-nums',
              anulado && 'text-muted-foreground line-through'
            )}
          >
            {formatCurrency(valor)}
          </p>
        )}
        {!solto && <p className="text-sm text-muted-foreground">{descricaoDoValor(linha)}</p>}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
        <div className="col-span-2">
          <Campo titulo="Cliente">{linha.clienteNome}</Campo>
        </div>
        <Campo titulo="Contrato">
          {linha.contratoId ? (
            <Link
              to={`/renting/contratos/${linha.contratoId}`}
              className="font-medium text-primary hover:underline"
            >
              {linha.contratoLabel}
            </Link>
          ) : (
            linha.contratoLabel
          )}
        </Campo>
        <Campo titulo="Data">{formatDate(data, solto ? 'dd/MM/yyyy' : 'dd/MM/yyyy, HH:mm')}</Campo>
        {!solto && (
          <>
            <Campo titulo="Utilizador">{linha.utilizador}</Campo>
            <Campo titulo="Estação">{linha.estacaoNome}</Campo>
            {linha.metodoRaw && <Campo titulo="Método">{linha.metodoLabel}</Campo>}
          </>
        )}
        {(motivo || eAnulamento) && (
          <div className="col-span-2">
            <Campo titulo={eAnulamento || anulado ? 'Motivo do anulamento' : 'Motivo'}>
              {motivo ?? 'Não ficou registado'}
            </Campo>
          </div>
        )}
        {!solto && !motivo && !eAnulamento && linha.descritivo && (
          <div className="col-span-2">
            <Campo titulo="Descritivo">{linha.descritivo}</Campo>
          </div>
        )}
      </dl>
    </div>
  );
}
