import { useNavigate } from 'react-router-dom';
import { Ban, CalendarClock, FileMinus, Receipt } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAcordoAtivoPorCobranca } from '@/hooks/useAcordosPagamento';
import type { LinhaFaturacao } from './documentosFiscais';
import { acoesDaLinha } from './separadores';

export interface AcoesSobreLinha {
  abrirRecibo: (l: LinhaFaturacao) => void;
  abrirNotaCredito: (l: LinhaFaturacao) => void;
  abrirParcelar: (l: LinhaFaturacao) => void;
  abrirAnular: (l: LinhaFaturacao) => void;
  /** A ler a cobrança antes de abrir o diálogo. */
  aPreparar: boolean;
}

interface AcoesDocumentoProps {
  linha: LinhaFaturacao;
  acoes: AcoesSobreLinha;
}

/** O que ainda se pode fazer com o documento aberto. */
export function AcoesDocumento({ linha, acoes }: AcoesDocumentoProps) {
  const navigate = useNavigate();
  const pode = acoesDaLinha(linha);
  // Com um acordo vivo sobre a fatura não se parcela outra vez: abre-se o plano.
  const {
    data: acordo,
    isLoading: aLerAcordo,
    isError: semAcordoLido,
  } = useAcordoAtivoPorCobranca(pode.parcelar ? linha.cobrancaId : null);
  if (!pode.fazerRecibo && !pode.notaCredito && !pode.parcelar && !pode.anular) return null;
  return (
    <div className="flex flex-wrap gap-2 border-t p-5" aria-busy={acoes.aPreparar}>
      {pode.fazerRecibo && (
        <Button
          variant="outline"
          size="sm"
          disabled={acoes.aPreparar}
          onClick={() => acoes.abrirRecibo(linha)}
        >
          <Receipt /> Fazer recibo
        </Button>
      )}
      {pode.notaCredito && (
        <Button
          variant="outline"
          size="sm"
          disabled={acoes.aPreparar}
          onClick={() => acoes.abrirNotaCredito(linha)}
        >
          <FileMinus /> Nota de crédito
        </Button>
      )}
      {pode.parcelar && (
        <Button
          variant="outline"
          size="sm"
          disabled={acoes.aPreparar || aLerAcordo || semAcordoLido}
          onClick={() => (acordo ? navigate(`/acordos/${acordo.id}`) : acoes.abrirParcelar(linha))}
        >
          <CalendarClock /> {acordo ? 'Ver plano de pagamentos' : 'Parcelar'}
        </Button>
      )}
      {pode.anular && (
        <Button
          variant="outline"
          size="sm"
          className="text-destructive hover:text-destructive"
          disabled={acoes.aPreparar}
          onClick={() => acoes.abrirAnular(linha)}
        >
          <Ban /> {pode.anular}
        </Button>
      )}
    </div>
  );
}
