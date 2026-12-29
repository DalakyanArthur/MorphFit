import React, { useLayoutEffect, useRef } from "react";

type Props = React.ComponentPropsWithoutRef<"textarea"> & {
  multiline?: boolean;
  ref?: React.Ref<HTMLTextAreaElement>;
};

export function GrowingField({ multiline, ref, className = "", ...props }: Props) {
  const field = useRef<HTMLTextAreaElement>(null);
  React.useImperativeHandle(ref, () => field.current!, []);

  useLayoutEffect(() => {
    const node = field.current!;
    if (!multiline && CSS.supports("field-sizing", "content")) return;
    // Older browsers need a new measurement after editing or resizing.
    let width = 0;
    const resize = () => {
      width = node.clientWidth;
      if (!width) return;
      node.style.height = "auto";
      const borders = node.offsetHeight - node.clientHeight;
      node.style.height = node.scrollHeight + borders + "px";
    };
    const observer = new ResizeObserver(() => {
      if (width !== node.clientWidth) resize();
    });
    observer.observe(node);
    document.fonts.addEventListener("loadingdone", resize);
    node.addEventListener("input", resize);
    resize();
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", resize);
      node.removeEventListener("input", resize);
    };
  }, [props.value, multiline]);

  return (
    <textarea
      {...props}
      ref={field}
      rows={1}
      wrap="soft"
      className={"growingField " + (multiline ? "multiline " : "") + className}
      onChange={event => {
        const node = event.currentTarget;
        if (!multiline && node.value.includes("\n"))
          node.value = node.value.replace(/\n+/g, " ");
        props.onChange?.(event);
      }}
      onKeyDown={event => {
        props.onKeyDown?.(event);
        if (multiline || event.key !== "Enter" || event.nativeEvent.isComposing || event.defaultPrevented) return;
        event.preventDefault();
        event.currentTarget.form?.requestSubmit();
      }}
    />
  );
}
