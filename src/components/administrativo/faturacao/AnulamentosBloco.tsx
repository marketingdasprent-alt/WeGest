import { useState } from 'react';
import { Button } from '@/components/ui/button';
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
import type { DocTipo } from '../faturacao';
import { BotoesPdf } from './BotoesPdf';
import { CelulaCliente, CelulaData } from './CelulasFaturacao';
import { DocTipoBadge } from './DocTipoBadge';
import { NOME_DOCUMENTO, type LinhaFaturacao } from './documentosFiscais';
import { totalAnulado, valorDoAnulamento } from './separadores';

export type TipoAnulamento = Extract<
  DocTipo,
  'anulamento_fatura' | 'anulamento_nota_credito' | 'anulamento_recibo'
>;

interface TextosBloco {
  titulo: string;
  explicacao: string;
  colunaAnulado: string;
  /** Nome do documento anulado, antes do número. */
  anulado: string;
  colunaValor: string;
  lado: 'credito' | 'debito';
  vazio: string;
}

const TEXTOS: Record<TipoAnulamento, TextosBloco> = {
  anulamento_fatura: {
    titulo: 'Anulamentos de fatura',
    explicacao: 'A fatura deixa de ser cobrada ao cliente.',
    colunaAnulado: 'Fatura anulada',
    anulado: 'Fatura',
    colunaValor: 'A crédito',
    lado: 'credito',
    vazio: 'Nenhuma fatura anulada para os filtros selecionados.',
  },
  anulamento_nota_credito: {
    titulo: 'Anulamentos de nota de crédito',
    explicacao: 'O valor creditado volta a ser cobrado ao cliente.',
    colunaAnulado: 'Nota de crédito anulada',
    anulado: 'Nota de crédito',
    colunaValor: 'A débito',
    lado: 'debito',
    vazio: 'Nenhuma nota de crédito anulada para os filtros selecionados.',
  },
  anulamento_recibo: {
    titulo: 'Anulamentos de recibo',
    explicacao: 'O pagamento deixa de contar e a fatura volta a ficar por pagar.',
    colunaAnulado: 'Recibo anulado',
    anulado: 'Recibo',
    colunaValor: 'A débito',
    lado: 'debito',
    vazio: 'Nenhum recibo anulado para os filtros selecionados.',
  },
};

const LINHAS_POR_PASSO = 50;

/** O documento que o cliente deve receber por este anulamento e porque existe. */
function documentoEmTexto(l: LinhaFaturacao): { nome: string; porque: string } {
  if (!l.documento) return { nome: 'Sem documento fiscal', porque: 'Só na conta-corrente' };
  return {
    nome: `${NOME_DOCUMENTO[l.documento.tipo]} ${l.documento.numero ?? ''}`.trim(),
    porque:
      l.documento.tipo === 'NC' || l.documento.tipo === 'ND'
        ? 'Emitida para anular'
        : `Marcad${l.documento.tipo === 'RC' ? 'o' : 'a'} como anulad${l.documento.tipo === 'RC' ? 'o' : 'a'}`,
  };
}

interface AnulamentosBlocoProps {
  tipo: TipoAnulamento;
  linhas: LinhaFaturacao[];
  onAbrir: (linha: LinhaFaturacao) => void;
}

export function AnulamentosBloco({ tipo, linhas, onAbrir }: AnulamentosBlocoProps) {
  const [visiveis, setVisiveis] = useState(LINHAS_POR_PASSO);
  const t = TEXTOS[tipo];
  const idTitulo = `bloco-${tipo}`;
  const colunas = [
    t.colunaAnulado,
    'Cliente',
    'Documento fiscal',
    'Motivo',
    t.colunaValor,
    'Estação',
    'Utilizador',
    'Data',
    'PDF',
  ];
  return (
    <section aria-labelledby={idTitulo} className="space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id={idTitulo} className="text-base font-semibold">
          {t.titulo}
        </h2>
        <p className="text-sm text-muted-foreground">{t.explicacao}</p>
        <p className="text-sm text-muted-foreground sm:ml-auto">
          {linhas.length} {linhas.length === 1 ? 'documento' : 'documentos'}, total{' '}
          <strong className="font-semibold text-foreground">
            {formatCurrency(totalAnulado(linhas))}
          </strong>
        </p>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              {colunas.map((c) => (
                <TableHead
                  key={c}
                  className={cn(
                    'whitespace-nowrap',
                    (c === t.colunaValor || c === 'PDF') && 'text-right'
                  )}
                >
                  {c}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={colunas.length}
                  className="h-20 text-center text-muted-foreground"
                >
                  {t.vazio}
                </TableCell>
              </TableRow>
            ) : (
              linhas
                .slice(0, visiveis)
                .map((l) => <LinhaAnulamento key={l.id} linha={l} textos={t} onAbrir={onAbrir} />)
            )}
          </TableBody>
        </Table>
      </div>
      {linhas.length > visiveis && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setVisiveis((v) => v + LINHAS_POR_PASSO)}
        >
          Mostrar mais {Math.min(LINHAS_POR_PASSO, linhas.length - visiveis)}
        </Button>
      )}
    </section>
  );
}

interface LinhaAnulamentoProps {
  linha: LinhaFaturacao;
  textos: TextosBloco;
  onAbrir: (linha: LinhaFaturacao) => void;
}

function LinhaAnulamento({ linha: l, textos, onAbrir }: LinhaAnulamentoProps) {
  const documento = documentoEmTexto(l);
  const identificacao = [textos.anulado, l.numeroAnulado].filter(Boolean).join(' ');
  const riscado = l.anulado && 'text-muted-foreground line-through dark:text-muted-foreground';
  return (
    <TableRow onClick={() => onAbrir(l)} className="cursor-pointer">
      <TableCell className="whitespace-nowrap">
        <button
          type="button"
          className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={(e) => {
            e.stopPropagation();
            onAbrir(l);
          }}
        >
          <DocTipoBadge docTipo={l.docTipo} texto={identificacao} />
        </button>
      </TableCell>
      <TableCell>
        <CelulaCliente linha={l} />
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <div className={cn(riscado)}>{documento.nome}</div>
        <div className="text-xs text-muted-foreground">
          {l.anulado ? 'Este anulamento foi anulado' : documento.porque}
        </div>
      </TableCell>
      <TableCell>
        <div className="line-clamp-2 min-w-[140px] max-w-[240px]" title={l.motivo ?? undefined}>
          {l.motivo ?? '—'}
        </div>
      </TableCell>
      <TableCell
        className={cn(
          'whitespace-nowrap text-right font-semibold tabular-nums',
          textos.lado === 'credito' && 'text-emerald-600 dark:text-emerald-400',
          riscado
        )}
      >
        {formatCurrency(valorDoAnulamento(l))}
      </TableCell>
      <TableCell className="whitespace-nowrap">{l.estacaoNome}</TableCell>
      <TableCell className="max-w-[140px] truncate whitespace-nowrap" title={l.utilizador}>
        {l.utilizador}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <CelulaData data={l.createdAt} />
      </TableCell>
      <TableCell>
        <BotoesPdf documento={l.documento} numero={documento.nome} />
      </TableCell>
    </TableRow>
  );
}
