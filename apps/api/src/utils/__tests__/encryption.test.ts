import { createCipheriv, randomBytes, scryptSync } from 'crypto';
import { describe, expect, it } from 'vitest';

import { env } from '../../config/env';
import { decrypt, encrypt } from '../encryption';

describe('encryption utility', () => {
  it('encrypt then decrypt roundtrip', () => {
    const plaintext = 'sensitive-payload-12345-!@#$%^&*()';
    const encrypted = encrypt(plaintext);
    expect(encrypted).not.toBe(plaintext);
    const decrypted = decrypt(encrypted);
    expect(decrypted).toBe(plaintext);
  });

  it('a ciphertext produced directly with node:crypto aes-256-gcm and a 16-byte tag in the layout the code reads decrypts correctly', () => {
    const plaintext = 'direct-crypto-aes-256-gcm-verification';
    const key = scryptSync(env.ENCRYPTION_KEY, 'edgecloud-salt', 32);
    const salt = randomBytes(32);
    const iv = randomBytes(16);

    const cipher = createCipheriv('aes-256-gcm', key, iv);
    let ciphertext = cipher.update(plaintext, 'utf8', 'base64');
    ciphertext += cipher.final('base64');
    const authTag = cipher.getAuthTag();
    expect(authTag.length).toBe(16);

    // Layout: salt (32) + iv (16) + authTag (16) + ciphertext (variable)
    const combined = Buffer.concat([
      salt,
      iv,
      authTag,
      Buffer.from(ciphertext, 'base64'),
    ]).toString('base64');

    const decrypted = decrypt(combined);
    expect(decrypted).toBe(plaintext);
  });

  it('a tampered ciphertext throws', () => {
    const plaintext = 'tamper-test-payload';
    const encrypted = encrypt(plaintext);
    const buffer = Buffer.from(encrypted, 'base64');

    // Tamper with ciphertext portion (after 64-byte header: 32 salt + 16 iv + 16 authTag)
    const lastByte = buffer[buffer.length - 1] ?? 0;
    buffer[buffer.length - 1] = lastByte ^ 0xff;
    const tampered = buffer.toString('base64');

    expect(() => decrypt(tampered)).toThrow(/Decryption failed/);
  });

  it('a wrong-length tag throws', () => {
    const salt = randomBytes(32);
    const iv = randomBytes(16);
    const wrongLengthTag = randomBytes(12); // 12 bytes instead of 16

    // Less than 64 bytes total so authTag.subarray(48, 64) produces length < 16
    const shortBuffer = Buffer.concat([salt, iv, wrongLengthTag]);
    const encoded = shortBuffer.toString('base64');

    expect(() => decrypt(encoded)).toThrow(/Invalid authentication tag length/);
  });
});
