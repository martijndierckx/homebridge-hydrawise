import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MockHydrawiseController, MockHydrawiseZone } from '../mocks/mockHydrawiseApi';
import { createMockApi, MockLogger, APIEvent } from '../mocks/mockHomebridgeApi';

const holder: { controllers: MockHydrawiseController[]; failures: number; calls: number } = {
  controllers: [],
  failures: 0,
  calls: 0
};

vi.mock('hydrawise-api', async () => {
  const { MockHydrawiseZone: Z, MockHydrawiseController: C } = await import('../mocks/mockHydrawiseApi');
  class HydrawiseMockClass {
    public type = 'CLOUD';
    async getControllers() {
      holder.calls++;
      if (holder.failures > 0) {
        holder.failures--;
        throw new Error('HTTP 429  for customerdetails.php');
      }
      return holder.controllers;
    }
  }
  return {
    Hydrawise: HydrawiseMockClass,
    HydrawiseConnectionType: { LOCAL: 'LOCAL', CLOUD: 'CLOUD' },
    HydrawiseZone: Z,
    HydrawiseController: C
  };
});

import { HydrawisePlatform } from '../../src/HydrawisePlatform';

const CONFIG = { platform: 'HydrawisePlatform', name: 'H', type: 'CLOUD', api_key: 'k' };

describe('Initial controller fetch retry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const c = new MockHydrawiseController(1, 'Home');
    c.pushZones([new MockHydrawiseZone(1001, 1, 'Front Lawn')]);
    holder.controllers = [c];
    holder.failures = 0;
    holder.calls = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('retries after a failed fetch, doubling the delay, until it succeeds', async () => {
    holder.failures = 2;
    const api = createMockApi();
    const log = new MockLogger();
    new HydrawisePlatform(log as any, CONFIG, api as any);

    api.emit(APIEvent.DID_FINISH_LAUNCHING);
    await vi.advanceTimersByTimeAsync(0);
    expect(holder.calls).toBe(1);
    expect(log.lines.some((l) => l.level === 'error' && l.msg.includes('Initial controller fetch failed'))).toBe(true);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(holder.calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(holder.calls).toBe(2); // first retry after 60 s

    await vi.advanceTimersByTimeAsync(119_999);
    expect(holder.calls).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(holder.calls).toBe(3); // second retry after 120 s, succeeds

    expect(log.lines.some((l) => l.msg.includes('Retrieved a Hydrawise controller: Home'))).toBe(true);
    expect(api.registered.length).toBeGreaterThan(0);

    api.emit(APIEvent.SHUTDOWN);
  });

  it('a pending retry is cancelled on shutdown', async () => {
    holder.failures = 1;
    const api = createMockApi();
    const log = new MockLogger();
    new HydrawisePlatform(log as any, CONFIG, api as any);

    api.emit(APIEvent.DID_FINISH_LAUNCHING);
    await vi.advanceTimersByTimeAsync(0);
    expect(holder.calls).toBe(1);

    api.emit(APIEvent.SHUTDOWN);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(holder.calls).toBe(1);
  });
});
