import { safeNextPath } from './sso-state';

describe('safeNextPath', () => {
  it.each([
    ['/dashboard', '/dashboard'],
    ['/tests/1?x=1', '/tests/1?x=1'],
    ['https://evil.az', '/dashboard'],
    ['//evil.az', '/dashboard'],
    ['/\\evil.az', '/dashboard'],
    ['/a\nb', '/dashboard'],
    ['/api/auth/sso/start', '/dashboard'],
    [undefined, '/dashboard'],
    ['', '/dashboard'],
  ])('%p → %p', (input, out) => expect(safeNextPath(input)).toBe(out));
});
