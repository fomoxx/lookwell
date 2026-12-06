import type { SVGProps } from "react";

export const LOOKWELL_CAT_PATH =
  "M3.3 20.7a.7.7 0 0 1-.7-.7V4.6c0-.8.9-1.1 1.4-.5l2.8 3.2h4.8l3-3.2c.5-.6 1.3-.4 1.4.4l1 4.7c1.6 1.4 2.4 3.1 2.4 5 0 3.8-3 6.5-7.6 6.5zM7.9 10.8a2.25 2.4 0 1 0 0 4.8 2.25 2.4 0 0 0 0-4.8zm6.65 0a2.25 2.4 0 1 0 0 4.8 2.25 2.4 0 0 0 0-4.8zm-4 4.9c-.2 0-.25.15-.1.32l.64.85c.12.16.26.16.39 0l.65-.85c.14-.17.08-.32-.11-.32z";

/** Lookwell's cat in one color; eyes and nose are cut out. Kept under the upstream name to ease merges. */
export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="2.4 3.9 18.2 17" xmlns="http://www.w3.org/2000/svg">
      <path fill="currentColor" fillRule="evenodd" d={LOOKWELL_CAT_PATH} />
      <ellipse fill="currentColor" cx="9.09" cy="13.17" rx=".92" ry="1.13" />
      <ellipse fill="currentColor" cx="15.74" cy="13.17" rx=".92" ry="1.13" />
    </svg>
  );
}
