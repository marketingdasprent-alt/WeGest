import { RecibosDialog, type ReciboCobrancaAlvo } from '@/components/faturacao/RecibosDialog';
import {
  NotaCreditoDialog,
  type NotaCreditoCobranca,
} from '@/components/renting/contratos/NotaCreditoDialog';
import type { FaturacaoDocEmitente } from '@/types/faturacao';

interface FaturacaoDialogsSectionProps {
  /** Diálogo de Recibo */
  reciboOpen: boolean;
  onReciboOpenChange: (open: boolean) => void;
  actionOrgId: string;
  reciboAlvo: ReciboCobrancaAlvo | null;
  onReciboEmitido: () => void;

  /** Diálogo de Nota de Crédito */
  ncAlvo: NotaCreditoCobranca | null;
  onNcOpenChange: (open: boolean) => void;
  emitente: FaturacaoDocEmitente | null;
  ncJaCreditado: number;
  ncMotivo: string;
  onNcEmitida: () => void;
}

/** Diálogos de emissão da faturação: recibo e nota de crédito. */
export function FaturacaoDialogsSection({
  reciboOpen,
  onReciboOpenChange,
  actionOrgId,
  reciboAlvo,
  onReciboEmitido,
  ncAlvo,
  onNcOpenChange,
  emitente,
  ncJaCreditado,
  ncMotivo,
  onNcEmitida,
}: FaturacaoDialogsSectionProps) {
  return (
    <>
      <RecibosDialog
        open={reciboOpen}
        onOpenChange={onReciboOpenChange}
        orgId={actionOrgId}
        cobrancas={reciboAlvo ? [reciboAlvo] : []}
        preselectId={reciboAlvo?.id}
        onEmitido={onReciboEmitido}
      />

      <NotaCreditoDialog
        open={!!ncAlvo}
        onOpenChange={onNcOpenChange}
        cobranca={ncAlvo}
        orgId={actionOrgId}
        emitente={emitente}
        jaCreditado={ncJaCreditado}
        defaultMotivo={ncMotivo}
        onEmitida={onNcEmitida}
      />
    </>
  );
}
