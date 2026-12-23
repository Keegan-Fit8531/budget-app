import { modelOf, readReaderConfig } from './config';
import { ReaderError } from './errors';

/** What to ask: how to answer, the question (text, or a file with it), and the form its answer has to be in. */
export interface Question { instructions: string; parts: unknown[]; schema: unknown; maxOutputTokens: number }

/**
 * Someone to put questions to: Gemini, with the key in Settings → Reading documents as it is now. Each answer is JSON text
 * ('' when it gave none). Throws a ReaderError when it can't. Gemini's code is loaded only now, so it stays out of the
 * app's first download.
 */
export async function asker(fetchImpl?: typeof fetch): Promise<(q: Question) => Promise<string>> {
  const conf = readReaderConfig();
  if (!conf) throw new ReaderError('no_key');
  const { answerOf, call, requestFor } = await import('./gemini');
  return async (q) => answerOf(await call({ key: conf.key, model: modelOf(conf) }, requestFor(q), fetchImpl));
}
