import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useMainButton } from "./miniapp.js";

function fakeTelegram() {
  const MainButton = {
    setParams: vi.fn(),
    onClick: vi.fn(),
    offClick: vi.fn(),
    hide: vi.fn(),
    show: vi.fn(),
  };
  window.Telegram = {
    WebApp: { initData: "query_id=1", isVersionAtLeast: () => true, MainButton } as never,
  };
  return MainButton;
}

function Screen({ onDone, show = true }: { onDone: () => void; show?: boolean }) {
  const native = useMainButton(show ? { text: "Done", onClick: onDone } : null);
  return <p>{native ? "native" : "in-page"}</p>;
}

afterEach(() => {
  cleanup();
  delete window.Telegram;
});

describe("useMainButton", () => {
  it("uses the page's own button outside Telegram", () => {
    const { getByText } = render(<Screen onDone={() => {}} />);
    expect(getByText("in-page")).toBeTruthy();
  });

  it("shows Telegram's main button inside the Mini App and cleans up", () => {
    const button = fakeTelegram();
    const onDone = vi.fn();
    const { getByText, unmount } = render(<Screen onDone={onDone} />);

    expect(getByText("native")).toBeTruthy();
    expect(button.setParams).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Done", is_visible: true }),
    );
    button.onClick.mock.calls[0]![0]();
    expect(onDone).toHaveBeenCalled();

    unmount();
    expect(button.hide).toHaveBeenCalled();
    expect(button.offClick).toHaveBeenCalled();
  });
});
