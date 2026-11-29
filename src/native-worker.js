/* Trusted fixed dispatcher. User-authored source never executes in this worker. */
const runtime = require("../safescript/src/runtime");
const budgetModule = require("../safescript/src/native-budget");
const globals = runtime.debugGlobals(Math.random);
self.postMessage({ ready: true });
self.onmessage = (event) => {
  const { id, request, maxBytes } = event.data;
  try {
    const budget = budgetModule.create(globals, { maxMemory: maxBytes });
    let receiver,
      method = request.method;
    if (request.kind === "string") receiver = request.receiver;
    else if (request.kind === "regexp") {
      receiver = new RegExp(request.source, request.flags);
      receiver.lastIndex = request.lastIndex;
    } else if (request.kind === "json") receiver = globals.JSON;
    else throw Error("Unsupported protected operation");
    const proto =
      request.kind === "string"
        ? String.prototype
        : request.kind === "regexp"
          ? RegExp.prototype
          : globals.JSON;
    if (method === "constructor" || typeof proto[method] !== "function")
      throw Error("Unsupported protected method");
    const fn = proto[method],
      args = request.args || [];
    // Structured cloning resets RegExp.lastIndex; preserve native call semantics.
    for (const entry of request.regexArguments || [])
      if (args[entry.index] instanceof RegExp)
        args[entry.index].lastIndex = entry.lastIndex;
    const value = budget.invoke(fn, receiver, args, () =>
      runtime.__call.apply(null, [receiver, method, ...args]),
    );
    if (value && typeof value.next === "function")
      throw Error("Native iterators require an explicit adapter");
    budget.size(value);
    self.postMessage({
      id,
      value,
      lastIndex: receiver instanceof RegExp ? receiver.lastIndex : undefined,
      regexArguments: (request.regexArguments || []).map(({ index }) => ({
        index,
        lastIndex: args[index].lastIndex,
      })),
    });
  } catch (error) {
    self.postMessage({ id, error: String(error.message || error) });
  }
};
