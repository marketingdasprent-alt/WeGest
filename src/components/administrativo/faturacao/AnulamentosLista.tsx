import { Skeleton } from '@/components/ui/skeleton';
import { AnulamentosBloco, type TipoAnulamento } from './AnulamentosBloco';
import type { LinhaFaturacao } from './documentosFiscais';
import { ordenarFaturacao } from './separadores';

const BLOCOS: readonly TipoAnulamento[] = [
  'anulamento_fatura',
  'anulamento_nota_credito',
  'anulamento_recibo',
];

interface AnulamentosListaProps {
  linhas: LinhaFaturacao[];
  loading: boolean;
  /** Tipo escolhido no filtro Documento; sem ele mostram-se todos os blocos. */
  docTipo: string;
  onAbrir: (linha: LinhaFaturacao) => void;
}

/** Anular uma fatura e anular uma nota de crédito são coisas opostas: cada uma no seu bloco. */
export function AnulamentosLista({ linhas, loading, docTipo, onAbrir }: AnulamentosListaProps) {
  if (loading)
    return (
      <div role="status" aria-label="A carregar anulamentos" className="space-y-8">
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  // Sem cabeçalhos de ordenação aqui: os mais recentes ficam sempre em cima.
  const recentes = ordenarFaturacao(linhas, 'data', 'desc');
  const escolhido = BLOCOS.find((t) => t === docTipo);
  return (
    <div className="space-y-8">
      {BLOCOS.map((tipo) => {
        const doTipo = recentes.filter((l) => l.docTipo === tipo);
        // Anular recibos é raro: o bloco só aparece quando há algum.
        const visivel = escolhido
          ? tipo === escolhido
          : tipo !== 'anulamento_recibo' || doTipo.length;
        return visivel ? (
          <AnulamentosBloco key={tipo} tipo={tipo} linhas={doTipo} onAbrir={onAbrir} />
        ) : null;
      })}
    </div>
  );
}
