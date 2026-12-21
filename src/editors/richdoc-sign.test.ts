// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { RichdocSign, signatureSize } from "./richdoc-sign";

const mountBar = (): HTMLElement => {
  const container = document.createElement("div");
  container.innerHTML = '<div class="docxedit-wrap"><div class="docxedit-doc"><p>Text</p></div><div class="docxedit-bottombar-left"></div></div>';
  document.body.appendChild(container);
  return container;
};
const editor = (readOnly = false) => ({ isReadOnly: () => readOnly, focus: vi.fn() });

afterEach(() => document.body.replaceChildren());

describe("signatureSize", () => {
  it("keeps the drawing's shape within the largest size", () => {
    expect(signatureSize(0.25)).toEqual({ width: 190, height: 48 });
    expect(signatureSize(1)).toEqual({ width: 90, height: 90 });
  });
  it("copes with a flat line", () => {
    expect(signatureSize(0)).toEqual({ width: 190, height: 1 });
  });
});

describe("the signature button", () => {
  it("opens the pad once, and Back closes it", () => {
    const container = mountBar();
    const sign = new RichdocSign(container, editor());
    const button = container.querySelector<HTMLButtonElement>(".ot-sign-btn")!;
    expect(sign.back()).toBe(false);
    button.click();
    button.click();
    expect(container.querySelectorAll(".ot-pcd-pad")).toHaveLength(1);
    expect(sign.back()).toBe(true);
    expect(container.querySelector(".ot-pcd-pad")).toBeNull();
    sign.dispose();
    expect(container.querySelector(".ot-sign-btn")).toBeNull();
  });
  it("does nothing in a read-only document", () => {
    const container = mountBar();
    const sign = new RichdocSign(container, editor(true));
    container.querySelector<HTMLButtonElement>(".ot-sign-btn")!.click();
    expect(container.querySelector(".ot-pcd-pad")).toBeNull();
    sign.dispose();
  });
});
