/**
 * detector.js - Database format detection module
 *
 * Inspects file header bytes and extensions to identify database formats.
 * Extensible: add new detectors to the DETECTORS array.
 */
const FormatDetector = (() => {

  const SQLITE_MAGIC = 'SQLite format 3\0';
  const SQLITE_EXTENSIONS = ['.db', '.sqlite', '.sqlite3', '.db3', '.s3db', '.sl3'];

  function toUint8Array(input) {
    if (!input) return null;
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) {
      return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    return null;
  }

  function bytesToAscii(bytes, start = 0, maxLen = 512) {
    if (!bytes || bytes.length === 0) return '';
    const end = Math.min(bytes.length, start + maxLen);
    let out = '';
    for (let i = start; i < end; i++) {
      out += String.fromCharCode(bytes[i]);
    }
    return out;
  }

  function isSqliteMagic(bytes) {
    if (!bytes || bytes.length < 16) return false;
    return bytesToAscii(bytes, 0, 16) === SQLITE_MAGIC;
  }

  function hasNullByte(bytes, maxLen = 512) {
    const end = Math.min(bytes.length, maxLen);
    for (let i = 0; i < end; i++) {
      if (bytes[i] === 0) return true;
    }
    return false;
  }

  /** Known format detector functions */
  const DETECTORS = [
    {
      name: 'SQLite',
      extensions: SQLITE_EXTENSIONS,
      detect(bytes) {
        return isSqliteMagic(bytes);
      },
      info: 'SQLite 3 database. Fully supported via SQL.js (WebAssembly).'
    },
    {
      name: 'SQL Script',
      extensions: ['.sql'],
      detect(bytes, filename) {
        if (getExtension(filename) === '.sql') return true;
        if (!bytes || bytes.length < 2) return false;
        if (hasNullByte(bytes, 512)) return false;

        let start = 0;
        // Skip UTF-8 BOM if present
        if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
          start = 3;
        }
        const sample = bytesToAscii(bytes, start, 512).trim();
        return /^(--|\/\*|#|CREATE\b|INSERT\b|DROP\b|SELECT\b|PRAGMA\b|BEGIN\b|USE\b|SET\b|REPLACE\b|WITH\b|ALTER\b)/i.test(sample);
      },
      info: 'SQL script or database dump (.sql). Parsed and executed into in-memory SQLite database.'
    },
    {
      name: 'Microsoft Access (ACCDB)',
      extensions: ['.accdb'],
      detect(bytes, filename) {
        if (!bytes || bytes.length < 4) return false;
        const isJetMagic = bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00;
        if (!isJetMagic) return false;
        if (bytes.length >= 19 && bytesToAscii(bytes, 4, 15) === 'Standard ACE DB') return true;
        return getExtension(filename) === '.accdb';
      },
      info: 'Microsoft Access (ACE) database. Not supported in browser - requires a dedicated engine or conversion.'
    },
    {
      name: 'Microsoft Access (MDB)',
      extensions: ['.mdb'],
      detect(bytes) {
        if (!bytes || bytes.length < 4) return false;
        return bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00;
      },
      info: 'Microsoft Access (Jet) database. Not supported in browser - requires a dedicated engine or conversion.'
    },
    {
      name: 'Berkeley DB',
      extensions: ['.db'],
      detect(bytes) {
        if (!bytes || bytes.length < 16) return false;
        // BDB magic at byte 12: 0x00053162 (big-endian) or little-endian equivalent
        const be = ((bytes[12] << 24) | (bytes[13] << 16) | (bytes[14] << 8) | bytes[15]) >>> 0;
        const le = ((bytes[15] << 24) | (bytes[14] << 16) | (bytes[13] << 8) | bytes[12]) >>> 0;
        return be === 0x00053162 || le === 0x00053162;
      },
      info: 'Berkeley DB file. Not supported in browser - requires the Berkeley DB engine.'
    },
    {
      name: 'H2 Database',
      extensions: ['.db', '.h2.db'],
      detect(bytes) {
        if (!bytes || bytes.length < 48) return false;
        const header = bytesToAscii(bytes, 0, 48);
        return header.includes('-- H2') || header.includes('H2 Database');
      },
      info: 'H2 Database (Java). Not supported in browser - requires the H2 Java engine.'
    },
    {
      name: 'Encrypted / Password-Protected',
      extensions: [],
      detect() {
        return false;
      },
      info: 'The file appears encrypted or password-protected. Cannot be opened without the correct key.'
    }
  ];

  /**
   * Detect the format of a database file.
   * @param {Uint8Array|ArrayBuffer} inputBytes  First N bytes of the file (at least 128 recommended)
   * @param {string} filename   Original filename
   * @returns {{ name: string, supported: boolean, info: string, extension: string, isSqlScript?: boolean }}
   */
  function detect(inputBytes, filename) {
    const bytes = toUint8Array(inputBytes) || new Uint8Array(0);
    const safeName = typeof filename === 'string' ? filename : '';
    const ext = getExtension(safeName);

    // Always prefer binary SQLite signature if present, even if renamed to .sql
    if (isSqliteMagic(bytes)) {
      return {
        name: 'SQLite',
        supported: true,
        info: 'SQLite 3 database. Fully supported via SQL.js (WebAssembly).',
        extension: ext,
        isSqlScript: false
      };
    }

    if (ext === '.sql') {
      return {
        name: 'SQL Script',
        supported: true,
        info: 'SQL script or dump file (.sql). Executed into in-memory SQLite database.',
        extension: ext,
        isSqlScript: true
      };
    }

    for (const d of DETECTORS) {
      if (d.detect(bytes, safeName)) {
        const isSupported = d.name === 'SQLite' || d.name === 'SQL Script';
        return {
          name: d.name,
          supported: isSupported,
          info: d.info,
          extension: ext,
          isSqlScript: d.name === 'SQL Script'
        };
      }
    }

    // Fallback: check extension
    if (SQLITE_EXTENSIONS.includes(ext)) {
      return {
        name: 'Unknown',
        supported: false,
        info: `The file has a "${ext}" extension but its header does not match any known database format. It may be corrupted, encrypted, or belong to an application-specific format.`,
        extension: ext
      };
    }

    return {
      name: 'Unknown',
      supported: false,
      info: 'Unknown file format. The file does not match any supported database format.',
      extension: ext
    };
  }

  /**
   * Validate that a file is a valid SQLite database by checking the header thoroughly.
   */
  function validateSQLiteHeader(inputBytes) {
    const bytes = toUint8Array(inputBytes);
    if (!bytes || bytes.length < 100) {
      return { valid: false, reason: 'File too small to be a valid SQLite database.' };
    }

    if (!isSqliteMagic(bytes)) {
      return { valid: false, reason: 'Missing SQLite file signature.' };
    }

    // Page size is at bytes 16-17 (big-endian), must be power of 2 between 512 and 65536
    const pageSize = (bytes[16] << 8) | bytes[17];
    // Page size 1 means 65536 in modern SQLite
    const actualPageSize = pageSize === 1 ? 65536 : pageSize;
    if (actualPageSize < 512 || actualPageSize > 65536 || (actualPageSize & (actualPageSize - 1)) !== 0) {
      return { valid: false, reason: `Invalid page size: ${actualPageSize}` };
    }

    return { valid: true, pageSize: actualPageSize };
  }

  function getExtension(filename) {
    if (typeof filename !== 'string' || !filename) return '';
    const dot = filename.lastIndexOf('.');
    return dot >= 0 ? filename.substring(dot).toLowerCase() : '';
  }

  /**
   * Get list of accepted file extensions for the file picker.
   */
  function getAcceptedExtensions() {
    return '.db,.sqlite,.sqlite3,.db3,.s3db,.sl3,.sql,.mdb,.accdb';
  }

  return { detect, validateSQLiteHeader, getAcceptedExtensions };
})();
