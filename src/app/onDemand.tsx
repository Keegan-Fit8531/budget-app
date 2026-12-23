import { useEffect, useState, type ComponentType } from 'react';

/**
 * A page whose code is downloaded the first time it's shown, or before that with `load()`. Until it's here nothing is drawn,
 * then, on a weak signal, that it's loading; a download that fails goes to the `ErrorBoundary` around it.
 * Not React's `lazy`: that leaves the page blank for up to 0.3 seconds, even when its code has already arrived.
 */
export function onDemand<P extends object>(download: () => Promise<ComponentType<P>>) {
  let Page: ComponentType<P> | undefined;
  const load = async () => { Page ??= await download(); };
  function OnDemand(props: P) {
    const [here, setHere] = useState(!!Page);
    const [error, setError] = useState<unknown>();
    const [slow, setSlow] = useState(false);
    useEffect(() => {
      if (here) return;
      load().then(() => setHere(true), setError);
      const t = setTimeout(() => setSlow(true), 400);
      return () => clearTimeout(t);
    }, [here]);
    if (error) throw error;
    if (Page) return <Page {...props} />;
    return slow ? <p className="muted" role="status">Loading…</p> : null;
  }
  return Object.assign(OnDemand, { load });
}
