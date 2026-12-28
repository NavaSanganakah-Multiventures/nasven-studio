// A newer request or local selection change invalidates older responses even
// if the user switches back to the same value before a response arrives.
export function createRequestEpoch() {
  let epoch = 0;
  return {
    begin: () => ++epoch,
    invalidate: () => { epoch++; },
    isCurrent: request => request === epoch,
  };
}
