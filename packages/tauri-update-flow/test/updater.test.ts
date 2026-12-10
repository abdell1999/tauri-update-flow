import { describe, expect, it, vi } from "vitest";
import { createUpdater } from "../src/core/updater";
import type { PluginUpdate, UpdaterDeps } from "../src/core/types";

function fakeUpdate(o: Partial<PluginUpdate> & { version?: string } = {}) {
  const update: PluginUpdate = {
    version: "1.1.0",
    currentVersion: "1.0.0",
    download: vi.fn(async (onEvent) => {
      onEvent?.({ event: "Finished" });
    }),
    install: vi.fn(async () => {}),
    ...o
  };
  return update;
}

function setup(overrides: Partial<Omit<UpdaterDeps, "skipped">> & { found?: PluginUpdate | null } = {}, skipped: string | null = null) {
  let skippedVersion = skipped;
  const { found, ...rest } = overrides;
  const deps: UpdaterDeps = {
    check: vi.fn(async () => found ?? null),
    relaunch: vi.fn(async () => {}),
    installKind: vi.fn(async () => "self" as const),
    skipped: {
      get: () => skippedVersion,
      set: vi.fn((value: string) => {
        skippedVersion = value;
      })
    },
    releaseUrl: vi.fn(async () => undefined),
    ...rest
  };
  return { deps, updater: createUpdater(deps) };
}

describe("createUpdater.checkNow", () => {
  it("reports up to date only when the user asked", async () => {
    const a = setup();
    await a.updater.checkNow({ manual: true });
    expect(a.updater.store.getState()).toEqual({ kind: "upToDate" });

    const b = setup();
    await b.updater.checkNow({ manual: false });
    expect(b.updater.store.getState()).toEqual({ kind: "idle" });
  });

  it("swallows a failed startup check but shows a failed manual one", async () => {
    const check = vi.fn(async () => {
      throw new Error("offline");
    });
    const a = setup({ check });
    await a.updater.checkNow({ manual: false });
    expect(a.updater.store.getState()).toEqual({ kind: "idle" });

    const b = setup({ check });
    await b.updater.checkNow({ manual: true });
    expect(b.updater.store.getState()).toEqual({ kind: "error", message: "offline" });
  });

  it("stays quiet about the skipped version on startup", async () => {
    const update = fakeUpdate({ version: "1.1.0" });
    const { updater } = setup({ check: vi.fn(async () => update) }, "1.1.0");
    await updater.checkNow({ manual: false });
    expect(updater.store.getState()).toEqual({ kind: "idle" });
  });

  it("offers the update with the install kind of this machine", async () => {
    const update = fakeUpdate({ version: "1.1.0" });
    const { updater } = setup({
      check: vi.fn(async () => update),
      installKind: vi.fn(async () => "manual" as const),
      releaseUrl: async (v) => `https://github.com/abdell1999/abrgit-public/releases/tag/v${v}`
    });
    await updater.checkNow({ manual: false });
    expect(updater.store.getState()).toEqual({
      kind: "available",
      installKind: "manual",
      info: {
        version: "1.1.0",
        currentVersion: "1.0.0",
        releaseUrl: "https://github.com/abdell1999/abrgit-public/releases/tag/v1.1.0"
      }
    });
  });

  it("leaves a downloaded update alone when checking again", async () => {
    const update = fakeUpdate({ version: "1.1.0" });
    const check = vi.fn(async () => update);
    const { updater } = setup({ check });
    await updater.checkNow({ manual: false });
    await updater.download();
    await updater.checkNow({ manual: true });
    expect(check).toHaveBeenCalledTimes(1);
    expect(updater.store.getState()).toMatchObject({ kind: "ready" });
    expect(await updater.installOnExit()).toBe(true);
  });

  it("runs one check at a time", async () => {
    let finish: (value: null) => void = () => {};
    const check = vi.fn(() => new Promise<null>((resolve) => (finish = resolve)));
    const { updater } = setup({ check });
    const first = updater.checkNow({ manual: true });
    const second = updater.checkNow({ manual: true });
    finish(null);
    await Promise.all([first, second]);
    expect(check).toHaveBeenCalledTimes(1);
  });
});

