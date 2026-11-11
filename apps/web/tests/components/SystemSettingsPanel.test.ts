import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { setActivePinia, createPinia } from "pinia";
import SystemSettingsPanel from "../../components/SystemSettingsPanel.vue";
import { useSettingsStore } from "../../stores/settings";

const memory = { compactThreshold: 0.8, keepRecent: 3, hotMemoryLimit: 10, warmMemoryLimit: 20 };

/**
 * mock engine REST：
 * - GET /config 返回传入的 configBody（store.load 用）；
 * - PUT /config 记录 payload，并模拟 engine 的合并返回（tavilyApiKey 只回掩码 "***"）。
 */
function mockEngine(configBody: Record<string, unknown>) {
  const puts: Array<Record<string, unknown>> = [];
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || "GET";
    const json = (data: unknown) =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) } as unknown as Response);

    if (url.includes("/config/tools")) return json([]);
    if (url.endsWith("/config") && method === "PUT") {
      const body = (init?.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>;
      puts.push(body);
      const hasKey = typeof body.tavilyApiKey === "string" && body.tavilyApiKey !== "";
      return json({
        memory,
        ...(typeof body.sidecarAutoStart === "boolean" ? { sidecarAutoStart: body.sidecarAutoStart } : {}),
        ...(hasKey ? { tavilyApiKey: "***" } : {}),
      });
    }
    if (url.endsWith("/config")) return json({ memory, providers: [], ...configBody });
    return json({});
  });
  return { fetchMock, puts };
}

/** 用给定 config 响应挂载设置面板（load 已 await 完成由调用方 flushPromises） */
function mountPanel(configBody: Record<string, unknown>) {
  const { fetchMock, puts } = mockEngine(configBody);
  vi.stubGlobal("fetch", fetchMock);
  const wrapper = mount(SystemSettingsPanel, { props: { visible: true } });
  return { wrapper, puts };
}

type PanelWrapper = ReturnType<typeof mountPanel>["wrapper"];

async function openExternalTab(wrapper: PanelWrapper): Promise<void> {
  const tab = wrapper.findAll(".ss-tab").find((t) => t.text() === "外部服务");
  if (!tab) throw new Error("外部服务 tab 未渲染");
  await tab.trigger("click");
}

describe("SystemSettingsPanel 保存语义（K12：不得把 sidecarAutoStart 静默写回 false）", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("已开启 sidecarAutoStart 时只改 Tavily Key 保存：PUT payload 为 true 而非 false，store 保持 true", async () => {
    const { wrapper, puts } = mountPanel({ sidecarAutoStart: true, tavilyApiKey: "***" });
    await flushPromises();
    const store = useSettingsStore();

    await openExternalTab(wrapper);
    await wrapper.find('.ss-section input[type="password"]').setValue("tvly-new");
    await wrapper.find("button.ss-save").trigger("click");
    await flushPromises();

    expect(puts).toHaveLength(1);
    expect(puts[0].sidecarAutoStart).toBe(true);
    expect(puts[0].sidecarAutoStart).not.toBe(false);
    expect(puts[0].tavilyApiKey).toBe("tvly-new");
    expect(store.settings?.sidecarAutoStart).toBe(true);
    wrapper.unmount();
  });

  it("保存后保留未编辑/未知字段，不被 { memory, tavilyApiKey } 整体替换丢失", async () => {
    const { wrapper, puts } = mountPanel({ sidecarAutoStart: true, tavilyApiKey: "***" });
    await flushPromises();
    const store = useSettingsStore();
    expect(store.settings).not.toBeNull();
    // 模拟其它入口维护、本弹窗不认识的字段：保存不得丢
    (store.settings as unknown as Record<string, unknown>).legacyNote = "keep-me";

    await wrapper.find("button.ss-save").trigger("click");
    await flushPromises();

    expect(puts).toHaveLength(1);
    const after = store.settings as unknown as Record<string, unknown>;
    expect(after.legacyNote).toBe("keep-me");
    expect(after.memory).toEqual(memory);
    expect(after.sidecarAutoStart).toBe(true);
    wrapper.unmount();
  });

  it("保存成功后按服务端返回回写 store：Tavily Key 落为服务端掩码而非本地明文", async () => {
    const { wrapper } = mountPanel({ sidecarAutoStart: true, tavilyApiKey: "***" });
    await flushPromises();
    const store = useSettingsStore();

    await openExternalTab(wrapper);
    await wrapper.find('.ss-section input[type="password"]').setValue("tvly-new");
    await wrapper.find("button.ss-save").trigger("click");
    await flushPromises();

    expect(store.settings?.tavilyApiKey).toBe("***");
    expect(store.saveState).toBe("saved");
    wrapper.unmount();
  });
});

describe("settings store save()：sidecarAutoStart 未定义不等于 false", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("settings.sidecarAutoStart 为 undefined 时 PUT payload 不带该键", async () => {
    const { fetchMock, puts } = mockEngine({ sidecarAutoStart: true, tavilyApiKey: "***" });
    vi.stubGlobal("fetch", fetchMock);
    const store = useSettingsStore();
    store.settings = { memory, tavilyApiKey: "", sidecarAutoStart: undefined };

    await store.save();

    expect(puts).toHaveLength(1);
    expect(Object.prototype.hasOwnProperty.call(puts[0], "sidecarAutoStart")).toBe(false);
    expect(store.saveState).toBe("saved");
  });
});
