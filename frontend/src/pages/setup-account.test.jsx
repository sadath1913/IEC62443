import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import SetupAccount from './SetupAccount';
import api from '../api/axios';

global.IS_REACT_ACT_ENVIRONMENT = true;
jest.mock('../api/axios', () => ({ __esModule: true, default: { post: jest.fn() }, apiErrMsg: e => (e && e.message) || String(e) }));
jest.mock('../components/Logo', () => () => null);

let host, root;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const mount = async () => { await act(async () => { root.render(<MemoryRouter><SetupAccount /></MemoryRouter>); }); await flush(); };
const type = (el, v) => act(() => {
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); api.post.mockReset(); });
afterEach(() => { act(() => root.unmount()); host.remove(); window.history.replaceState(null, '', '/'); });

describe('SetupAccount page', () => {
  test('reads the token from the URL fragment, removes it from the address bar, and validates it', async () => {
    window.history.replaceState(null, '', '/setup-account#token=abc123');
    api.post.mockResolvedValueOnce({ data: { valid: true, first_name: 'Nina', username: 'nina', email: 'n***@example.com' } });
    await mount();
    expect(window.location.hash).toBe('');                                         // token scrubbed from the URL
    expect(api.post).toHaveBeenCalledWith('/auth/setup-account/check/', { token: 'abc123' });
    expect(host.textContent).toContain('Hello Nina');
    expect(host.querySelector('#setup-pw')).not.toBeNull();
  });

  test('without a token it explains what to do and shows no form', async () => {
    window.history.replaceState(null, '', '/setup-account');
    await mount();
    expect(api.post).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]').textContent).toContain('secure link');
    expect(host.querySelector('#setup-pw')).toBeNull();
  });

  test('an expired / used link shows a clear error and how to fix it', async () => {
    window.history.replaceState(null, '', '/setup-account#token=old');
    api.post.mockRejectedValueOnce(new Error('This setup link is invalid, has already been used, or has expired.'));
    await mount();
    expect(host.querySelector('[role="alert"]').textContent).toMatch(/expired/);
    expect(host.textContent).toContain('resend the setup email');
  });

  test('validates locally, then sets the password and shows success', async () => {
    window.history.replaceState(null, '', '/setup-account#token=tok');
    api.post.mockResolvedValueOnce({ data: { valid: true, first_name: 'Nina', username: 'nina', email: 'n***@x.com' } });
    await mount();
    const form = host.querySelector('form');
    type(host.querySelector('#setup-pw'), 'short'); type(host.querySelector('#setup-pw2'), 'short');
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(host.querySelector('[role="alert"]').textContent).toContain('at least 12');
    type(host.querySelector('#setup-pw'), 'Mn4$tR8!qWz2Lp'); type(host.querySelector('#setup-pw2'), 'different-pass-1');
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(host.querySelector('[role="alert"]').textContent).toContain('do not match');
    expect(api.post).toHaveBeenCalledTimes(1);                                       // nothing sent to the server yet
    type(host.querySelector('#setup-pw2'), 'Mn4$tR8!qWz2Lp');
    api.post.mockResolvedValueOnce({ data: { detail: 'Your password has been set.' } });
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await flush();
    expect(api.post).toHaveBeenLastCalledWith('/auth/setup-account/', { token: 'tok', new_password: 'Mn4$tR8!qWz2Lp', confirm_password: 'Mn4$tR8!qWz2Lp' });
    expect(host.querySelector('[role="status"]').textContent).toContain('Your password has been set.');
  });
});
