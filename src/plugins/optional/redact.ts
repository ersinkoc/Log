/**
 * @oxog/log - Redact Plugin
 *
 * Masks sensitive data in log entries.
 *
 * @packageDocumentation
 */

import type { Plugin } from '@oxog/types';
import type { LogContext, LogEntry } from '../../types.js';
import { redactFields } from '../../utils/redact.js';
import { REDACTED_VALUE } from '../../constants.js';
import { redactPlaceholders } from '../../internal/registry.js';

/**
 * Redact plugin configuration options.
 */
export interface RedactPluginOptions {
  /** Field paths to redact */
  paths?: string[];

  /** Placeholder text for redacted values */
  placeholder?: string;
}

/**
 * Redact plugin for masking sensitive data.
 *
 * This plugin:
 * - Masks specified fields with placeholder in every entry, before events and
 *   transports see it (in addition to the logger's `redact` option)
 * - A bare name (`'password'`) matches that key at any depth
 * - Dotted paths (`'user.token'`) start at the entry root; arrays on the way
 *   are looked through, and `*` / `[*]` match any key or index
 *
 * Accepts the options object or, as a shorthand, the array of paths.
 *
 * @example
 * ```typescript
 * import { redactPlugin } from '@oxog/log/plugins';
 *
 * logger.use(redactPlugin({
 *   paths: ['password', 'user.token', 'headers.authorization']
 * }));
 * ```
 */
export function redactPlugin(options: RedactPluginOptions | string[] = {}): Plugin<LogContext> {
  const opts: RedactPluginOptions = Array.isArray(options) ? { paths: options } : options;
  return {
    name: 'redact',
    version: '1.0.0',

    install(kernel) {
      const ctx = kernel.getContext();
      // Keep the paths from the logger's `redact` option and add the plugin's.
      const paths = [...new Set([...(ctx.redactPaths ?? []), ...(opts.paths ?? [])])];
      const placeholder = opts.placeholder || REDACTED_VALUE;

      // Store configuration in context; the logger applies it to every entry.
      ctx.redactPaths = paths;
      redactPlaceholders.set(ctx, placeholder);

      // Expose redaction function
      (kernel as unknown as { redact: (entry: LogEntry) => LogEntry }).redact = (entry) => {
        return redactEntry(entry, paths, placeholder);
      };
    },
  };
}

/**
 * Redact sensitive fields from a log entry.
 */
export function redactEntry(
  entry: LogEntry,
  paths: string[],
  placeholder = REDACTED_VALUE
): LogEntry {
  if (paths.length === 0) {
    return entry;
  }

  return redactFields(entry, paths, placeholder);
}

export default redactPlugin;
