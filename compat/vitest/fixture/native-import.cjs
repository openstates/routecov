// Loaded with createRequire, so Node evaluates it directly and this import() is Node's own,
// as it is for a provider installed in node_modules. A dynamic import inside
// spike-provider.js would be rewritten by Vitest's module runner instead.
module.exports = (url) => import(url);
