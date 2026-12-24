import { createFileRoute } from "@tanstack/react-router";

import { ProjectOverviewPage } from "../components/ProjectOverviewPage";

export const Route = createFileRoute("/_chat/overview")({
  component: ProjectOverviewPage,
});
