// Células comuns à lista geral e aos blocos dos anulamentos.
import { formatDate } from '@/utils/formatters';
import type { LinhaFaturacao, Relacao } from './documentosFiscais';

interface CelulaClienteProps {
  linha: LinhaFaturacao;
}

export function CelulaCliente({ linha }: CelulaClienteProps) {
  return (
    <>
      <div className="max-w-[220px] truncate" title={linha.clienteNome}>
        {linha.clienteNome}
      </div>
      {linha.contratoLabel !== '—' && (
        <div className="text-xs text-muted-foreground">Contrato {linha.contratoLabel}</div>
      )}
    </>
  );
}

interface CelulaDataProps {
  data: string;
  /** Método de pagamento, quando o documento tem um. */
  metodo?: string | null;
}

export function CelulaData({ data, metodo }: CelulaDataProps) {
  return (
    <>
      <div>{formatDate(data)}</div>
      <div className="text-xs text-muted-foreground">
        {formatDate(data, 'HH:mm')}
        {metodo ? `, ${metodo}` : ''}
      </div>
    </>
  );
}

interface CelulaRelacaoProps {
  relacao: Relacao | null;
  onAbrir: (relacao: Relacao) => void;
}

export function CelulaRelacao({ relacao, onAbrir }: CelulaRelacaoProps) {
  if (!relacao) return <span className="text-muted-foreground">—</span>;
  const abre = !!relacao.linhaId || !!relacao.documento;
  return (
    <>
      <div className="text-xs text-muted-foreground">{relacao.rotulo}</div>
      {abre ? (
        <button
          type="button"
          className="rounded-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={(e) => {
            e.stopPropagation();
            onAbrir(relacao);
          }}
        >
          {relacao.texto}
        </button>
      ) : (
        <span>{relacao.texto}</span>
      )}
    </>
  );
}
