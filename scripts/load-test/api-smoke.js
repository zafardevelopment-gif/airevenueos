// k6 load-test script — run against a real staging deployment.
//
// This is NOT run in CI and has never been executed against a live instance
// of this app (no deployed environment exists to run it against yet). It is
// a concrete, ready-to-run starting point, not a report of measured results
// — see docs/hardening/load-test-plan.md for target numbers and how to
// interpret output.
//
// Usage:
//   k6 run -e BASE_URL=https://staging.example.com -e API_KEY=arvo_live_xxx scripts/load-test/api-smoke.js
//
// Install k6: https://k6.io/docs/get-started/installation/

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const API_KEY = __ENV.API_KEY || '';

const errorRate = new Rate('errors');
const dashboardDuration = new Trend('dashboard_duration');
const analyticsDuration = new Trend('analytics_duration');

export const options = {
  scenarios: {
    // Steady background load — the "normal traffic" baseline.
    steady: {
      executor: 'constant-vus',
      vus: 20,
      duration: '5m',
    },
    // Ramping spike — simulates a campaign burst or a demo-day traffic spike.
    spike: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 100 },
        { duration: '2m', target: 100 },
        { duration: '1m', target: 0 },
      ],
      startTime: '5m', // runs after the steady scenario
    },
  },
  thresholds: {
    // See docs/hardening/load-test-plan.md for how these numbers were chosen.
    http_req_duration: ['p(95)<800', 'p(99)<2000'],
    errors: ['rate<0.01'],
  },
};

export default function () {
  const headers = API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {};

  const dashboard = http.get(`${BASE_URL}/dashboard`, { headers });
  dashboardDuration.add(dashboard.timings.duration);
  errorRate.add(dashboard.status >= 400);
  check(dashboard, { 'dashboard: status 200 or redirect': (r) => r.status === 200 || r.status === 302 });

  const analytics = http.get(`${BASE_URL}/analytics`, { headers });
  analyticsDuration.add(analytics.timings.duration);
  errorRate.add(analytics.status >= 400);
  check(analytics, { 'analytics: status 200 or redirect': (r) => r.status === 200 || r.status === 302 });

  sleep(1);
}
