import { create } from "zustand";

/** The thread under the pointer, so every other bar on the timeline can step back. */
const useHotThreadStore = create<{ key: string | null }>(() => ({ key: null }));

export function useThreadHeat(key: string): "hot" | "dim" | null {
  return useHotThreadStore((state) =>
    state.key === null ? null : state.key === key ? "hot" : "dim",
  );
}

const heat = (key: string) => useHotThreadStore.setState({ key });
const cool = (key: string) => {
  if (useHotThreadStore.getState().key === key) useHotThreadStore.setState({ key: null });
};

export function hotThreadProps(key: string) {
  return {
    onPointerEnter: () => heat(key),
    onPointerLeave: () => cool(key),
    onFocus: () => heat(key),
    onBlur: () => cool(key),
  };
}