describe("createUpdater.download", () => {
  it("tracks progress and ends ready", async () => {
    const update = fakeUpdate({ version: "1.1.0" });
    const { updater } = setup({ check: vi.fn(async () => update) });
    const seen: unknown[] = [];
    update.download = vi.fn(async (onEvent) => {
      onEvent?.({ event: "Started", data: { contentLength: 100 } });
      onEvent?.({ event: "Progress", data: { chunkLength: 40 } });
      seen.push(JSON.parse(JSON.stringify(updater.store.getState())));
      onEvent?.({ event: "Finished" });
    });
    await updater.checkNow({ manual: false });
    await updater.download();
    expect(seen[0]).toMatchObject({ kind: "downloading", received: 40, total: 100 });
    expect(updater.store.getState()).toMatchObject({ kind: "ready", info: { version: "1.1.0" } });
  });

  it("starts a single download when clicked twice", async () => {
    const update = fakeUpdate();
    const { updater } = setup({ check: vi.fn(async () => update) });
    await updater.checkNow({ manual: false });
    await Promise.all([updater.download(), updater.download()]);
    expect(update.download).toHaveBeenCalledTimes(1);
  });

  it("keeps the update info on a failed download so it can retry", async () => {
    const update = fakeUpdate();
    update.download = vi.fn(async () => {
      throw new Error("signature mismatch");
    });
    const { updater } = setup({ check: vi.fn(async () => update) });
    await updater.checkNow({ manual: false });
    await updater.download();
    expect(updater.store.getState()).toMatchObject({ kind: "error", message: "signature mismatch", info: { version: "1.1.0" } });
  });
});

describe("createUpdater install", () => {
  it("installs then relaunches from ready", async () => {
    const update = fakeUpdate();
    const order: string[] = [];
    update.install = vi.fn(async () => {
      order.push("install");
    });
    const relaunch = vi.fn(async () => {
      order.push("relaunch");
    });
    const { updater } = setup({ check: vi.fn(async () => update), relaunch });
    await updater.checkNow({ manual: false });
    await updater.download();
    await updater.installAndRelaunch();
    expect(order).toEqual(["install", "relaunch"]);
  });

  it("installs on exit only when an update was downloaded", async () => {
    const update = fakeUpdate();
    const { updater } = setup({ check: vi.fn(async () => update) });
    expect(await updater.installOnExit()).toBe(false);
    await updater.checkNow({ manual: false });
    expect(await updater.installOnExit()).toBe(false);
    expect(update.install).not.toHaveBeenCalled();
    await updater.download();
    expect(await updater.installOnExit()).toBe(true);
    expect(update.install).toHaveBeenCalledTimes(1);
  });
});

describe("createUpdater install guard", () => {
  it("installs on exit without restarting the app", async () => {
    const update = fakeUpdate();
    const { updater } = setup({ check: vi.fn(async () => update) });
    await updater.checkNow({ manual: false });
    await updater.download();
    await updater.installOnExit();
    expect(update.install).toHaveBeenCalledWith({ restartAfterInstall: false });
  });

  it("shows installing while the installer runs", async () => {
    const update = fakeUpdate();
    let finish: () => void = () => {};
    update.install = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { updater } = setup({ check: vi.fn(async () => update) });
    await updater.checkNow({ manual: false });
    await updater.download();
    const running = updater.installAndRelaunch();
    expect(updater.store.getState()).toMatchObject({ kind: "installing", info: { version: "1.1.0" } });
    finish();
    await running;
  });

  it("runs a single install from restart clicked twice and a close", async () => {
    const update = fakeUpdate();
    let finish: () => void = () => {};
    update.install = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const relaunch = vi.fn(async () => {});
    const { updater } = setup({ check: vi.fn(async () => update), relaunch });
    await updater.checkNow({ manual: false });
    await updater.download();
    const all = Promise.all([updater.installAndRelaunch(), updater.installAndRelaunch(), updater.installOnExit()]);
    finish();
    await all;
    expect(update.install).toHaveBeenCalledTimes(1);
    expect(relaunch).toHaveBeenCalledTimes(1);
  });
});

