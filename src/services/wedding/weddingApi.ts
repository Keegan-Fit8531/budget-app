import type { WeddingAck, WeddingConfig } from './weddingConfig';
import type { WeddingCopy, WeddingOp } from './weddingCosts';

// The wedding planner's two functions for this app (in the planner's Supabase project, with plain `fetch`):
// paydays_wedding_pull gives the changes made in the planner that this app hasn't made yet, and
// paydays_wedding_push takes this app's copy of the goal's costs, with the changes it made.

export class WeddingError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

function explain(status: number, reply: { code?: string; message?: string } | null): string {
  if (reply?.code === 'PGRST202' || status === 404) return 'The wedding planner isn’t set up to sync yet.';
  // The planner's own words, e.g. that the link was replaced by a new one.
  if (reply?.code === 'P0001' && reply.message) return reply.message.slice(0, 200);
  if (status === 401 || status === 403) return 'The wedding planner didn’t accept this app. Connect again with a new link from its Budget page.';
  return `The wedding planner said ${status}. Try again in a moment.`;
}

async function rpc<T>(c: WeddingConfig, name: string, body: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${c.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: c.apikey, Authorization: `Bearer ${c.apikey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch { throw new WeddingError('Offline: couldn’t reach the wedding planner.', 0); }
  const reply = await res.json().catch(() => null) as unknown;
  if (!res.ok) throw new WeddingError(explain(res.status, reply as { code?: string; message?: string } | null), res.status);
  return reply as T;
}

const OPS = ['add', 'edit', 'delete'];
const isOp = (o: unknown): o is WeddingOp => {
  const x = o as WeddingOp | null;
  return !!x && typeof x.id === 'string' && OPS.includes(x.op) && typeof x.at === 'string' && typeof x.fields === 'object' && x.fields !== null;
};

/** The changes waiting in the planner, oldest first. */
export async function pullChanges(c: WeddingConfig): Promise<WeddingOp[]> {
  const reply = await rpc<{ ops?: unknown }>(c, 'paydays_wedding_pull', { p_key: c.key });
  if (!Array.isArray(reply?.ops)) throw new WeddingError('The wedding planner sent something this app can’t read.', 200);
  return reply.ops.filter(isOp);
}

/** Send this app's copy, with the changes made from the planner (`acks`). Says how many changes are still waiting there. */
export async function sendCopy(c: WeddingConfig, copy: WeddingCopy, acks: WeddingAck[]): Promise<{ syncedAt: string; waiting: number }> {
  const reply = await rpc<{ synced_at?: string; waiting?: number }>(c, 'paydays_wedding_push', { p_key: c.key, p_payload: { ...copy, acks } });
  return { syncedAt: reply?.synced_at ?? new Date().toISOString(), waiting: Number(reply?.waiting) || 0 };
}
