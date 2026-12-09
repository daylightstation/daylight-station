/**
 * Per-app call defaults for a shared AI gateway view.
 *
 * The shared adapter's own default model applies to every app that names none.
 * An app that configures a model gets it here, filled into each chat call whose
 * caller did not choose one. The reasoning effort for reasoning-model families
 * (gpt-5 onward, o-series) is the adapter's: 'none' unless the caller set one.
 */
const CHAT_METHODS = Object.freeze({ chat: 1, chatWithImage: 2, chatStructured: 1 });
const REASONING_MODEL = /^(gpt-5|o[134])/;

export function isReasoningModel(model) {
  return typeof model === 'string' && REASONING_MODEL.test(model);
}

export function withCallDefaults(gateway, { model } = {}) {
  if (!gateway || typeof model !== 'string' || !model.trim()) return gateway;
  const fill = (options) => {
    const base = options && typeof options === 'object' ? options : {};
    return base.model ? base : { ...base, model };
  };
  return new Proxy(gateway, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      // Consumers narrow their view (feature tags) with scoped(); the narrowed view keeps the defaults.
      if (prop === 'scoped' && typeof value === 'function') return (...args) => withCallDefaults(value.apply(target, args), { model });
      if (typeof value !== 'function' || !Object.hasOwn(CHAT_METHODS, prop)) return value;
      const index = CHAT_METHODS[prop];
      return (...args) => {
        const callArgs = [...args];
        while (callArgs.length <= index) callArgs.push(undefined);
        callArgs[index] = fill(callArgs[index]);
        return value.apply(target, callArgs);
      };
    },
  });
}

export default withCallDefaults;
