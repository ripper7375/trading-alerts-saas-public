// Jest resolves '@vercel/analytics/react' through its "browser" export
// condition, which is an ES module it cannot load. The component only injects
// the analytics script, so tests get an empty one.
module.exports = {
  Analytics: () => null,
  track: () => undefined,
};
