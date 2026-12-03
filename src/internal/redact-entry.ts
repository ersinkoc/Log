/**
 * @oxog/log - Entry redaction
 *
 * Applies the logger's `redact` paths to a log entry before it reaches events
 * and transports.
 *
 * Path rules:
 * - A bare name (`'password'`) matches that key at any depth, inside nested
 *   objects and arrays.
 * - A dotted path (`'user.token'`) is anchored at the entry root. Arrays along
 *   the way are looked through, so `'items.secret'` covers every element of
 *   `items`; `'items.*.secret'`, `'items[*].secret'` and `'items.0.secret'`
 *   address elements explicitly. `*` matches any single key.
 * - Key comparison ignores case.
 *
 * The caller's objects are never modified: only the objects on a path that
 * changes are copied, everything else is shared.
 *
 * @internal
 */

/** Written in place of a reference back to an enclosing object. */
const CIRCULAR = '[Circular]';

/** A path segment that addresses an array index. */
const INDEX = /^\d+$/;

/** Entry metadata the logger and transports rely on; never redacted at the root. */
const PROTECTED_ROOT_KEYS = new Set(['level', 'levelName', 'time', 'msg']);

/** Pre-processed redaction paths. */
export interface CompiledRedaction {
  /** Bare key names, lower-cased, matched at any depth. */
  anywhere: Set<string>;
  /** Root-anchored paths split into lower-cased segments. */
  anchored: string[][];
}

/** A partially matched anchored path: pattern index and next segment. */
type State = readonly [pattern: number, position: number];

/** Compile redaction paths once per logger. */
export function compileRedaction(paths: readonly string[]): CompiledRedaction {
  const anywhere = new Set<string>();
  const anchored: string[][] = [];

  for (const path of paths) {
    if (typeof path !== 'string') continue;
    const segments = path
      // a[*].b / a[0].b -> a.*.b / a.0.b
      .replace(/\[(\*|\d+)\]/g, '.$1')
      .split('.')
      .filter((segment) => segment.length > 0)
      .map((segment) => segment.toLowerCase());

    if (segments.length === 0) continue;
    if (segments.length === 1 && segments[0] !== '*') {
      anywhere.add(segments[0]!);
    } else {
      anchored.push(segments);
    }
  }

  return { anywhere, anchored };
}

/** True when no path is configured. */
export function isEmptyRedaction(compiled: CompiledRedaction): boolean {
  return compiled.anywhere.size === 0 && compiled.anchored.length === 0;
}

/**
 * Return a copy of `entry` with every matching field replaced by `placeholder`.
 * Returns `entry` itself when nothing matched.
 */
export function redactEntryFields<T extends Record<string, unknown>>(
  entry: T,
  compiled: CompiledRedaction,
  placeholder: string
): T {
  if (isEmptyRedaction(compiled)) return entry;

  const rootStates: State[] = compiled.anchored.map((_, index) => [index, 0] as const);
  const walker = new Walker(compiled, placeholder);
  return walker.walk(entry, rootStates, true) as T;
}

class Walker {
  private readonly ancestors = new Set<object>();

  constructor(
    private readonly compiled: CompiledRedaction,
    private readonly placeholder: string
  ) {}

  walk(value: unknown, states: readonly State[], isRoot = false): unknown {
    if (value === null || typeof value !== 'object') return value;
    if (isLeafObject(value)) return value;
    if (this.ancestors.has(value)) return CIRCULAR;

    this.ancestors.add(value);
    try {
      if (hasToJSON(value)) {
        // Transports serialize what toJSON() returns, so that is what gets
        // redacted. The original is kept when nothing in it matched.
        let json: unknown = value;
        try {
          json = value.toJSON('');
        } catch {
          // Serializing will throw too; leave the value as it is.
        }
        if (json !== value) {
          const replaced = this.walk(json, states);
          return replaced === json ? value : replaced;
        }
      }
      if (Array.isArray(value)) return this.walkList(value, states);
      if (value instanceof Set) {
        const list = Array.from(value);
        const result = this.walkList(list, states);
        return result === list ? value : new Set(result);
      }
      if (value instanceof Map) return this.walkMap(value, states);
      return this.walkObject(value as Record<string, unknown>, states, isRoot);
    } finally {
      this.ancestors.delete(value);
    }
  }

