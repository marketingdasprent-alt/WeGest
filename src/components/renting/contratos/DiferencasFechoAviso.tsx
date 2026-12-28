import { Receipt } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { DiferencasPorFaturar } from '@/lib/diferencasFecho';
import { formatCurrency } from '@/utils/formatters';

interface DiferencasFechoAvisoProps {
  diferencas: DiferencasPorFaturar;
  onFaturar: () => void;
}

/** Diferenças do fecho que ficaram fora da fatura do contrato, prontas a faturar. */
export function DiferencasFechoAviso({ diferencas, onFaturar }: DiferencasFechoAvisoProps) {
  return (
    <section
      aria-label="Diferenças do fecho por faturar"
      className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3 dark:border-amber-900/50 dark:bg-amber-950/20"
    >
      <div>
        <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-300">
          Diferenças do fecho por faturar
        </h3>
        <p className="text-xs text-muted-foreground">
          O contrato já estava faturado quando fechou, por isso estes valores ficaram de fora.
        </p>
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
        {diferencas.linhas.map((l) => (
          <div key={l.descricao} className="contents">
            <dt className="text-muted-foreground">{l.descricao}</dt>
            <dd className="text-right">{formatCurrency(l.valor)}</dd>
          </div>
        ))}
        <dt className="font-semibold">Total sem IVA</dt>
        <dd className="text-right font-semibold">{formatCurrency(diferencas.total)}</dd>
      </dl>
      {diferencas.confirmarFaturaPosterior && (
        <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
          Pode já haver uma fatura emitida depois do fecho. Confirma que não inclui estes valores.
        </p>
      )}
      <Button type="button" size="sm" className="gap-1.5" onClick={onFaturar}>
        <Receipt className="h-4 w-4" />
        Faturar diferenças
      </Button>
    </section>
  );
}
