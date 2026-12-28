import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination';

interface FaturacaoListaSectionProps {
  /** A tabela, ou os blocos dos anulamentos. */
  children: ReactNode;
  page: number;
  totalPages: number;
  pageWindow: number[];
  capped: boolean;
  listCap: number;
  goToPage: (p: number) => void;
}

/** Secção de listagem: aviso de limite, conteúdo e paginação. */
export function FaturacaoListaSection({
  children,
  page,
  totalPages,
  pageWindow,
  capped,
  listCap,
  goToPage,
}: FaturacaoListaSectionProps) {
  return (
    <>
      {capped && (
        <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
          <Info className="h-3.5 w-3.5 shrink-0" />A mostrar os {listCap} registos mais recentes.
          Use o filtro de datas para ver períodos anteriores.
        </p>
      )}

      {children}

      {totalPages > 1 && (
        <div className="flex flex-col items-center gap-2">
          <Pagination>
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious
                  onClick={() => goToPage(page - 1)}
                  className={page === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                />
              </PaginationItem>
              {pageWindow.map((p) => (
                <PaginationItem key={p}>
                  <PaginationLink
                    isActive={p === page}
                    onClick={() => goToPage(p)}
                    className="cursor-pointer"
                  >
                    {p}
                  </PaginationLink>
                </PaginationItem>
              ))}
              <PaginationItem>
                <PaginationNext
                  onClick={() => goToPage(page + 1)}
                  className={
                    page === totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                  }
                />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
          <p className="text-xs text-muted-foreground">
            Página {page} de {totalPages}
          </p>
        </div>
      )}
    </>
  );
}
