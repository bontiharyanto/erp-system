/**
 * ULID-inspired identifier generator.
 *
 * Format: <PREFIX>_<TIMESTAMP36><RANDOM6>
 *   TIMESTAMP36 : Date.now() base-36 (uppercased) — monotonic-ish, sortable
 *   RANDOM6     : 6 chars of crypto-quality randomness base-36
 *
 * Not standards-ULID but preserves the important properties: sortable,
 * collision-resistant, and human-copyable.
 */

const IdGenerator = (function () {
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

  function randomChars(n) {
    let out = '';
    // Utilities.getUuid gives us 32 hex chars of entropy per call; reuse.
    while (out.length < n) {
      const chunk = Utilities.getUuid().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      for (let i = 0; i < chunk.length && out.length < n; i++) {
        const c = chunk.charAt(i);
        if (ALPHABET.indexOf(c) !== -1) out += c;
      }
    }
    return out;
  }

  /**
   * @param {string} prefix Short entity prefix, e.g. 'EMP'.
   * @returns {string} e.g. 'EMP_LX8K2H4A9M2F'
   */
  function generate(prefix) {
    if (!prefix) throw new Error('IdGenerator.generate requires a prefix.');
    const ts = Date.now().toString(36).toUpperCase();
    const rnd = randomChars(6);
    return prefix + '_' + ts + rnd;
  }

  /**
   * Build a friendly sequential number like "PRJ-2026-0007".
   * Requires a distinct counter key kept in ScriptProperties.
   *
   * @param {string} kind e.g. 'PROJECT'
   * @param {string} template e.g. 'PRJ-{year}-{seq:4}'
   * @returns {string}
   */
  function nextSequential(kind, template) {
    const props = PropertiesService.getScriptProperties();
    const year = new Date().getFullYear();
    const propKey = 'seq:' + kind + ':' + year;

    // Guarded by caller's LockService; this only bumps a counter.
    const current = parseInt(props.getProperty(propKey) || '0', 10);
    const next = current + 1;
    props.setProperty(propKey, String(next));

    return template
      .replace('{year}', String(year))
      .replace(/\{seq:(\d+)\}/, function (_m, width) {
        const w = parseInt(width, 10);
        return ('0000000000' + next).slice(-w);
      });
  }

  return {
    generate: generate,
    nextSequential: nextSequential,
  };
})();
