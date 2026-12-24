// The one place a file's bytes become text. Lede is UTF-8 (spec section 2): bytes that are not are refused by name, because decoding them
// anyway gives a page of wrong characters that every later check calls ok (D94).

/** Bytes that are not UTF-8 text. `kind` is what they look like. */
export class EncodingError extends Error {
  kind: 'utf-16' | 'binary' | 'invalid';
  constructor(kind: EncodingError['kind']) {
    super(
      {
        'utf-16': 'the text is UTF-16; save the file as UTF-8',
        binary: 'the file holds NUL bytes, so it is not a text file',
        invalid: 'the text is not valid UTF-8; save the file as UTF-8',
      }[kind],
    );
    this.kind = kind;
  }
}

const strict = new TextDecoder('utf-8', { fatal: true });

/** `bytes` as text, without a UTF-8 byte order mark. Throws an `EncodingError` for anything but UTF-8 text. */
export function decode(bytes: Uint8Array): string {
  const nul = bytes.indexOf(0);
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) throw new EncodingError('utf-16');
  // ASCII in UTF-16 with no byte order mark is valid UTF-8 with a NUL at every other byte.
  if (nul >= 0) throw new EncodingError(nul < 2 && bytes[nul + 2] === 0 ? 'utf-16' : 'binary');
  try {
    return strict.decode(bytes);
  } catch {
    throw new EncodingError('invalid');
  }
}