describe("createUpdater later and skip", () => {
  it("later hides the notice without remembering anything", async () => {
    const update = fakeUpdate();
    const { updater, deps } = setup({ check: vi.fn(async () => update) });
    await updater.checkNow({ manual: false });
    updater.dismiss();
    expect(updater.store.getState()).toEqual({ kind: "idle" });
    expect(deps.skipped.set).not.toHaveBeenCalled();
  });

  it("skip remembers the offered version", async () => {
    const update = fakeUpdate({ version: "1.1.0" });
    const { updater, deps } = setup({ check: vi.fn(async () => update) });
    await updater.checkNow({ manual: false });
    updater.skip();
    expect(deps.skipped.set).toHaveBeenCalledWith("1.1.0");
    expect(updater.store.getState()).toEqual({ kind: "idle" });
  });

  it("skip after downloading forgets the download so later checks run", async () => {
    const update = fakeUpdate({ version: "1.1.0" });
    const check = vi.fn(async () => update);
    const { updater } = setup({ check });
    await updater.checkNow({ manual: false });
    await updater.download();
    expect(updater.store.getState().kind).toBe("ready");
    updater.skip();
    expect(updater.isDownloaded()).toBe(false);
    expect(await updater.installOnExit()).toBe(false);
    await updater.checkNow({ manual: true });
    expect(check).toHaveBeenCalledTimes(2);
    expect(updater.store.getState().kind).toBe("available");
  });
});

describe("createUpdater follow-ups", () => {
  it("a manual check during the startup one still shows the skipped version", async () => {
    let finish: (value: PluginUpdate) => void = () => {};
    const update = fakeUpdate({ version: "1.1.0" });
    const check = vi.fn()
      .mockImplementationOnce(() => new Promise<PluginUpdate>((resolve) => (finish = resolve)))
      .mockImplementation(async () => update);
    const { updater } = setup({ check }, "1.1.0");
    const startup = updater.checkNow({ manual: false });
    const manual = updater.checkNow({ manual: true });
    finish(update);
    await Promise.all([startup, manual]);
    expect(updater.store.getState()).toMatchObject({ kind: "available", info: { version: "1.1.0" } });
  });

  it("later after a failed install keeps the downloaded update ready", async () => {
    const update = fakeUpdate();
    update.install = vi.fn(async () => {
      throw new Error("installer failed");
    });
    const { updater } = setup({ check: vi.fn(async () => update) });
    await updater.checkNow({ manual: false });
    await updater.download();
    await updater.installAndRelaunch();
    expect(updater.store.getState()).toMatchObject({ kind: "error", message: "installer failed" });
    updater.dismiss();
    expect(updater.store.getState()).toMatchObject({ kind: "ready", info: { version: "1.1.0" } });
  });
});

describe("createUpdater info and progress", () => {
  it("lleva date, notes y releaseUrl en info", async () => {
    const u = setup({
      found: fakeUpdate({ version: "1.3.0", date: "2026-12-01", body: "Fixes" }),
      releaseUrl: async (v) => `https://x/v${v}`
    });
    await u.updater.checkNow({ manual: false });
    expect(u.updater.store.getState()).toMatchObject({
      kind: "available",
      info: { version: "1.3.0", date: "2026-12-01", notes: "Fixes", releaseUrl: "https://x/v1.3.0" }
    });
  });

  it("omite las claves vacías de info", async () => {
    const u = setup({ found: fakeUpdate() });
    await u.updater.checkNow({ manual: false });
    const state = u.updater.store.getState();
    expect(state.kind === "available" && Object.keys(state.info).sort()).toEqual(["currentVersion", "version"]);
  });

  it("descarga sin Content-Length deja total en null", async () => {
    const update = fakeUpdate();
    const u = setup({ found: update });
    let state: unknown;
    update.download = vi.fn(async (onEvent) => {
      onEvent?.({ event: "Started", data: {} });
      onEvent?.({ event: "Progress", data: { chunkLength: 10 } });
      onEvent?.({ event: "Progress", data: { chunkLength: 10 } });
      state = u.updater.store.getState();
      onEvent?.({ event: "Finished" });
    });
    await u.updater.checkNow({ manual: false });
    await u.updater.download();
    expect(state).toEqual({ kind: "downloading", info: expect.anything(), received: 20, total: null });
  });

  it("isDownloaded es true solo tras descargar", async () => {
    const u = setup({ found: fakeUpdate() });
    await u.updater.checkNow({ manual: false });
    expect(u.updater.isDownloaded()).toBe(false);
    await u.updater.download();
    expect(u.updater.isDownloaded()).toBe(true);
  });
});
