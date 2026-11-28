type Listener = () => void;

const runtime = globalThis as typeof globalThis & {
  devgraphIndexUpdateListeners?: Map<string, Set<Listener>>;
};
const listenersByIndex = runtime.devgraphIndexUpdateListeners ??= new Map();

// Route bundles in the same process share listeners. The stream also checks
// status on a timer for callbacks handled by a different process.
export function subscribeToIndexUpdates(indexId: string, listener: Listener): Listener {
  let listeners = listenersByIndex.get(indexId);
  if (!listeners) {
    listeners = new Set();
    listenersByIndex.set(indexId, listeners);
  }
  const subscribed = listeners;
  subscribed.add(listener);
  return () => {
    subscribed.delete(listener);
    if (subscribed.size === 0 && listenersByIndex.get(indexId) === subscribed) listenersByIndex.delete(indexId);
  };
}

export function notifyIndexUpdate(indexId: string): void {
  listenersByIndex.get(indexId)?.forEach(listener => listener());
}
