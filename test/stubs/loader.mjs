export async function resolve(specifier, context, nextResolve) {
  if (specifier === "herdr") return { url: new URL("./herdr.mjs", import.meta.url).href, shortCircuit: true };
  return nextResolve(specifier, context);
}
