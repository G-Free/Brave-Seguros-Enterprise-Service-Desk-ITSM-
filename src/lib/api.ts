import { auth } from './firebase';

// Local sessions live in an HttpOnly cookie set by the server (invisible to JS).
// Only Firebase ID tokens (Google SSO) are held in memory and sent as Bearer.
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null | undefined) {
  // Local `bs_` tokens are never kept in JS — the HttpOnly cookie carries them.
  inMemoryToken = token && !token.startsWith('bs_') ? token : null;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function apiFetch<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest', // CSRF guard for cookie sessions
    ...(options.headers as Record<string, string> | undefined),
  };

  if (inMemoryToken && !inMemoryToken.startsWith('bs_')) {
    // Firebase ID tokens expire after 1h; the SDK returns a cached or refreshed one.
    if (auth.currentUser) inMemoryToken = await auth.currentUser.getIdToken();
  }
  if (inMemoryToken) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'same-origin',
  });

  if (!res.ok) {
    let errMsg = `Erro HTTP ${res.status}`;
    try {
      const parsed = await res.json();
      if (parsed?.error) errMsg = parsed.error;
    } catch {
      // ignore json parse failure
    }
    throw new Error(errMsg);
  }

  return res.json() as Promise<T>;
}

export function formatCurrency(value: number | string, currency = 'AOA'): string {
  const num = typeof value === 'string' ? parseFloat(value) : value;
  const safe = Number.isFinite(num) ? num : 0;
  if (currency === 'AOA') {
    return `${safe.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AOA`;
  }
  if (currency === 'USD') {
    return `$${safe.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `€${safe.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatDateTimePt(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
