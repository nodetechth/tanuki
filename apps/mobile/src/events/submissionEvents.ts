type Listener = () => void;

const listeners = new Set<Listener>();

export function notifySubmissionChanged() {
  listeners.forEach((listener) => listener());
}

export function subscribeSubmissionChanged(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
