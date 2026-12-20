// Runs a hook inside a throwaway component, for unit tests of the station's hooks. Needs a DOM,
// so a test file using it starts with `// @vitest-environment happy-dom`.
import { h, render } from "preact";
import { act } from "preact/test-utils";

export async function renderHook<Result>(hook: () => Result) {
  const holder = {} as { current: Result };
  function Probe() {
    holder.current = hook();
    return null;
  }
  const root = document.createElement("div");
  const draw = () => act(() => render(h(Probe, null), root));
  await draw();
  return {
    // Read after each step: a hook's values are replaced on every render.
    get current() {
      return holder.current;
    },
    rerender: draw,
    unmount: () => act(() => render(null, root)),
  };
}
