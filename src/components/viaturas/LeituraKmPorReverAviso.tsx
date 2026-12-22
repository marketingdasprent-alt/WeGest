import { AlertTriangle, Loader2 } from 'lucide-react';
import { format } from 'date-fns';

import { Button } from '@/components/ui/button';
import { useLeituraKmPorRever, useReverLeituraKm } from '@/hooks/useLeituraKmPorRever';
import { usePermissions } from '@/hooks/usePermissions';
import { RECURSOS } from '@/utils/permissions';

interface LeituraKmPorReverAvisoProps {
  viaturaId: string;
  kmFicha: number | null;
  /** Depois de aceitar, para a ficha mostrar logo o km corrigido. */
  onCorrigido: () => void;
}

const km = (n: number) => `${n.toLocaleString('pt-PT')} km`;

/** O motorista enviou um km abaixo da ficha: a equipa vê a foto e decide. */
export function LeituraKmPorReverAviso({
  viaturaId,
  kmFicha,
  onCorrigido,
}: LeituraKmPorReverAvisoProps) {
  const { canEdit } = usePermissions();
  const podeRever = canEdit(RECURSOS.VIATURAS_EDITAR);
  const { data: leitura, error } = useLeituraKmPorRever(viaturaId, podeRever);
  const rever = useReverLeituraKm(viaturaId);

  if (!podeRever) return null;
  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        Não foi possível verificar se há quilómetros por confirmar.
      </p>
    );
  }
  if (!leitura) return null;

  const decidir = (aceitar: boolean) =>
    rever.mutate(
      { id: leitura.id, aceitar, kmFicha },
      { onSuccess: () => aceitar && onCorrigido() }
    );

  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm sm:flex-row sm:items-center"
    >
      {leitura.fotoUrl ? (
        <a href={leitura.fotoUrl} target="_blank" rel="noopener noreferrer" className="shrink-0">
          <img
            src={leitura.fotoUrl}
            alt="Fotografia do conta-quilómetros enviada pelo motorista"
            className="h-24 w-full rounded-md border object-cover sm:w-36"
          />
        </a>
      ) : (
        <span className="text-xs text-muted-foreground">Fotografia indisponível</span>
      )}
      <div className="flex-1 space-y-1">
        <p className="flex items-center gap-2 font-medium">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          Quilómetros por confirmar
        </p>
        <p>
          {leitura.motorista ?? 'O motorista'} enviou <strong>{km(leitura.km)}</strong> a{' '}
          {format(new Date(leitura.enviadaEm), 'dd/MM/yyyy HH:mm')}
          {kmFicha != null && <>. A ficha tem {km(kmFicha)}</>}.
        </p>
        <p className="text-xs text-muted-foreground">
          Aceitar corrige só a ficha da viatura. Os km do contrato não mudam.
        </p>
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={rever.isPending}
          onClick={() => decidir(false)}
        >
          Recusar
        </Button>
        <Button type="button" size="sm" disabled={rever.isPending} onClick={() => decidir(true)}>
          {rever.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Aceitar e corrigir
        </Button>
      </div>
    </div>
  );
}
