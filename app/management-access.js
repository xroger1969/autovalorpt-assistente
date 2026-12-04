// Session visibility only. The editor authorises every read and write again;
// no cookie, credential or authentication result is kept in browser storage.
export function createManagementAccess({ fetchImpl = globalThis.fetch, onChange = () => {} } = {}) {
  let generation = 0;
  let controller = null;

  function clear() {
    generation++;
    controller?.abort();
    controller = null;
    onChange(false);
  }

  async function refresh() {
    const current = ++generation;
    controller?.abort();
    const request = new AbortController();
    controller = request;
    onChange(false);
    const timer = setTimeout(() => request.abort(), 5000);
    try {
      const response = await fetchImpl('/api/admin-session', {
        method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        signal: request.signal, headers: { Accept: 'application/json' },
      });
      if (!response.ok || response.redirected) throw new Error('session_unavailable');
      const session = await response.json();
      if (current === generation && !request.signal.aborted) onChange(session?.ok === true && session.authenticated === true);
    } catch {
      if (current === generation) onChange(false);
    } finally {
      clearTimeout(timer);
      if (current === generation) controller = null;
    }
  }

  return { refresh, clear };
}