  /** Advance anchored states over an object key; report a completed match. */
  private stepKey(states: readonly State[], key: string): { next: State[]; matched: boolean } {
    const next: State[] = [];
    let matched = false;
    for (const [pattern, position] of states) {
      const segments = this.compiled.anchored[pattern]!;
      const segment = segments[position]!;
      if (segment === '*' || segment === key) {
        if (position + 1 === segments.length) matched = true;
        else next.push([pattern, position + 1]);
      }
    }
    return { next, matched };
  }

  /**
   * Array elements: a `*` or numeric segment addresses the index; a name
   * segment looks through the array and applies to each element.
   */
  private stepIndex(states: readonly State[], index: number): { next: State[]; matched: boolean } {
    const next: State[] = [];
    let matched = false;
    const key = String(index);
    for (const state of states) {
      const [pattern, position] = state;
      const segments = this.compiled.anchored[pattern]!;
      const segment = segments[position]!;
      if (segment === '*' || INDEX.test(segment)) {
        if (segment === '*' || segment === key) {
          if (position + 1 === segments.length) matched = true;
          else next.push([pattern, position + 1]);
        }
      } else {
        next.push(state);
      }
    }
    return { next, matched };
  }

  private walkList(list: unknown[], states: readonly State[]): unknown[] {
    let copy: unknown[] | undefined;
    for (let i = 0; i < list.length; i++) {
      const { next, matched } = this.stepIndex(states, i);
      const original = list[i];
      const replaced = matched ? this.placeholder : this.walk(original, next);
      if (replaced !== original) {
        copy ??= list.slice();
        copy[i] = replaced;
      }
    }
    return copy ?? list;
  }

  private walkMap(map: Map<unknown, unknown>, states: readonly State[]): Map<unknown, unknown> {
    let copy: Map<unknown, unknown> | undefined;
    for (const [key, original] of map) {
      const replaced = this.walkProperty(String(key), original, states);
      if (replaced !== original) {
        copy ??= new Map(map);
        copy.set(key, replaced);
      }
    }
    return copy ?? map;
  }

  private walkObject(
    obj: Record<string, unknown>,
    states: readonly State[],
    isRoot: boolean
  ): Record<string, unknown> {
    let copy: Record<string, unknown> | undefined;
    for (const key of Object.keys(obj)) {
      if (isRoot && PROTECTED_ROOT_KEYS.has(key)) continue;

      const original = obj[key];
      const replaced = this.walkProperty(key, original, states);
      if (replaced !== original) {
        copy ??= copyObject(obj);
        copy[key] = replaced;
      }
    }
    return copy ?? obj;
  }

  private walkProperty(key: string, value: unknown, states: readonly State[]): unknown {
    const lower = key.toLowerCase();
    if (this.compiled.anywhere.has(lower)) return this.placeholder;
    const { next, matched } = this.stepKey(states, lower);
    if (matched) return this.placeholder;
    return this.walk(value, next);
  }
}

/** Objects serialized as a single value: nothing inside them to redact. */
function isLeafObject(value: object): boolean {
  return (
    value instanceof Date ||
    value instanceof RegExp ||
    ArrayBuffer.isView(value) ||
    value instanceof ArrayBuffer
  );
}

/** Objects JSON.stringify replaces with their toJSON() result. */
function hasToJSON(value: object): value is { toJSON(key: string): unknown } {
  return typeof (value as { toJSON?: unknown }).toJSON === 'function';
}

/**
 * Shallow copy that serializes like the original. Errors keep the fields the
 * JSON formatter writes for them (their own ones are not enumerable).
 */
function copyObject(obj: Record<string, unknown>): Record<string, unknown> {
  if (obj instanceof Error) {
    return Object.assign({ name: obj.name, message: obj.message, stack: obj.stack }, obj);
  }
  return { ...obj };
}
