/* A shared serial worker; watchdogs terminate an operation without blocking the editor. */
let worker = null,
  ready = null,
  pending = new Map(),
  sequence = 0,
  queue = Promise.resolve();
let workerSource = "";
const stats = { completed: 0, terminated: 0 };
function stop(error) {
  if (worker) worker.terminate();
  worker = null;
  ready = null;
  for (const job of pending.values()) job.reject(error);
  pending.clear();
}
function start() {
  if (ready) return ready;
  ready = new Promise((resolve, reject) => {
    if (typeof Worker === "undefined" || !workerSource) {
      reject(Error("Protected computation requires browser worker support"));
      return;
    }
    const url = URL.createObjectURL(
      new Blob([workerSource], { type: "text/javascript" }),
    );
    try {
      worker = new Worker(url);
    } catch (e) {
      reject(
        Error(
          "Cannot start protected computation; allow blob workers in the host policy",
        ),
      );
      URL.revokeObjectURL(url);
      return;
    }
    URL.revokeObjectURL(url);
    const timer = setTimeout(() => {
      reject(Error("Protected computation worker could not start"));
      stop(Error("Protected computation worker could not start"));
    }, 5000);
    worker.onmessage = (event) => {
      const data = event.data;
      if (data.ready) {
        clearTimeout(timer);
        resolve();
        return;
      }
      const job = pending.get(data.id);
      if (!job) return;
      pending.delete(data.id);
      data.error ? job.reject(Error(data.error)) : job.resolve(data);
    };
    worker.onerror = (event) => {
      clearTimeout(timer);
      reject(Error(event.message || "Protected computation failed"));
      stop(Error("Protected computation worker failed"));
    };
  });
  return ready;
}
function execute(request, limits = {}) {
  const job = async () => {
    await start();
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(
        () => {
          stats.terminated++;
          stop(
            Error("SafeScript: native operation timed out; worker terminated"),
          );
        },
        Math.min(limits.timeoutMs || 250, 1000),
      );
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          stats.completed++;
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      try {
        worker.postMessage({
          id,
          request,
          maxBytes: Math.min(limits.maxBytes || 16777216, 16777216),
        });
      } catch (e) {
        clearTimeout(timer);
        pending.delete(id);
        reject(
          Error(
            "SafeScript: operation contains values that cannot cross the protected boundary",
          ),
        );
      }
    });
  };
  const result = queue.then(job, job);
  queue = result.catch(() => {});
  return result;
}
exports.configure = (source) => {
  stop(Error("Protected computation reconfigured"));
  workerSource = source;
};
exports.execute = execute;
exports.stop = () => stop(Error("Protected computation stopped"));
exports.stats = () => ({ ...stats });
