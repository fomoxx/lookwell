import type { EnvironmentMachineKind } from "@t3tools/contracts";
import { msg, type Msg } from "gt-react";
import type { LucideProps } from "lucide-react";
import type { FunctionComponent, ReactNode, SVGProps } from "react";

// One hand for every machine: a 24px box, 1.75px lines, and one solid status lamp per body, so the
// kinds differ by silhouette alone and stay readable at 12px.
function MachineGlyph({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  );
}

function Lamp({ x, y }: { x: number; y: number }) {
  return <circle cx={x} cy={y} r="1.15" fill="currentColor" stroke="none" />;
}

const ServerGlyph = (props: SVGProps<SVGSVGElement>) => (
  <MachineGlyph {...props}>
    <rect width="18" height="7.5" x="3" y="3.5" rx="2" />
    <rect width="18" height="7.5" x="3" y="13" rx="2" />
    <path d="M13 7.25h4.5M13 16.75h4.5" />
    <Lamp x={7} y={7.25} />
    <Lamp x={7} y={16.75} />
  </MachineGlyph>
);

const CloudGlyph = (props: SVGProps<SVGSVGElement>) => (
  <MachineGlyph {...props}>
    <path d="M7 19.5a4.75 4.75 0 0 1-.7-9.45 6.25 6.25 0 0 1 12-.45A5 5 0 0 1 17 19.5Z" />
    <path d="M12.5 15h3.5" />
    <Lamp x={8.75} y={15} />
  </MachineGlyph>
);

const LinuxGlyph = (props: SVGProps<SVGSVGElement>) => (
  <MachineGlyph {...props}>
    <rect width="19" height="16" x="2.5" y="4" rx="2.5" />
    <path d="m6.75 9 3 3-3 3M12.75 15.25h4.5" />
  </MachineGlyph>
);

const DesktopGlyph = (props: SVGProps<SVGSVGElement>) => (
  <MachineGlyph {...props}>
    <rect width="19" height="12.5" x="2.5" y="3.5" rx="2.25" />
    <path d="M12 16v4.5M7.5 20.5h9" />
    <Lamp x={6.25} y={12.5} />
  </MachineGlyph>
);

const LaptopGlyph = (props: SVGProps<SVGSVGElement>) => (
  <MachineGlyph {...props}>
    <path d="M4.5 15.5v-8a2.25 2.25 0 0 1 2.25-2.25h10.5A2.25 2.25 0 0 1 19.5 7.5v8" />
    <path d="M2.25 18.75h19.5" />
    <Lamp x={8} y={12.25} />
  </MachineGlyph>
);

const MiniGlyph = (props: SVGProps<SVGSVGElement>) => (
  <MachineGlyph {...props}>
    <rect width="19" height="9.5" x="2.5" y="7.25" rx="2.75" />
    <path d="M12.5 12h5" />
    <Lamp x={7} y={12} />
  </MachineGlyph>
);

const WorkstationGlyph = (props: SVGProps<SVGSVGElement>) => (
  <MachineGlyph {...props}>
    <rect width="13" height="18.5" x="5.5" y="2.75" rx="2.25" />
    <path d="M9.25 6.75h5.5M9.25 10.25h5.5" />
    <Lamp x={12} y={16.75} />
  </MachineGlyph>
);

const ICON_BY_KIND: Record<EnvironmentMachineKind, FunctionComponent<LucideProps>> = {
  server: ServerGlyph,
  cloud: CloudGlyph,
  linux: LinuxGlyph,
  desktop: DesktopGlyph,
  laptop: LaptopGlyph,
  "mac-mini": MiniGlyph,
  "mac-studio": WorkstationGlyph,
};

export const ENVIRONMENT_MACHINE_KIND_LABELS: Record<EnvironmentMachineKind, string | Msg> = {
  server: msg("Server"),
  cloud: msg("Cloud VM"),
  linux: msg("Linux/WSL"),
  desktop: msg({ context: "machine type" })`Desktop`,
  laptop: msg("Laptop"),
  "mac-mini": msg("Mini PC"),
  "mac-studio": msg("Workstation"),
};

export function environmentMachineIcon(
  kind: EnvironmentMachineKind,
): FunctionComponent<LucideProps> {
  return ICON_BY_KIND[kind];
}

export function EnvironmentMachineIcon({
  kind,
  ...props
}: LucideProps & { readonly kind: EnvironmentMachineKind }) {
  const Icon = ICON_BY_KIND[kind];
  return <Icon {...props} />;
}
