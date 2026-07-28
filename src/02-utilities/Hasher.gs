/**
 * Password hashing utility.
 *
 * Apps Script has no native bcrypt/argon2. We use a PBKDF2-style loop over
 * HMAC-SHA-256 with a per-user 16-byte salt and a server-side pepper stored
 * as a Script Property (`PASSWORD_PEPPER`). The pepper is NEVER stored in
 * the spreadsheet or source. This is a v1 acceptable-baseline; migrate to
 * a proper library when Apps Script exposes one, or move auth to Cloud SQL
 * with pgcrypto/bcrypt.
 *
 * Storage format (single string column):
 *   pbkdf2_sha256$<iterations>$<saltB64>$<hashB64>
 */

const Hasher = (function () {
  const ALGO_TAG = 'pbkdf2_sha256';

  function bytesToB64(bytes) {
    return Utilities.base64Encode(bytes);
  }

  function b64ToBytes(str) {
    return Utilities.base64Decode(str);
  }

  function randomSalt(nBytes) {
    // Utilities.getUuid gives 128 bits of entropy; repeat for larger salts.
    const bytes = [];
    while (bytes.length < nBytes) {
      const uuid = Utilities.getUuid().replace(/-/g, '');
      for (let i = 0; i < uuid.length && bytes.length < nBytes; i += 2) {
        bytes.push(parseInt(uuid.substr(i, 2), 16));
      }
    }
    return bytes;
  }

  function pepper() {
    const p = PropertiesService.getScriptProperties().getProperty('PASSWORD_PEPPER');
    if (!p) {
      throw new Error(
        'Missing Script Property PASSWORD_PEPPER. Set it via Apps Script editor: ' +
          'Project Settings → Script Properties → Add.'
      );
    }
    return p;
  }

  function stringToBytes(s) {
    // UTF-8 encode via Blob; Apps Script has no native TextEncoder.
    return Utilities.newBlob(s).getBytes();
  }

  function hmacSha256(keyBytes, messageBytes) {
    // computeHmacSignature accepts either (algo, string, string) or
    // (algo, byte[], byte[]); mixing types throws at runtime. We normalize
    // both operands to byte[].
    return Utilities.computeHmacSignature(
      Utilities.MacAlgorithm.HMAC_SHA_256,
      messageBytes,
      keyBytes
    );
  }

  function stretch(passwordStr, saltBytes, iterations) {
    // Iterate: h_0 = HMAC(pw+pepper, salt); h_{i+1} = HMAC(pw+pepper, h_i)
    const keyBytes = stringToBytes(passwordStr + pepper());
    let block = saltBytes.slice();
    for (let i = 0; i < iterations; i++) {
      block = hmacSha256(keyBytes, block);
    }
    return block;
  }

  /**
   * @param {string} password Plaintext (never logged).
   * @returns {string} Storage-formatted hash.
   */
  function hash(password) {
    const iterations = Config.PASSWORD.HASH_ITERATIONS;
    const saltBytes = randomSalt(Config.PASSWORD.SALT_BYTES);
    const hashed = stretch(password, saltBytes, iterations);
    return (
      ALGO_TAG +
      '$' +
      iterations +
      '$' +
      bytesToB64(saltBytes) +
      '$' +
      bytesToB64(hashed)
    );
  }

  /**
   * Constant-time-ish string comparison.
   */
  function safeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
  }

  /**
   * @param {string} password Plaintext candidate.
   * @param {string} stored The previously-stored formatted hash.
   * @returns {boolean}
   */
  function verify(password, stored) {
    if (!stored || typeof stored !== 'string') return false;
    const parts = stored.split('$');
    if (parts.length !== 4 || parts[0] !== ALGO_TAG) return false;
    const iterations = parseInt(parts[1], 10);
    const saltBytes = b64ToBytes(parts[2]);
    const expectedB64 = parts[3];
    const hashed = stretch(password, saltBytes, iterations);
    return safeEqual(expectedB64, bytesToB64(hashed));
  }

  return {
    hash: hash,
    verify: verify,
  };
})();
