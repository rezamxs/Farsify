// Tests for the HostAccess module (host-access.js):
// createHostAccess({ permissions, origins }) -> { check(), requestFromClick() }
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHostAccess } = require("../host-access.js");

const ORIGINS = ["https://api.mymemory.translated.net/*", "https://translate.googleapis.com/*"];

// A fake permissions API. `userSays` is what the user answers in the browser's prompt.
function fakePermissions({ granted = [], userSays = true, throwOnRequest = false } = {}) {
  const have = new Set(granted);
  const calls = [];
  return {
    calls,
    have,
    async contains({ origins }) {
      calls.push(["contains", origins]);
      return origins.every(o => have.has(o));
    },
    request({ origins }) {
      calls.push(["request", origins]);
      if (throwOnRequest) throw new Error("permissions.request may only be called from a user input handler");
      if (userSays) origins.forEach(o => have.add(o));
      return Promise.resolve(userSays);
    }
  };
}

test("check() is true when every translation host is granted (Chrome, Firefox 127+)", async () => {
  const permissions = fakePermissions({ granted: ORIGINS });
  const access = createHostAccess({ permissions, origins: ORIGINS });
  assert.equal(await access.check(), true);
});

test("check() is false when a host is missing (Firefox 115–126 after install)", async () => {
  const permissions = fakePermissions({ granted: [ORIGINS[0]] });
  const access = createHostAccess({ permissions, origins: ORIGINS });
  assert.equal(await access.check(), false);
});

test("does not prompt when the hosts are already granted", async () => {
  const permissions = fakePermissions({ granted: ORIGINS });
  const access = createHostAccess({ permissions, origins: ORIGINS });
  await access.check();
  assert.equal(await access.requestFromClick(), true);
  assert.deepEqual(permissions.calls.map(c => c[0]), ["contains"]);
});

test("asks for exactly the manifest's translation hosts when they are missing", async () => {
  const permissions = fakePermissions();
  const access = createHostAccess({ permissions, origins: ORIGINS });
  await access.check();
  assert.equal(await access.requestFromClick(), true);
  assert.deepEqual(permissions.calls[1], ["request", ORIGINS]);
});

test("calls permissions.request synchronously, inside the click handler", () => {
  const permissions = fakePermissions();
  const access = createHostAccess({ permissions, origins: ORIGINS });
  access.requestFromClick(); // not awaited: the request must already have been made
  assert.deepEqual(permissions.calls.map(c => c[0]), ["request"]);
});

test("asks when clicked before check() has finished (the browser skips the prompt if granted)", async () => {
  const permissions = fakePermissions({ granted: ORIGINS });
  const access = createHostAccess({ permissions, origins: ORIGINS });
  assert.equal(await access.requestFromClick(), true);
});

test("reports false when the user denies, and asks again on the next click", async () => {
  const permissions = fakePermissions({ userSays: false });
  const access = createHostAccess({ permissions, origins: ORIGINS });
  await access.check();
  assert.equal(await access.requestFromClick(), false);
  assert.equal(await access.requestFromClick(), false);
  assert.equal(permissions.calls.filter(c => c[0] === "request").length, 2);
});

test("reports false when the browser refuses to show the prompt", async () => {
  const permissions = fakePermissions({ throwOnRequest: true });
  const access = createHostAccess({ permissions, origins: ORIGINS });
  assert.equal(await access.requestFromClick(), false);
});

test("reports false when permissions.contains fails", async () => {
  const access = createHostAccess({
    permissions: { contains: async () => { throw new Error("nope"); } },
    origins: ORIGINS
  });
  assert.equal(await access.check(), false);
});

test("a manifest without host permissions needs nothing", async () => {
  const permissions = fakePermissions();
  const access = createHostAccess({ permissions, origins: [] });
  assert.equal(await access.check(), true);
  assert.equal(await access.requestFromClick(), true);
  assert.deepEqual(permissions.calls, []);
});

test("the popup asks only for host permissions the manifest already declares", () => {
  const manifest = require("../manifest.json");
  assert.deepEqual(manifest.host_permissions, ORIGINS);
});
