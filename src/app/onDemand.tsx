import { useEffect, useState, type ComponentType } from 'react';

/**
 * A page whose code is downloaded the first time it's shown, or before that with `load()`. Nothing is drawn until it's here;
 * a download that fails goes to the `ErrorBoundary` around it.
 * Not React's `lazy`: that leaves the page blank for up to 0.3 seconds, even when its code has already arrived.
 */
export function onDemand<P extends object>(download: () => Promise<ComponentType<P>>) {
  let Page: ComponentType<P> | undefined;
  const load = async () => { Page ??= await download(); };
  function OnDemand(props: P) {
    const [here, setHere] = useState(!!Page);
    const [error, setError] = useState<unknown>();
    useEffect(() => { if (!here) load().then(() => setHere(true), setError); }, [here]);
    if (error) throw error;
    return Page ? <Page {...props} /> : null;
  }
  return Object.assign(OnDemand, { load });
}
