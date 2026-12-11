// A bounded FIFO keeps shared provider/SQLite refreshes serialized. Distinct
// force/ticker requests are never coalesced, and a rejected task releases its slot.
function createRefreshQueue({ maxPending = 32 } = {}) {
  if (!Number.isInteger(maxPending) || maxPending < 1) throw new Error('Invalid refresh queue capacity.');
  let active = false;
  const pending = [];
  function drain() {
    if (active || !pending.length) return;
    active = true;
    const { task, resolve, reject } = pending.shift();
    Promise.resolve().then(task).then(resolve,reject).finally(() => { active=false; drain(); });
  }
  return {
    run(task) {
      if (pending.length >= maxPending) return Promise.reject(new Error('Refresh queue is full; retry later.'));
      return new Promise((resolve,reject)=>{pending.push({task,resolve,reject});drain();});
    },
    status() { return { active: Number(active), pending: pending.length, maxPending }; },
  };
}
module.exports = { createRefreshQueue };
