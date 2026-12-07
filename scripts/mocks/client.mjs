// Stand-in for app/src/api/client.ts: forwards to a fake gym app set by the test.
export class ApiError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}
export const fake = { get: null, send: null, calls: [] };
export async function apiGet(path) {
  fake.calls.push(['GET', path]);
  return fake.get(path);
}
export async function apiSend(method, path, body) {
  fake.calls.push([method, path, body]);
  return fake.send(method, path, body);
}
export async function currentAccess() {
  return 'test-access';
}
export const hasGymApp = () => true;
