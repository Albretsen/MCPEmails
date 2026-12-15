// Next queues separate server actions. Combine lookups started in one render
// while keeping each account's cache, retries and unsaved edits independent.
export function calendarBatch(fetchLists) {
  const queue = [];
  async function flush() {
    while (queue.length) {
      const batch = queue.splice(0, 4);
      try {
        const lists = await fetchLists(batch.map(item => item.request));
        batch.forEach(({resolve}, i) => resolve(lists[i] ?? null));
      } catch (error) {
        batch.forEach(({reject}) => reject(error));
      }
    }
  }
  return (id, revision) => new Promise((resolve, reject) => {
    queue.push({request:{id, revision}, resolve, reject});
    if (queue.length === 1) queueMicrotask(flush);
  });
}
