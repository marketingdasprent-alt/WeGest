import { Skeleton } from '@/components/ui/skeleton';
import { SortableTableHead } from '@/components/ui/sortable-table-head';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { formatCurrency } from '@/utils/formatters';
import { BotoesPdf } from './faturacao/BotoesPdf';
import { CelulaCliente, CelulaData, CelulaRelacao } from './faturacao/CelulasFaturacao';
import { DocTipoBadge } from './faturacao/DocTipoBadge';
import type { LinhaFaturacao, Relacao } from './faturacao/documentosFiscais';
import type { SentidoOrdem } from './faturacao/separadores';

interface FaturacaoTabelaProps {
  rows: LinhaFaturacao[];
  loading?: boolean;
  sortField: string;
  sortDir: SentidoOrdem;
  onSort: (campo: string) => void;
  onAbrir: (linha: LinhaFaturacao) => void;
  onAbrirRelacao: (relacao: Relacao, linha: LinhaFaturacao) => void;
}

interface Coluna {
  /** Sem campo, a coluna não se ordena. */
  campo?: string;
  titulo: string;
  align?: 'right';
}

const SEM_VALOR = <span className="font-normal text-muted-foreground">—</span>;

const COLUNAS: Coluna[] = [
  { campo: 'id', titulo: 'Documento' },
  { campo: 'clienteNome', titulo: 'Cliente' },
  { titulo: 'Relacionado com' },
  { campo: 'credito', titulo: 'Crédito', align: 'right' },
  { campo: 'debito', titulo: 'Débito', align: 'right' },
  { campo: 'estacaoNome', titulo: 'Estação' },
  { campo: 'utilizador', titulo: 'Utilizador' },
  { campo: 'createdAt', titulo: 'Data' },
  { titulo: 'PDF', align: 'right' },
];

export function FaturacaoTabela({
  rows,
  loading,
  sortField,
  sortDir,
  onSort,
  onAbrir,
  onAbrirRelacao,
}: FaturacaoTabelaProps) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {COLUNAS.map((c) =>
              c.campo ? (
                <SortableTableHead
                  key={c.titulo}
                  field={c.campo}
                  sortField={sortField}
                  sortDir={sortDir}
                  onSort={onSort}
                  align={c.align}
                  className="whitespace-nowrap"
                >
                  {c.titulo}
                </SortableTableHead>
              ) : (
                <TableHead
                  key={c.titulo}
                  className={cn('whitespace-nowrap text-xs', c.align === 'right' && 'text-right')}
                >
                  {c.titulo}
                </TableHead>
              )
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            Array.from({ length: 8 }).map((_, i) => (
              <TableRow key={i}>
                {COLUNAS.map((c) => (
                  <TableCell key={c.titulo}>
                    <Skeleton className="h-9 w-full min-w-[40px]" />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={COLUNAS.length}
                className="h-32 text-center text-muted-foreground"
              >
                Sem faturação registada para os filtros selecionados.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((r) => (
              <LinhaDocumento
                key={r.id}
                linha={r}
                onAbrir={onAbrir}
                onAbrirRelacao={onAbrirRelacao}
              />
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}

interface LinhaDocumentoProps {
  linha: LinhaFaturacao;
  onAbrir: (linha: LinhaFaturacao) => void;
  onAbrirRelacao: (relacao: Relacao, linha: LinhaFaturacao) => void;
}

function LinhaDocumento({ linha: r, onAbrir, onAbrirRelacao }: LinhaDocumentoProps) {
  const riscado = r.anulado && 'text-muted-foreground line-through dark:text-muted-foreground';
  const numero = r.numeroDoc !== '—' ? r.numeroDoc : r.id.slice(0, 8).toUpperCase();
  return (
    <TableRow onClick={() => onAbrir(r)} className="cursor-pointer">
      <TableCell className="whitespace-nowrap">
        <DocTipoBadge docTipo={r.docTipo} />
        <div className="mt-1">
          <button
            type="button"
            className={cn(
              'rounded-sm tabular-nums hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              riscado
            )}
            onClick={(e) => {
              e.stopPropagation();
              onAbrir(r);
            }}
          >
            {numero}
          </button>
          {r.anulado && <span className="sr-only"> (anulado)</span>}
        </div>
      </TableCell>
      <TableCell>
        <CelulaCliente linha={r} />
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <CelulaRelacao relacao={r.relacao} onAbrir={(relacao) => onAbrirRelacao(relacao, r)} />
      </TableCell>
      <TableCell
        className={cn(
          'whitespace-nowrap text-right font-semibold tabular-nums text-emerald-600 dark:text-emerald-400',
          r.credito != null && riscado
        )}
      >
        {r.credito != null ? formatCurrency(r.credito) : SEM_VALOR}
      </TableCell>
      <TableCell
        className={cn(
          'whitespace-nowrap text-right font-semibold tabular-nums',
          r.debito != null && riscado
        )}
      >
        {r.debito != null ? formatCurrency(r.debito) : SEM_VALOR}
      </TableCell>
      <TableCell className="whitespace-nowrap">{r.estacaoNome}</TableCell>
      <TableCell className="max-w-[140px] truncate whitespace-nowrap" title={r.utilizador}>
        {r.utilizador}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <CelulaData data={r.createdAt} metodo={r.metodoRaw ? r.metodoLabel : null} />
      </TableCell>
      <TableCell>
        <BotoesPdf documento={r.documento} numero={numero} />
      </TableCell>
    </TableRow>
  );
}
