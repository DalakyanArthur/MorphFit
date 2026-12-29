import { useLayoutEffect, useRef } from "react";

export function useListFade(query: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    menu.scrollTop = 0;
    const updateFade = () => {
      const remaining = menu.scrollHeight - menu.clientHeight - menu.scrollTop;
      menu.style.setProperty("--fade-top", Math.max(0, Math.min(28, menu.scrollTop)) + "px");
      menu.style.setProperty("--fade-bottom", Math.max(0, Math.min(40, remaining)) + "px");
    };
    const observer = new ResizeObserver(updateFade);
    observer.observe(menu);
    menu.addEventListener("scroll", updateFade, { passive: true });
    updateFade();
    return () => {
      observer.disconnect();
      menu.removeEventListener("scroll", updateFade);
    };
  }, [query]);
  return ref;
}
