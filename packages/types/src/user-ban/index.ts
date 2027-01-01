/**
 * @trading-alerts/types/user-ban — isomorphic shared definitions for the user-ban system.
 *
 * Envelope schema, rule catalog, severity points, modes, error codes and the `user_ban.*`
 * `SystemConfig` registry (design v1.2 §8, §14). Safe to import from client and server code: it
 * uses no Node API. The Node-only helpers (key ring, client-IP resolver) are in
 * `@trading-alerts/types/user-ban-server`. Neither subpath is re-exported from the root barrel.
 *
 * @module @trading-alerts/types/user-ban
 */

export * from './modes';
export * from './severity';
export * from './rules';
export * from './errors';
export * from './envelope';
export * from './config';
export * from './identity';
export * from './signup';
export * from './detection';
export * from './object-access';
export * from './secret-access';
