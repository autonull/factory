import { describe, expect, it } from 'vitest';
import { authorized, tokenFromRequest } from '../apps/backend/src/auth';

describe('token auth', () => {
  it('allows all connections when no token is configured', () => {
    expect(authorized('/ws', {}, '')).toBe(true);
  });

  it('accepts a query token or a bearer header', () => {
    expect(authorized('/ws?token=secret', {}, 'secret')).toBe(true);
    expect(authorized('/ws', { authorization: 'Bearer secret' }, 'secret')).toBe(true);
    expect(tokenFromRequest('/ws?token=secret', {})).toBe('secret');
    expect(tokenFromRequest('/ws', { authorization: ['Bearer secret'] })).toBe('secret');
  });

  it('rejects a missing or wrong token', () => {
    expect(authorized('/ws', {}, 'secret')).toBe(false);
    expect(authorized('/ws?token=wrong', {}, 'secret')).toBe(false);
    expect(authorized('/ws', { authorization: 'Bearer wrong' }, 'secret')).toBe(false);
    expect(authorized('/ws?token=secret', { authorization: 'Bearer wrong' }, 'secret')).toBe(true);
  });
});
