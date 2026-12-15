import { apiErrMsg } from './axios';

describe('apiErrMsg', () => {
  test('errors thrown by our own code keep their own message (not "Cannot reach the API")', () => {
    expect(apiErrMsg(new Error('Report is taking too long — check Jobs and retry.')))
      .toBe('Report is taking too long — check Jobs and retry.');
    expect(apiErrMsg(new Error('Could not queue task: connection refused')))
      .toBe('Could not queue task: connection refused');
  });

  test('a real network failure still says the API cannot be reached', () => {
    const err = Object.assign(new Error('Network Error'), { isAxiosError: true });
    expect(apiErrMsg(err)).toMatch(/Cannot reach the API/);
  });

  test('server errors keep the status code', () => {
    const err = Object.assign(new Error('x'), { isAxiosError: true, response: { status: 500, data: {} } });
    expect(apiErrMsg(err)).toBe('Server error (500). Please try again.');
  });
});
