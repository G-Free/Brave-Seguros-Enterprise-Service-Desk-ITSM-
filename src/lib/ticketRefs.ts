/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { useEffect, useState } from 'react';
import { apiFetch } from './api';

export type TicketRef = { ticketNumber: string; status: string };

/** Ticket number/status for rows that carry a ticketId (incidents, service requests). */
export function useTicketRefs(rows: Array<{ ticketId?: number | null }>) {
  const [refs, setRefs] = useState<Record<number, TicketRef>>({});
  const key = rows
    .map((r) => r.ticketId)
    .filter(Boolean)
    .join(',');
  useEffect(() => {
    if (!key) return;
    apiFetch<Record<number, TicketRef>>(`/api/tickets/refs?ids=${key}`)
      .then(setRefs)
      .catch(() => undefined);
  }, [key]);
  return refs;
}
