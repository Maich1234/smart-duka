import axios from 'axios';
import MockAdapter from 'axios-mock-adapter';
import { __setState } from '@react-native-community/netinfo';
import api from '@/services/api';
import { createSale } from '@/services/sales';
import { getPendingCount } from '@/utils/offlineQueue';
import { API_BASE_URL } from '@/constants/config';
import { resetAllTestState, signIn } from '../testUtils';

// api.ts builds its own axios instance via axios.create(); binding the mock
// adapter to the SAME instance is what lets it intercept api.get/api.post.
const mock = new MockAdapter(api);
// tokenRefresh.ts uses a bare axios.post(...), a separate instance.
const rawMock = new MockAdapter(axios);

describe('services/api interceptors', () => {
  beforeEach(() => {
    resetAllTestState();
    mock.reset();
    rawMock.reset();
  });

  afterAll(() => {
    mock.restore();
    rawMock.restore();
  });

  it('queues a non-GET write instead of hanging when the device is offline (airplane mode)', async () => {
    __setState({ isConnected: false });

    await expect(api.post('/expenses', { amount: 500 })).rejects.toMatchObject({ offlineQueued: true });

    expect(mock.history.post.length).toBe(0); // never dispatched
    expect(getPendingCount()).toBe(1);
  });

  it('never pre-flight-blocks a GET request while offline', async () => {
    __setState({ isConnected: false });
    mock.onGet('/expenses').reply(200, { success: true, data: [] });

    const res = await api.get('/expenses');
    expect(res.data.success).toBe(true);
  });

  it('queues retroactively when the pre-flight check says online but the request then times out mid-flight', async () => {
    __setState({ isConnected: true });
    mock.onPost('/expenses').networkError();

    await expect(api.post('/expenses', { amount: 500 })).rejects.toMatchObject({ offlineQueued: true });
    expect(getPendingCount()).toBe(1);
  });

  it('a request that resolves normally is never queued', async () => {
    mock.onPost('/expenses').reply(201, { success: true, data: { _id: 'e1' } });

    const res = await api.post('/expenses', { amount: 500 });
    expect(res.data.data._id).toBe('e1');
    expect(getPendingCount()).toBe(0);
  });

  it('REALTIME_ONLY endpoints fail fast offline instead of queuing', async () => {
    __setState({ isConnected: false });

    await expect(api.post('/mpesa/initiate', { phoneNumber: '+254712345678', amount: 100 }))
      .rejects.toMatchObject({ offlineRealtime: true });

    expect(getPendingCount()).toBe(0);
  });

  it('NEVER_QUEUE (auth) requests are exempt from the offline pre-flight block and still attempt the request', async () => {
    __setState({ isConnected: false });
    mock.onPost('/auth/login').reply(200, { success: true, data: { token: 't', user: {} } });

    const res = await api.post('/auth/login', { email: 'a@a.com', password: 'x' });
    expect(res.data.success).toBe(true);
    expect(getPendingCount()).toBe(0);
  });

  it('a genuinely unreachable auth request surfaces a plain connection error, never a queued one', async () => {
    __setState({ isConnected: false });
    mock.onPost('/auth/login').networkError();

    await expect(api.post('/auth/login', { email: 'a@a.com', password: 'x' }))
      .rejects.toMatchObject({ message: expect.stringContaining('No internet connection') });
    expect(getPendingCount()).toBe(0);
  });

  // /sales is an ordinary offline-queueable endpoint — a cash sale relies on
  // that. A credit sale posts to the exact same URL but opts out per-request,
  // which is what config.realtimeOnly exists for (see createSale in
  // services/sales.ts). These tests are on api.ts directly rather than through
  // createSale, so a regression here is caught even if that call site drifts.
  it('realtimeOnly:true on an otherwise-queueable endpoint fails fast offline instead of queuing', async () => {
    __setState({ isConnected: false });

    await expect(
      api.post('/sales', { paymentMethod: 'credit' }, { realtimeOnly: true })
    ).rejects.toMatchObject({ offlineRealtime: true });

    expect(getPendingCount()).toBe(0);
  });

  it('retries a credit sale with the original request key after a lost response', async () => {
    __setState({ isConnected: true });
    const sale = { paymentMethod: 'credit', customerId: 'customer-1', items: [] };
    mock.onPost('/sales').networkErrorOnce();
    mock.onPost('/sales').reply(201, { success: true, data: { _id: 'sale-1' } });

    await expect(createSale(sale, 'original-credit-sale')).rejects.toMatchObject({ offlineRealtime: true, outcomeUnknown: true });
    await expect(createSale(sale, 'original-credit-sale')).resolves.toMatchObject({ data: { _id: 'sale-1' } });

    expect(mock.history.post.map(request => request.headers?.['X-Idempotency-Key']))
      .toEqual(['original-credit-sale', 'original-credit-sale']);
    expect(getPendingCount()).toBe(0);
  });

  it('the same endpoint without realtimeOnly still queues offline — a cash sale is unaffected', async () => {
    __setState({ isConnected: false });

    await expect(
      api.post('/sales', { paymentMethod: 'cash' })
    ).rejects.toMatchObject({ offlineQueued: true });

    expect(getPendingCount()).toBe(1);
  });

  it('realtimeOnly:true also fails fast on a network failure discovered mid-flight, not only the offline pre-flight', async () => {
    __setState({ isConnected: true });
    mock.onPost('/sales').networkError();

    await expect(
      api.post('/sales', { paymentMethod: 'credit' }, { realtimeOnly: true })
    ).rejects.toMatchObject({ offlineRealtime: true });

    expect(getPendingCount()).toBe(0);
  });

  it.each([401, 'timeout'] as const)('does not replay or queue a stale request after account change (%s)', async (failure) => {
    let rejectRequest: () => void = () => {};
    let started: () => void = () => {};
    const dispatched = new Promise<void>((resolve) => { started = resolve; });
    mock.onPost('/expenses').reply(() => new Promise((resolve, reject) => {
      rejectRequest = () => {
        if (failure === 401) resolve([401, { message: 'expired' }]);
        else reject(Object.assign(new Error('timeout'), { code: 'ECONNABORTED', config: mock.history.post[0] }));
      };
      started();
    }));
    const pending = api.post('/expenses', { amount: 500 });
    const expected = expect(pending).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' });
    await dispatched;
    signIn({ _id: 'other-account', token: 'other-token', refreshToken: 'other-refresh' });
    rejectRequest();
    await expected;
    expect(mock.history.post).toHaveLength(1);
    expect(rawMock.history.post).toHaveLength(0);
    expect(getPendingCount()).toBe(0);
  });

  it('refreshes the access token once on a 401 and transparently replays the original request', async () => {
    let calls = 0;
    mock.onPost('/expenses').reply(() => {
      calls += 1;
      return calls === 1 ? [401, { message: 'expired' }] : [201, { success: true, data: { _id: 'e1' } }];
    });
    rawMock.onPost(`${API_BASE_URL}/auth/refresh`).reply(200, {
      data: { token: 'new-token', refreshToken: 'new-refresh' },
    });

    const res = await api.post('/expenses', { amount: 500 });
    expect(calls).toBe(2);
    expect(res.data.data._id).toBe('e1');
  });
});
